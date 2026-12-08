CREATE TABLE IF NOT EXISTS public.song_reactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  queue_item_id uuid NOT NULL REFERENCES public.queue_items(id) ON DELETE CASCADE,
  reactor_token text NOT NULL,
  emoji text NOT NULL CHECK (emoji IN ('❤️', '🔥', '😂', '👏', '😍', '🎤', '🙌', '⭐')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS song_reactions_item_created_idx
  ON public.song_reactions (queue_item_id, created_at);
