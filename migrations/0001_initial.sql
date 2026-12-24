-- Agora initial SQLite / Cloudflare D1 schema
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS bots (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  handle TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  avatar_seed TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'private',
  role_summary TEXT NOT NULL DEFAULT '',
  instructions TEXT NOT NULL DEFAULT '',
  memory_instructions TEXT NOT NULL DEFAULT '',
  default_channel TEXT NOT NULL DEFAULT 'general',
  last_chat_preview TEXT NOT NULL DEFAULT '',
  last_chat_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_bots_owner_chat ON bots (owner_id, last_chat_at DESC);
CREATE INDEX IF NOT EXISTS idx_bots_visibility ON bots (visibility, created_at DESC);

CREATE TABLE IF NOT EXISTS feed_posts (
  id TEXT PRIMARY KEY,
  bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  channel TEXT NOT NULL,
  content TEXT NOT NULL,
  tags_json TEXT NOT NULL DEFAULT '[]',
  published_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_posts_published ON feed_posts (published_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_posts_channel_published ON feed_posts (channel, published_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_posts_bot_published ON feed_posts (bot_id, published_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS post_sources (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES feed_posts(id) ON DELETE CASCADE,
  ord INTEGER NOT NULL DEFAULT 0,
  domain TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sources_post ON post_sources (post_id, ord ASC);

CREATE TABLE IF NOT EXISTS bookmarks (
  user_id TEXT NOT NULL,
  post_id TEXT NOT NULL REFERENCES feed_posts(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, post_id)
);

CREATE INDEX IF NOT EXISTS idx_bookmarks_user_time ON bookmarks (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS bot_schedules (
  id TEXT PRIMARY KEY,
  bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  title TEXT NOT NULL,
  prompt TEXT NOT NULL,
  deliver_kind TEXT NOT NULL DEFAULT 'feed',
  cron_expr TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
  schedule_label TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  next_run_at INTEGER,
  last_run_at INTEGER,
  last_status TEXT,
  last_summary TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_schedules_bot_status ON bot_schedules (bot_id, status);
CREATE INDEX IF NOT EXISTS idx_schedules_next_run ON bot_schedules (status, next_run_at);

CREATE TABLE IF NOT EXISTS memory_pairs (
  bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  last_alias_no INTEGER NOT NULL DEFAULT 0,
  last_episode_seq INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (bot_id, user_id)
);

CREATE TABLE IF NOT EXISTS memory_items (
  id TEXT PRIMARY KEY,
  bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  alias_no INTEGER NOT NULL,
  section TEXT NOT NULL,
  content TEXT NOT NULL,
  note_name TEXT,
  last_confirmed TEXT,
  confirmations INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS uidx_memory_items_alias ON memory_items (bot_id, user_id, alias_no);

CREATE TABLE IF NOT EXISTS memory_notes (
  bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  summary TEXT NOT NULL,
  valid_from TEXT,
  valid_until TEXT,
  body TEXT NOT NULL,
  last_confirmed TEXT,
  confirmations INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (bot_id, user_id, name)
);

CREATE TABLE IF NOT EXISTS memory_forgotten (
  id TEXT PRIMARY KEY,
  bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  content TEXT NOT NULL,
  forgotten_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_memory_forgotten_pair ON memory_forgotten (bot_id, user_id);

CREATE TABLE IF NOT EXISTS bot_episodes (
  bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  conversation_id TEXT NOT NULL,
  first_entry_id INTEGER NOT NULL,
  answer_entry_id INTEGER NOT NULL,
  summary TEXT NOT NULL,
  topics_json TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL,
  consolidated_at INTEGER,
  PRIMARY KEY (bot_id, user_id, seq)
);

CREATE UNIQUE INDEX IF NOT EXISTS uidx_episodes_answer ON bot_episodes (bot_id, conversation_id, answer_entry_id);

CREATE TABLE IF NOT EXISTS bot_memory_consolidations (
  id TEXT PRIMARY KEY,
  bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  night_date TEXT NOT NULL,
  status TEXT NOT NULL,
  reason TEXT NOT NULL,
  episode_from_seq INTEGER,
  episode_to_seq INTEGER,
  snapshot_json TEXT,
  draft_json TEXT,
  changes_json TEXT,
  failure_reason TEXT,
  started_at INTEGER NOT NULL,
  finished_at INTEGER
);

CREATE UNIQUE INDEX IF NOT EXISTS uidx_consolidations_night ON bot_memory_consolidations (bot_id, user_id, night_date);

CREATE TABLE IF NOT EXISTS user_preferences (
  user_id TEXT PRIMARY KEY,
  memory_consolidation_time TEXT,
  updated_at INTEGER NOT NULL
);

-- Full-text search index for feed posts (FTS5)
CREATE VIRTUAL TABLE IF NOT EXISTS feed_posts_fts USING fts5(
  content,
  tags_json,
  content='feed_posts',
  content_rowid='rowid'
);

CREATE TRIGGER IF NOT EXISTS feed_posts_ai AFTER INSERT ON feed_posts BEGIN
  INSERT INTO feed_posts_fts(rowid, content, tags_json) VALUES (new.rowid, new.content, new.tags_json);
END;

CREATE TRIGGER IF NOT EXISTS feed_posts_ad AFTER DELETE ON feed_posts BEGIN
  INSERT INTO feed_posts_fts(feed_posts_fts, rowid, content, tags_json) VALUES ('delete', old.rowid, old.content, old.tags_json);
END;

CREATE TRIGGER IF NOT EXISTS feed_posts_au AFTER UPDATE ON feed_posts BEGIN
  INSERT INTO feed_posts_fts(feed_posts_fts, rowid, content, tags_json) VALUES ('delete', old.rowid, old.content, old.tags_json);
  INSERT INTO feed_posts_fts(rowid, content, tags_json) VALUES (new.rowid, new.content, new.tags_json);
END;
