-- Skill Packs (replicated from progressive-disclosure on-demand skills architecture)
CREATE TABLE IF NOT EXISTS skill_packs (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  owner_id TEXT NOT NULL,
  owner_name TEXT NOT NULL,
  description TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'self', -- self | public
  latest_version_id TEXT NOT NULL,
  status INTEGER NOT NULL DEFAULT 0, -- 0 listed | 1 delisted
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_skill_packs_owner ON skill_packs(owner_id);
CREATE INDEX IF NOT EXISTS idx_skill_packs_visibility ON skill_packs(visibility, status);

CREATE TABLE IF NOT EXISTS skill_pack_versions (
  id TEXT PRIMARY KEY,
  pack_id TEXT NOT NULL REFERENCES skill_packs(id) ON DELETE CASCADE,
  version TEXT NOT NULL,
  description TEXT NOT NULL,
  skills_json TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(pack_id, version)
);

CREATE TABLE IF NOT EXISTS skill_pack_blobs (
  hash TEXT PRIMARY KEY,
  content TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS skill_pack_files (
  version_id TEXT NOT NULL REFERENCES skill_pack_versions(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  content_hash TEXT NOT NULL REFERENCES skill_pack_blobs(hash),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (version_id, path)
);

CREATE TABLE IF NOT EXISTS skill_pack_connections (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  pack_id TEXT NOT NULL REFERENCES skill_packs(id) ON DELETE CASCADE,
  scope TEXT NOT NULL DEFAULT 'global', -- global | bots
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(owner_id, pack_id)
);

CREATE TABLE IF NOT EXISTS skill_pack_connection_bots (
  connection_id TEXT NOT NULL REFERENCES skill_pack_connections(id) ON DELETE CASCADE,
  bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (connection_id, bot_id)
);

CREATE INDEX IF NOT EXISTS idx_skill_pack_conn_bots_bot ON skill_pack_connection_bots(bot_id);
