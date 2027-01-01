import type {
  McpOAuthServerStore,
  McpOAuthState,
  McpSignInRedirect,
} from '@earendil-works/pi-mcp/oauth'
import type { SqlExecutor } from '../db/types'
import { decryptSecret, encryptSecret } from '../crypto/secret-box'
import type {
  ConnectorAuthType,
  ConnectorBotRef,
  ConnectorStatus,
  CustomConnectorScope,
} from './types'

export interface StoredOAuthEnvelope {
  state: McpOAuthState
  pendingAuthorization?: McpSignInRedirect
  pendingRedirectUrl?: string
}

export interface ConnectorRow {
  [key: string]: unknown
  id: string
  owner_id: string
  builtin_id: string | null
  name: string
  description: string
  server_url: string
  homepage_url: string
  icon_url: string
  auth_type: ConnectorAuthType
  scope: CustomConnectorScope
  client_name: string | null
  oauth_scope: string | null
  status: ConnectorStatus
  account_name: string | null
  encrypted_headers: string | null
  encrypted_oauth_state: string | null
  expires_at: number | null
  connected_at: number | null
  created_at: number
  updated_at: number
}

interface BindingRow {
  [key: string]: unknown
  connector_id: string
  bot_id: string
  bot_name: string
  enabled: number
}

export class ConnectorsRepository {
  constructor(
    private readonly sql: SqlExecutor,
    private readonly masterSecret: string,
  ) {}

  async listByOwner(ownerId: string): Promise<ConnectorRow[]> {
    return this.sql.query<ConnectorRow>(
      `SELECT * FROM user_connectors WHERE owner_id = ? ORDER BY created_at ASC`,
      [ownerId],
    )
  }

  async getById(id: string): Promise<ConnectorRow | undefined> {
    const rows = await this.sql.query<ConnectorRow>(
      `SELECT * FROM user_connectors WHERE id = ? LIMIT 1`,
      [id],
    )
    return rows[0]
  }

  async getByOwnerAndBuiltin(
    ownerId: string,
    builtinId: string,
  ): Promise<ConnectorRow | undefined> {
    const rows = await this.sql.query<ConnectorRow>(
      `SELECT * FROM user_connectors WHERE owner_id = ? AND builtin_id = ? LIMIT 1`,
      [ownerId, builtinId],
    )
    return rows[0]
  }

  async upsertBuiltinConnection(params: {
    ownerId: string
    builtinId: string
    name: string
    description: string
    serverUrl: string
    homepageUrl: string
    iconUrl?: string
    authType: ConnectorAuthType
    status: ConnectorStatus
    accountName?: string | null
    encryptedOAuthState?: string | null
    expiresAt?: number | null
    connectedAt?: number | null
  }): Promise<ConnectorRow> {
    const existing = await this.getByOwnerAndBuiltin(params.ownerId, params.builtinId)
    const now = Date.now()
    if (existing) {
      await this.sql.execute(
        `UPDATE user_connectors
         SET name = ?, description = ?, server_url = ?, homepage_url = ?, icon_url = ?,
             auth_type = ?, status = ?, account_name = ?,
             encrypted_oauth_state = COALESCE(?, encrypted_oauth_state),
             expires_at = ?, connected_at = ?, updated_at = ?
         WHERE id = ?`,
        [
          params.name,
          params.description,
          params.serverUrl,
          params.homepageUrl,
          params.iconUrl ?? '',
          params.authType,
          params.status,
          params.accountName ?? existing.account_name,
          params.encryptedOAuthState === undefined ? null : params.encryptedOAuthState,
          params.expiresAt ?? existing.expires_at,
          params.connectedAt ?? existing.connected_at,
          now,
          existing.id,
        ],
      )
      return (await this.getById(existing.id))!
    }

    const id = `conn_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`
    await this.sql.execute(
      `INSERT INTO user_connectors (
         id, owner_id, builtin_id, name, description, server_url, homepage_url, icon_url,
         auth_type, scope, status, account_name, encrypted_oauth_state, expires_at,
         connected_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'global', ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        params.ownerId,
        params.builtinId,
        params.name,
        params.description,
        params.serverUrl,
        params.homepageUrl,
        params.iconUrl ?? '',
        params.authType,
        params.status,
        params.accountName ?? null,
        params.encryptedOAuthState ?? null,
        params.expiresAt ?? null,
        params.connectedAt ?? null,
        now,
        now,
      ],
    )
    return (await this.getById(id))!
  }

  async createCustom(params: {
    ownerId: string
    name: string
    description: string
    serverUrl: string
    authType: ConnectorAuthType
    scope: CustomConnectorScope
    clientName?: string | null
    oauthScope?: string | null
    status: ConnectorStatus
    headers?: Record<string, string>
  }): Promise<ConnectorRow> {
    const id = `mcp_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`
    const now = Date.now()
    const encryptedHeaders =
      params.headers && Object.keys(params.headers).length > 0
        ? await encryptSecret(JSON.stringify(params.headers), this.masterSecret)
        : null
    const connectedAt = params.status === 'connected' ? now : null
    await this.sql.execute(
      `INSERT INTO user_connectors (
         id, owner_id, builtin_id, name, description, server_url, homepage_url, icon_url,
         auth_type, scope, client_name, oauth_scope, status, encrypted_headers,
         connected_at, created_at, updated_at
       ) VALUES (?, ?, NULL, ?, ?, ?, '', '', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        params.ownerId,
        params.name,
        params.description,
        params.serverUrl,
        params.authType,
        params.scope,
        params.clientName ?? null,
        params.oauthScope ?? null,
        params.status,
        encryptedHeaders,
        connectedAt,
        now,
        now,
      ],
    )
    return (await this.getById(id))!
  }

  async updateCustom(
    id: string,
    patch: {
      name?: string
      description?: string
      serverUrl?: string
      authType?: ConnectorAuthType
      scope?: CustomConnectorScope
      clientName?: string | null
      oauthScope?: string | null
      status?: ConnectorStatus
      headers?: Record<string, string>
      clearOAuth?: boolean
      connectedAt?: number | null
    },
  ): Promise<ConnectorRow | undefined> {
    const existing = await this.getById(id)
    if (!existing) return undefined
    const now = Date.now()
    const encryptedHeaders =
      patch.headers !== undefined
        ? Object.keys(patch.headers).length > 0
          ? await encryptSecret(JSON.stringify(patch.headers), this.masterSecret)
          : null
        : existing.encrypted_headers

    await this.sql.execute(
      `UPDATE user_connectors
       SET name = ?, description = ?, server_url = ?, auth_type = ?, scope = ?,
           client_name = ?, oauth_scope = ?, status = ?, encrypted_headers = ?,
           encrypted_oauth_state = ?, account_name = ?, expires_at = ?, connected_at = ?,
           updated_at = ?
       WHERE id = ?`,
      [
        patch.name ?? existing.name,
        patch.description ?? existing.description,
        patch.serverUrl ?? existing.server_url,
        patch.authType ?? existing.auth_type,
        patch.scope ?? existing.scope,
        patch.clientName !== undefined ? patch.clientName : existing.client_name,
        patch.oauthScope !== undefined ? patch.oauthScope : existing.oauth_scope,
        patch.status ?? existing.status,
        encryptedHeaders,
        patch.clearOAuth ? null : existing.encrypted_oauth_state,
        patch.clearOAuth ? null : existing.account_name,
        patch.clearOAuth ? null : existing.expires_at,
        patch.connectedAt !== undefined ? patch.connectedAt : existing.connected_at,
        now,
        id,
      ],
    )
    return this.getById(id)
  }

  async updateStatus(
    id: string,
    status: ConnectorStatus,
    extra?: { connectedAt?: number | null; clearOAuth?: boolean },
  ): Promise<void> {
    const now = Date.now()
    await this.sql.execute(
      `UPDATE user_connectors
       SET status = ?,
           connected_at = COALESCE(?, connected_at),
           encrypted_oauth_state = CASE WHEN ? = 1 THEN NULL ELSE encrypted_oauth_state END,
           account_name = CASE WHEN ? = 1 THEN NULL ELSE account_name END,
           expires_at = CASE WHEN ? = 1 THEN NULL ELSE expires_at END,
           updated_at = ?
       WHERE id = ?`,
      [
        status,
        extra?.connectedAt ?? null,
        extra?.clearOAuth ? 1 : 0,
        extra?.clearOAuth ? 1 : 0,
        extra?.clearOAuth ? 1 : 0,
        now,
        id,
      ],
    )
  }

  async deleteById(id: string): Promise<void> {
    await this.sql.execute(`DELETE FROM user_connectors WHERE id = ?`, [id])
  }

  async decryptHeaders(row: ConnectorRow): Promise<Record<string, string>> {
    if (!row.encrypted_headers) return {}
    try {
      const json = await decryptSecret(row.encrypted_headers, this.masterSecret)
      const parsed = JSON.parse(json) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, string>
      }
      return {}
    } catch {
      return {}
    }
  }

  async loadOAuthEnvelope(row: ConnectorRow): Promise<StoredOAuthEnvelope | undefined> {
    if (!row.encrypted_oauth_state) return undefined
    try {
      const raw = await decryptSecret(row.encrypted_oauth_state, this.masterSecret)
      return JSON.parse(raw) as StoredOAuthEnvelope
    } catch {
      return undefined
    }
  }

  async saveOAuthEnvelope(
    id: string,
    envelope: StoredOAuthEnvelope,
    opts?: {
      status?: ConnectorStatus
      accountName?: string | null
      expiresAt?: number | null
      connectedAt?: number | null
    },
  ): Promise<void> {
    const encrypted = await encryptSecret(JSON.stringify(envelope), this.masterSecret)
    const now = Date.now()
    await this.sql.execute(
      `UPDATE user_connectors
       SET encrypted_oauth_state = ?,
           status = COALESCE(?, status),
           account_name = COALESCE(?, account_name),
           expires_at = COALESCE(?, expires_at),
           connected_at = COALESCE(?, connected_at),
           updated_at = ?
       WHERE id = ?`,
      [
        encrypted,
        opts?.status ?? null,
        opts?.accountName ?? null,
        opts?.expiresAt ?? null,
        opts?.connectedAt ?? null,
        now,
        id,
      ],
    )
  }

  createMcpOAuthStore(connectorId: string, serverUrl: string): McpOAuthServerStore {
    let lockChain: Promise<unknown> = Promise.resolve()
    return {
      load: async () => {
        const row = await this.getById(connectorId)
        if (!row) return undefined
        const env = await this.loadOAuthEnvelope(row)
        return env?.state
      },
      save: async (state) => {
        const row = await this.getById(connectorId)
        if (!row) return
        const existing = await this.loadOAuthEnvelope(row)
        await this.saveOAuthEnvelope(
          connectorId,
          {
            state: { ...state, serverUrl: state.serverUrl || serverUrl },
            pendingAuthorization: existing?.pendingAuthorization,
            pendingRedirectUrl: existing?.pendingRedirectUrl,
          },
          {
            expiresAt: state.tokensExpireAt ?? null,
          },
        )
      },
      withRefreshLock: async <T>(fn: () => Promise<T>): Promise<T> => {
        const prev = lockChain
        let release!: () => void
        lockChain = new Promise<void>((resolve) => {
          release = resolve
        })
        await prev.catch(() => undefined)
        try {
          return await fn()
        } finally {
          release()
        }
      },
    }
  }

  async listBindingsForConnectors(
    connectorIds: readonly string[],
  ): Promise<Map<string, ConnectorBotRef[]>> {
    const map = new Map<string, ConnectorBotRef[]>()
    if (connectorIds.length === 0) return map
    const placeholders = connectorIds.map(() => '?').join(', ')
    const rows = await this.sql.query<BindingRow>(
      `SELECT b.connector_id, b.bot_id, bots.name AS bot_name, b.enabled
       FROM connector_bot_bindings b
       JOIN bots ON bots.id = b.bot_id
       WHERE b.connector_id IN (${placeholders}) AND b.enabled = 1
       ORDER BY bots.created_at ASC`,
      connectorIds,
    )
    for (const row of rows) {
      const list = map.get(row.connector_id) ?? []
      list.push({ id: row.bot_id, name: row.bot_name })
      map.set(row.connector_id, list)
    }
    return map
  }

  async replaceBindings(connectorId: string, botIds: readonly string[]): Promise<void> {
    await this.sql.execute(`DELETE FROM connector_bot_bindings WHERE connector_id = ?`, [
      connectorId,
    ])
    const now = Date.now()
    for (const botId of new Set(botIds)) {
      await this.sql.execute(
        `INSERT INTO connector_bot_bindings (connector_id, bot_id, enabled, created_at, updated_at)
         VALUES (?, ?, 1, ?, ?)`,
        [connectorId, botId, now, now],
      )
    }
  }

  async setBotBinding(connectorId: string, botId: string, enabled: boolean): Promise<void> {
    const now = Date.now()
    if (!enabled) {
      await this.sql.execute(
        `DELETE FROM connector_bot_bindings WHERE connector_id = ? AND bot_id = ?`,
        [connectorId, botId],
      )
      return
    }
    await this.sql.execute(
      `INSERT INTO connector_bot_bindings (connector_id, bot_id, enabled, created_at, updated_at)
       VALUES (?, ?, 1, ?, ?)
       ON CONFLICT(connector_id, bot_id) DO UPDATE SET enabled = 1, updated_at = excluded.updated_at`,
      [connectorId, botId, now, now],
    )
  }

  async listSharedForBot(botId: string, excludeOwnerId: string): Promise<ConnectorRow[]> {
    return this.sql.query<ConnectorRow>(
      `SELECT c.*
       FROM user_connectors c
       JOIN connector_bot_bindings b ON b.connector_id = c.id
       WHERE b.bot_id = ? AND b.enabled = 1
         AND c.scope = 'bot_shared'
         AND c.owner_id != ?
         AND c.status = 'connected'
       ORDER BY c.created_at ASC`,
      [botId, excludeOwnerId],
    )
  }

  async listAllSharedForAccessibleBots(
    viewerId: string,
  ): Promise<Array<{ botId: string; botName: string; row: ConnectorRow }>> {
    const rows = await this.sql.query<
      ConnectorRow & { bound_bot_id: string; bound_bot_name: string }
    >(
      `SELECT c.*, b.bot_id AS bound_bot_id, bots.name AS bound_bot_name
       FROM user_connectors c
       JOIN connector_bot_bindings b ON b.connector_id = c.id AND b.enabled = 1
       JOIN bots ON bots.id = b.bot_id
       WHERE c.scope = 'bot_shared'
         AND c.owner_id != ?
         AND bots.visibility = 'public'
       ORDER BY bots.created_at ASC, c.created_at ASC`,
      [viewerId],
    )
    return rows.map((r) => ({
      botId: r.bound_bot_id,
      botName: r.bound_bot_name,
      row: r,
    }))
  }
}
