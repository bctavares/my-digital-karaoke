import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getSongReactions, sendSongReaction, type SongReaction } from "@/lib/karaoke.functions";

const REACTION_EMOJIS = ["❤️", "🔥", "😂", "👏", "😍", "🎤", "🙌", "⭐"];

type ReactionProps = { code: string; itemId: string };

export function SongReactionPicker({
  code,
  itemId,
  token,
}: ReactionProps & { token: string }) {
  const sendReaction = useServerFn(sendSongReaction);
  const queryClient = useQueryClient();
  const [sendingEmoji, setSendingEmoji] = useState<string | null>(null);

  async function react(emoji: string) {
    if (sendingEmoji || !token) return;
    setSendingEmoji(emoji);
    try {
      await sendReaction({ data: { code, itemId, reactorToken: token, emoji } });
      await queryClient.invalidateQueries({ queryKey: ["song-reactions", code, itemId] });
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (!message.includes("Aguarde um instante")) {
        console.error("Não foi possível enviar a reação", error);
      }
    } finally {
      window.setTimeout(() => setSendingEmoji(null), 900);
    }
  }

  return (
    <div className="flex flex-wrap gap-2" aria-label="Reações da música">
      {REACTION_EMOJIS.map((emoji) => (
        <button
          key={emoji}
          type="button"
          onClick={() => void react(emoji)}
          disabled={Boolean(sendingEmoji)}
          aria-label={`Enviar reação ${emoji}`}
          className="flex size-11 items-center justify-center rounded-xl border border-border bg-secondary text-2xl transition-transform hover:scale-110 hover:border-accent disabled:opacity-50"
        >
          {emoji}
        </button>
      ))}
    </div>
  );
}

export function SongReactionOverlay({ code, itemId }: ReactionProps & { itemId: string | null }) {
  const { data: reactions = [] } = useQuery<SongReaction[]>({
    queryKey: ["song-reactions", code, itemId],
    enabled: Boolean(itemId),
    queryFn: () => getSongReactions({ data: { code, itemId: itemId! } }),
    refetchInterval: 1200,
    staleTime: 0,
  });

  if (!itemId || reactions.length === 0) return null;

  return (
    <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden" aria-live="polite" aria-label="Reações do público">
      {reactions.map((reaction, index) => {
        const position = (reaction.id.charCodeAt(0) * 13 + index * 17) % 88;
        return (
          <span
            key={reaction.id}
            className="reaction-float"
            style={{ left: `${position}%`, animationDelay: `${(index % 4) * 0.12}s` }}
          >
            {reaction.emoji}
          </span>
        );
      })}
    </div>
  );
}
