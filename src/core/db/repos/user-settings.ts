import type { SavedModelEntry, SqlExecutor, SupportedModelProvider } from '../types'

interface UserCredentialRow extends Record<string, unknown> {
  user_id: string
  provider: string
  encrypted_api_key: string
  key_hint: string
  updated_at: number
}

interface UserModelPrefRow extends Record<string, unknown> {
  user_id: string
  default_provider: string | null
  default_model_id: string | null
  saved_models_json: string
  updated_at: number
}

export interface UserCredentialRecord {
  provider: SupportedModelProvider
  encryptedApiKey: string
  keyHint: string
  updatedAt: number
}

export interface UserModelPreferencesRecord {
  defaultProvider: SupportedModelProvider | null
  defaultModelId: string | null
  savedModels: SavedModelEntry[]
  updatedAt: number
}

export class UserSettingsRepository {
  constructor(private readonly sql: SqlExecutor) {}

  async listUserCredentials(userId: string): Promise<UserCredentialRecord[]> {
    const rows = await this.sql.query<UserCredentialRow>(
      `SELECT user_id, provider, encrypted_api_key, key_hint, updated_at
       FROM user_provider_credentials
       WHERE user_id = ?`,
      [userId],
    )
    return rows.map((r) => ({
      provider: r.provider as SupportedModelProvider,
      encryptedApiKey: r.encrypted_api_key,
      keyHint: r.key_hint,
      updatedAt: r.updated_at,
    }))
  }

  async upsertUserCredential(
    userId: string,
    provider: SupportedModelProvider,
    encryptedApiKey: string,
    keyHint: string,
  ): Promise<void> {
    const now = Date.now()
    await this.sql.execute(
      `INSERT INTO user_provider_credentials (user_id, provider, encrypted_api_key, key_hint, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id, provider) DO UPDATE SET
         encrypted_api_key = excluded.encrypted_api_key,
         key_hint = excluded.key_hint,
         updated_at = excluded.updated_at`,
      [userId, provider, encryptedApiKey, keyHint, now],
    )
  }

  async deleteUserCredential(userId: string, provider: SupportedModelProvider): Promise<boolean> {
    const res = await this.sql.execute(
      'DELETE FROM user_provider_credentials WHERE user_id = ? AND provider = ?',
      [userId, provider],
    )
    return res.changes > 0
  }

  async getUserModelPreferences(userId: string): Promise<UserModelPreferencesRecord> {
    const rows = await this.sql.query<UserModelPrefRow>(
      `SELECT user_id, default_provider, default_model_id, saved_models_json, updated_at
       FROM user_model_preferences
       WHERE user_id = ?`,
      [userId],
    )
    const row = rows[0]
    if (!row) {
      return {
        defaultProvider: null,
        defaultModelId: null,
        savedModels: [],
        updatedAt: 0,
      }
    }
    let savedModels: SavedModelEntry[] = []
    try {
      const parsed = JSON.parse(row.saved_models_json)
      if (Array.isArray(parsed)) {
        savedModels = parsed.filter(
          (item): item is SavedModelEntry =>
            Boolean(item) &&
            typeof item.provider === 'string' &&
            typeof item.modelId === 'string' &&
            typeof item.name === 'string',
        )
      }
    } catch {
      savedModels = []
    }
    return {
      defaultProvider: (row.default_provider as SupportedModelProvider | null) ?? null,
      defaultModelId: row.default_model_id ?? null,
      savedModels,
      updatedAt: row.updated_at,
    }
  }

  async upsertUserModelPreferences(
    userId: string,
    patch: {
      defaultProvider?: SupportedModelProvider | null
      defaultModelId?: string | null
      savedModels?: SavedModelEntry[]
    },
  ): Promise<UserModelPreferencesRecord> {
    const current = await this.getUserModelPreferences(userId)
    const nextDefaultProvider =
      patch.defaultProvider !== undefined ? patch.defaultProvider : current.defaultProvider
    const nextDefaultModelId =
      patch.defaultModelId !== undefined ? patch.defaultModelId : current.defaultModelId
    const nextSavedModels =
      patch.savedModels !== undefined ? patch.savedModels : current.savedModels
    const now = Date.now()
    await this.sql.execute(
      `INSERT INTO user_model_preferences (user_id, default_provider, default_model_id, saved_models_json, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         default_provider = excluded.default_provider,
         default_model_id = excluded.default_model_id,
         saved_models_json = excluded.saved_models_json,
         updated_at = excluded.updated_at`,
      [userId, nextDefaultProvider, nextDefaultModelId, JSON.stringify(nextSavedModels), now],
    )
    return {
      defaultProvider: nextDefaultProvider,
      defaultModelId: nextDefaultModelId,
      savedModels: nextSavedModels,
      updatedAt: now,
    }
  }
}
