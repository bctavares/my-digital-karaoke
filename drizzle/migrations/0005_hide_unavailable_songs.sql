ALTER TABLE public.songs
  ADD COLUMN IF NOT EXISTS is_available boolean NOT NULL DEFAULT true;

CREATE INDEX IF NOT EXISTS songs_available_created_idx
  ON public.songs (is_available, created_at DESC);
