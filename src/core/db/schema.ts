import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'

export const bots = sqliteTable(
  'bots',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id').notNull(),
    handle: text('handle').notNull().unique(),
    name: text('name').notNull(),
    avatarSeed: text('avatar_seed').notNull(),
    visibility: text('visibility').notNull().default('private'),
    roleSummary: text('role_summary').notNull().default(''),
    instructions: text('instructions').notNull().default(''),
    memoryInstructions: text('memory_instructions').notNull().default(''),
    defaultChannel: text('default_channel').notNull().default('general'),
    modelProvider: text('model_provider'),
    modelId: text('model_id'),
    lastChatPreview: text('last_chat_preview').notNull().default(''),
    lastChatAt: integer('last_chat_at'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('idx_bots_owner_chat').on(table.ownerId, table.lastChatAt),
    index('idx_bots_visibility').on(table.visibility, table.createdAt),
  ],
)

export const feedPosts = sqliteTable(
  'feed_posts',
  {
    id: text('id').primaryKey(),
    botId: text('bot_id')
      .notNull()
      .references(() => bots.id, { onDelete: 'cascade' }),
    channel: text('channel').notNull(),
    content: text('content').notNull(),
    tagsJson: text('tags_json').notNull().default('[]'),
    publishedAt: integer('published_at').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    index('idx_posts_published').on(table.publishedAt, table.id),
    index('idx_posts_channel_published').on(table.channel, table.publishedAt, table.id),
    index('idx_posts_bot_published').on(table.botId, table.publishedAt, table.id),
  ],
)

export const postSources = sqliteTable(
  'post_sources',
  {
    id: text('id').primaryKey(),
    postId: text('post_id')
      .notNull()
      .references(() => feedPosts.id, { onDelete: 'cascade' }),
    ord: integer('ord').notNull().default(0),
    domain: text('domain').notNull(),
    title: text('title').notNull(),
    summary: text('summary').notNull().default(''),
    url: text('url').notNull(),
  },
  (table) => [index('idx_sources_post').on(table.postId, table.ord)],
)

export const postMedia = sqliteTable(
  'post_media',
  {
    id: text('id').primaryKey(),
    postId: text('post_id')
      .notNull()
      .references(() => feedPosts.id, { onDelete: 'cascade' }),
    ord: integer('ord').notNull().default(0),
    kind: text('kind').notNull(),
    url: text('url').notNull(),
    storageKey: text('storage_key'),
    posterUrl: text('poster_url'),
    posterKey: text('poster_key'),
    mimeType: text('mime_type'),
    alt: text('alt').notNull().default(''),
    title: text('title').notNull().default(''),
    author: text('author').notNull().default(''),
    provider: text('provider').notNull().default(''),
    durationSec: integer('duration_sec'),
    width: integer('width'),
    height: integer('height'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [index('idx_media_post').on(table.postId, table.ord)],
)

export const bookmarks = sqliteTable(
  'bookmarks',
  {
    userId: text('user_id').notNull(),
    postId: text('post_id')
      .notNull()
      .references(() => feedPosts.id, { onDelete: 'cascade' }),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.postId] }),
    index('idx_bookmarks_user_time').on(table.userId, table.createdAt),
  ],
)

export const botSchedules = sqliteTable(
  'bot_schedules',
  {
    id: text('id').primaryKey(),
    botId: text('bot_id')
      .notNull()
      .references(() => bots.id, { onDelete: 'cascade' }),
    ownerId: text('owner_id').notNull(),
    title: text('title').notNull(),
    prompt: text('prompt').notNull(),
    deliverKind: text('deliver_kind').notNull().default('feed'),
    cronExpr: text('cron_expr').notNull(),
    timezone: text('timezone').notNull().default('Asia/Shanghai'),
    scheduleLabel: text('schedule_label').notNull(),
    status: text('status').notNull().default('active'),
    nextRunAt: integer('next_run_at'),
    lastRunAt: integer('last_run_at'),
    lastStatus: text('last_status'),
    lastSummary: text('last_summary'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('idx_schedules_bot_status').on(table.botId, table.status),
    index('idx_schedules_next_run').on(table.status, table.nextRunAt),
  ],
)

export const memoryPairs = sqliteTable(
  'memory_pairs',
  {
    botId: text('bot_id')
      .notNull()
      .references(() => bots.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull(),
    lastAliasNo: integer('last_alias_no').notNull().default(0),
    lastEpisodeSeq: integer('last_episode_seq').notNull().default(0),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.botId, table.userId] })],
)

export const memoryItems = sqliteTable(
  'memory_items',
  {
    id: text('id').primaryKey(),
    botId: text('bot_id')
      .notNull()
      .references(() => bots.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull(),
    aliasNo: integer('alias_no').notNull(),
    section: text('section').notNull(),
    content: text('content').notNull(),
    noteName: text('note_name'),
    lastConfirmed: text('last_confirmed'),
    confirmations: integer('confirmations').notNull().default(0),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [uniqueIndex('uidx_memory_items_alias').on(table.botId, table.userId, table.aliasNo)],
)

export const memoryNotes = sqliteTable(
  'memory_notes',
  {
    botId: text('bot_id')
      .notNull()
      .references(() => bots.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull(),
    name: text('name').notNull(),
    type: text('type').notNull(),
    summary: text('summary').notNull(),
    validFrom: text('valid_from'),
    validUntil: text('valid_until'),
    body: text('body').notNull(),
    lastConfirmed: text('last_confirmed'),
    confirmations: integer('confirmations').notNull().default(0),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.botId, table.userId, table.name] })],
)

export const userProviderCredentials = sqliteTable(
  'user_provider_credentials',
  {
    userId: text('user_id').notNull(),
    provider: text('provider').notNull(),
    encryptedApiKey: text('encrypted_api_key').notNull(),
    keyHint: text('key_hint').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.provider] })],
)

export const userModelPreferences = sqliteTable('user_model_preferences', {
  userId: text('user_id').primaryKey(),
  defaultProvider: text('default_provider'),
  defaultModelId: text('default_model_id'),
  savedModelsJson: text('saved_models_json').notNull().default('[]'),
  updatedAt: integer('updated_at').notNull(),
})

export const memoryForgotten = sqliteTable(
  'memory_forgotten',
  {
    id: text('id').primaryKey(),
    botId: text('bot_id')
      .notNull()
      .references(() => bots.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull(),
    content: text('content').notNull(),
    forgottenAt: integer('forgotten_at').notNull(),
  },
  (table) => [index('idx_memory_forgotten_pair').on(table.botId, table.userId)],
)

export const botEpisodes = sqliteTable(
  'bot_episodes',
  {
    botId: text('bot_id')
      .notNull()
      .references(() => bots.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull(),
    seq: integer('seq').notNull(),
    conversationId: text('conversation_id').notNull(),
    firstEntryId: integer('first_entry_id').notNull(),
    answerEntryId: integer('answer_entry_id').notNull(),
    summary: text('summary').notNull(),
    topicsJson: text('topics_json').notNull().default('[]'),
    createdAt: integer('created_at').notNull(),
    consolidatedAt: integer('consolidated_at'),
  },
  (table) => [
    primaryKey({ columns: [table.botId, table.userId, table.seq] }),
    uniqueIndex('uidx_episodes_answer').on(table.botId, table.conversationId, table.answerEntryId),
  ],
)

export const botMemoryConsolidations = sqliteTable(
  'bot_memory_consolidations',
  {
    id: text('id').primaryKey(),
    botId: text('bot_id')
      .notNull()
      .references(() => bots.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull(),
    nightDate: text('night_date').notNull(),
    status: text('status').notNull(),
    reason: text('reason').notNull(),
    episodeFromSeq: integer('episode_from_seq'),
    episodeToSeq: integer('episode_to_seq'),
    snapshotJson: text('snapshot_json'),
    draftJson: text('draft_json'),
    changesJson: text('changes_json'),
    failureReason: text('failure_reason'),
    startedAt: integer('started_at').notNull(),
    finishedAt: integer('finished_at'),
  },
  (table) => [
    uniqueIndex('uidx_consolidations_night').on(table.botId, table.userId, table.nightDate),
  ],
)

export const userPreferences = sqliteTable('user_preferences', {
  userId: text('user_id').primaryKey(),
  memoryConsolidationTime: text('memory_consolidation_time'),
  updatedAt: integer('updated_at').notNull(),
})

export const SKILL_PACK_LISTED = 0
export const SKILL_PACK_DELISTED = 1

export const skillPacks = sqliteTable(
  'skill_packs',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull().unique(),
    ownerId: text('owner_id').notNull(),
    ownerName: text('owner_name').notNull(),
    description: text('description').notNull(),
    visibility: text('visibility').notNull().default('self'),
    latestVersionId: text('latest_version_id').notNull(),
    status: integer('status').notNull().default(SKILL_PACK_LISTED),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('idx_skill_packs_owner').on(table.ownerId),
    index('idx_skill_packs_visibility').on(table.visibility, table.status),
  ],
)

export const skillPackVersions = sqliteTable(
  'skill_pack_versions',
  {
    id: text('id').primaryKey(),
    packId: text('pack_id')
      .notNull()
      .references(() => skillPacks.id, { onDelete: 'cascade' }),
    version: text('version').notNull(),
    description: text('description').notNull(),
    skillsJson: text('skills_json').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    createdBy: text('created_by').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [uniqueIndex('uidx_skill_pack_versions').on(table.packId, table.version)],
)

export const skillPackBlobs = sqliteTable('skill_pack_blobs', {
  hash: text('hash').primaryKey(),
  content: text('content').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
})

export const skillPackFiles = sqliteTable(
  'skill_pack_files',
  {
    versionId: text('version_id')
      .notNull()
      .references(() => skillPackVersions.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    contentHash: text('content_hash')
      .notNull()
      .references(() => skillPackBlobs.hash),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.versionId, table.path] })],
)

export const skillPackConnections = sqliteTable(
  'skill_pack_connections',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id').notNull(),
    packId: text('pack_id')
      .notNull()
      .references(() => skillPacks.id, { onDelete: 'cascade' }),
    scope: text('scope').notNull().default('global'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [uniqueIndex('uidx_skill_pack_connections').on(table.ownerId, table.packId)],
)

export const skillPackConnectionBots = sqliteTable(
  'skill_pack_connection_bots',
  {
    connectionId: text('connection_id')
      .notNull()
      .references(() => skillPackConnections.id, { onDelete: 'cascade' }),
    botId: text('bot_id')
      .notNull()
      .references(() => bots.id, { onDelete: 'cascade' }),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.connectionId, table.botId] }),
    index('idx_skill_pack_conn_bots_bot').on(table.botId),
  ],
)
