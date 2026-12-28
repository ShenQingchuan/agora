-- Rich media attachments for Feed posts (1-4 images, 1 R2 video, or 1 external video preview card)
CREATE TABLE IF NOT EXISTS post_media (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES feed_posts(id) ON DELETE CASCADE,
  ord INTEGER NOT NULL DEFAULT 0,
  kind TEXT NOT NULL,
  url TEXT NOT NULL,
  storage_key TEXT,
  poster_url TEXT,
  poster_key TEXT,
  mime_type TEXT,
  alt TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  author TEXT NOT NULL DEFAULT '',
  provider TEXT NOT NULL DEFAULT '',
  duration_sec INTEGER,
  width INTEGER,
  height INTEGER,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_media_post ON post_media (post_id, ord);
