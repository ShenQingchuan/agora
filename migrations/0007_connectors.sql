-- 0007_connectors.sql: User MCP connectors (builtin connections & custom remote Streamable HTTP MCP) + per-bot bindings

CREATE TABLE IF NOT EXISTS user_connectors (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  builtin_id TEXT,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  server_url TEXT NOT NULL,
  homepage_url TEXT NOT NULL DEFAULT '',
  icon_url TEXT NOT NULL DEFAULT '',
  auth_type TEXT NOT NULL DEFAULT 'none',
  scope TEXT NOT NULL DEFAULT 'global',
  client_name TEXT,
  oauth_scope TEXT,
  status TEXT NOT NULL DEFAULT 'disconnected',
  account_name TEXT,
  encrypted_headers TEXT,
  encrypted_oauth_state TEXT,
  expires_at INTEGER,
  connected_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_connectors_owner_builtin
  ON user_connectors (owner_id, builtin_id)
  WHERE builtin_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_user_connectors_owner_updated
  ON user_connectors (owner_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS connector_bot_bindings (
  connector_id TEXT NOT NULL,
  bot_id TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (connector_id, bot_id),
  FOREIGN KEY (connector_id) REFERENCES user_connectors(id) ON DELETE CASCADE,
  FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_connector_bot_bindings_bot
  ON connector_bot_bindings (bot_id, enabled);
