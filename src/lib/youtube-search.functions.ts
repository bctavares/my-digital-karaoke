import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export type YouTubeSearchResult = {
  videoId: string;
  title: string;
  channelTitle: string;
  thumbnail: string;
};

type YouTubeSearchResponse = {
  items?: Array<{
    id?: { videoId?: string };
    snippet?: {
      title?: string;
      channelTitle?: string;
      thumbnails?: {
        high?: { url?: string };
        medium?: { url?: string };
        default?: { url?: string };
      };
    };
  }>;
  error?: { message?: string; errors?: Array<{ reason?: string }> };
};

const cache = new Map<string, { expiresAt: number; results: YouTubeSearchResult[] }>();
const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 100;

export const searchYouTube = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) =>
    z.object({ query: z.string().trim().min(2).max(80) }).parse(data),
  )
  .handler(async ({ data }): Promise<YouTubeSearchResult[]> => {
    const query = data.query.replace(/\s+/g, " ").trim();
    const cacheKey = query.toLocaleLowerCase("pt-BR");
    const cached = cache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return cached.results;
    if (cached) cache.delete(cacheKey);

    const apiKey = process.env.YOUTUBE_API_KEY;
    if (!apiKey) {
      throw new Error("A pesquisa do YouTube ainda não foi configurada pelo anfitrião.");
    }

    const params = new URLSearchParams({
      key: apiKey,
      part: "snippet",
      q: `${query} karaoke`,
      type: "video",
      videoEmbeddable: "true",
      regionCode: "BR",
      relevanceLanguage: "pt",
      safeSearch: "moderate",
      maxResults: "10",
    });

    const response = await fetch(`https://www.googleapis.com/youtube/v3/search?${params}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });

    const payload = (await response.json().catch(() => ({}))) as YouTubeSearchResponse;
    if (!response.ok) {
      const reason = payload.error?.errors?.[0]?.reason;
      if (reason === "quotaExceeded" || reason === "dailyLimitExceeded") {
        throw new Error("A cota diária de pesquisa do YouTube foi atingida. Tente novamente amanhã.");
      }
      throw new Error("Não foi possível pesquisar no YouTube agora. Tente novamente.");
    }

    const results = (payload.items ?? []).flatMap((item) => {
      const videoId = item.id?.videoId;
      const snippet = item.snippet;
      if (!videoId || !snippet?.title) return [];
      const thumbnail =
        snippet.thumbnails?.high?.url ??
        snippet.thumbnails?.medium?.url ??
        snippet.thumbnails?.default?.url ??
        `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
      return [{
        videoId,
        title: snippet.title,
        channelTitle: snippet.channelTitle ?? "YouTube",
        thumbnail,
      }];
    });

    if (cache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey) cache.delete(oldestKey);
    }
    cache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, results });
    return results;
  });
