import { createServerFn } from "@tanstack/react-start";
import { eq } from "drizzle-orm";

type VideoInfo = { title: string; author: string; thumbnail: string };
type VideoValidation = { embeddable: boolean; privacyStatus: string };
type YouTubeVideoResponse = {
  items?: Array<{ status?: { embeddable?: boolean; privacyStatus?: string } }>;
  error?: { message?: string; errors?: Array<{ reason?: string }> };
};

const validationCache = new Map<string, { expiresAt: number; result: VideoValidation }>();
const VALIDATION_CACHE_TTL_MS = 5 * 60 * 1000;

export class YoutubeVideoUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "YoutubeVideoUnavailableError";
  }
}

async function hideUnavailableSong(youtubeId: string): Promise<void> {
  const [{ getDb }, { songs }] = await Promise.all([
    import("@/db/client"),
    import("@/db/schema"),
  ]);
  const db = getDb();
  await db.update(songs).set({ isAvailable: false }).where(eq(songs.youtubeId, youtubeId));
}

export async function assertYoutubeVideoEmbeddable(youtubeId: string): Promise<void> {
  const cached = validationCache.get(youtubeId);
  if (cached && cached.expiresAt > Date.now()) {
    if (!cached.result.embeddable) {
      await hideUnavailableSong(youtubeId);
      throw new YoutubeVideoUnavailableError("Este vídeo não permite reprodução incorporada. Ele foi removido da biblioteca.");
    }
    return;
  }
  if (cached) validationCache.delete(youtubeId);

  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) {
    throw new Error("Não foi possível validar este vídeo. A chave da YouTube Data API não está configurada.");
  }

  const params = new URLSearchParams({
    key: apiKey,
    part: "status",
    id: youtubeId,
  });
  const response = await fetch(`https://www.googleapis.com/youtube/v3/videos?${params}`, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(8000),
  });
  const payload = (await response.json().catch(() => ({}))) as YouTubeVideoResponse;

  if (!response.ok) {
    const reason = payload.error?.errors?.[0]?.reason;
    if (reason === "quotaExceeded" || reason === "dailyLimitExceeded") {
      throw new Error("A cota diária da API do YouTube foi atingida. Não foi possível validar o vídeo agora.");
    }
    throw new Error("O YouTube não conseguiu validar este vídeo. Tente novamente.");
  }

  const status = payload.items?.[0]?.status;
  const result = {
    embeddable: status?.embeddable === true && ["public", "unlisted"].includes(status.privacyStatus ?? ""),
    privacyStatus: status?.privacyStatus ?? "unavailable",
  };
  validationCache.set(youtubeId, { expiresAt: Date.now() + VALIDATION_CACHE_TTL_MS, result });

  if (!result.embeddable) {
    await hideUnavailableSong(youtubeId);
    throw new YoutubeVideoUnavailableError("Este vídeo não permite reprodução incorporada ou está indisponível. Ele foi removido da biblioteca.");
  }
}

export const validateYoutubeVideo = createServerFn({ method: "POST" })
  .inputValidator((data: { youtubeId: string }) => {
    if (!/^[\w-]{11}$/.test(data.youtubeId)) throw new Error("ID de vídeo inválido");
    return data;
  })
  .handler(async ({ data }): Promise<{ valid: true }> => {
    await assertYoutubeVideoEmbeddable(data.youtubeId);
    return { valid: true };
  });

export const lookupYoutubeVideo = createServerFn({ method: "POST" })
  .inputValidator((data: { youtubeId: string }) => {
    if (!/^[\w-]{11}$/.test(data.youtubeId)) throw new Error("ID de vídeo inválido");
    return data;
  })
  .handler(async ({ data }): Promise<VideoInfo> => {
    const fallback: VideoInfo = {
      title: `Vídeo ${data.youtubeId}`,
      author: "YouTube",
      thumbnail: `https://i.ytimg.com/vi/${data.youtubeId}/hqdefault.jpg`,
    };

    try {
      const res = await fetch(
        `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${data.youtubeId}&format=json`,
      );
      if (!res.ok) return fallback;
      const json = (await res.json()) as {
        title?: string;
        author_name?: string;
        thumbnail_url?: string;
      };
      return {
        title: json.title ?? fallback.title,
        author: json.author_name ?? fallback.author,
        thumbnail: json.thumbnail_url ?? fallback.thumbnail,
      };
    } catch {
      return fallback;
    }
  });
