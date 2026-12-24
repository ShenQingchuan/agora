-- 0003_user_model_settings.sql
-- User encrypted provider credentials, personal model library preferences, and per-bot model overrides.

CREATE TABLE IF NOT EXISTS user_provider_credentials (
  user_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  encrypted_api_key TEXT NOT NULL,
  key_hint TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, provider)
);

CREATE TABLE IF NOT EXISTS user_model_preferences (
  user_id TEXT PRIMARY KEY,
  default_provider TEXT,
  default_model_id TEXT,
  saved_models_json TEXT NOT NULL DEFAULT '[]',
  updated_at INTEGER NOT NULL
);

ALTER TABLE bots ADD COLUMN model_provider TEXT;
ALTER TABLE bots ADD COLUMN model_id TEXT;
