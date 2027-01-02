import type { SqlExecutor } from '../db/types'
import { AgoraRepository } from '../db/repositories'
import {
  findBuiltinConnector,
  isBuiltinConfigured,
  listBuiltinConnectors,
  type BuiltinConnectorEnv,
} from './builtin-catalog'
import {
  ConnectorValidationError,
  normalizeConnectorDescription,
  normalizeConnectorName,
  parseMcpServersImportJson,
  validateCustomHeaders,
  validateCustomServerUrl,
} from './config'
import {
  AgoraMcpClient,
  sharedMcpClient,
  type McpCallResult,
  type McpTransportTarget,
} from './mcp-client'
import { ConnectorsRepository, type ConnectorRow } from './repo'
import { ConnectorReauthRequiredError, ConnectorRuntime } from './runtime'
import type {
  BotConnectorsOverview,
  BotConnectorView,
  ConnectorDiscoveryResult,
  ConnectorView,
  CreateCustomConnectorInput,
  CustomConnectorAuthType,
  CustomConnectorScope,
  ImportableBot,
  ImportCustomConnectorsInput,
  ImportCustomConnectorsResult,
  SharedBotConnectorSummary,
  UpdateCustomConnectorInput,
} from './types'
import {
  nonSecretConnectorSignature,
  toBuiltinConnectorView,
  toCustomConnectorView,
  toImportableConnectorItem,
} from './views'

export { ConnectorReauthRequiredError }

export interface ConnectorsServiceDeps {
  sql: SqlExecutor
  masterSecret: string
  env?: BuiltinConnectorEnv
  mcpClient?: AgoraMcpClient
}

export class ConnectorsService {
  readonly repo: ConnectorsRepository
  readonly agoraRepo: AgoraRepository
  readonly mcp: AgoraMcpClient
  private readonly env: BuiltinConnectorEnv
  private readonly runtime: ConnectorRuntime

  constructor(deps: ConnectorsServiceDeps) {
    this.repo = new ConnectorsRepository(deps.sql, deps.masterSecret)
    this.agoraRepo = new AgoraRepository(deps.sql)
    this.mcp = deps.mcpClient ?? sharedMcpClient
    this.env = deps.env ?? {}
    this.runtime = new ConnectorRuntime(this.repo, this.mcp, this.env)
  }

  async list(ownerId: string): Promise<ConnectorView[]> {
    const stored = await this.repo.listByOwner(ownerId)
    const customRows = stored.filter((r) => !r.builtin_id)
    const builtinByKey = new Map<string, ConnectorRow>()
    for (const row of stored) {
      if (row.builtin_id) builtinByKey.set(row.builtin_id, row)
    }
    const bindings = await this.repo.listBindingsForConnectors(customRows.map((r) => r.id))

    const builtins = listBuiltinConnectors().map((def) =>
      toBuiltinConnectorView(def, this.env, builtinByKey.get(def.id)),
    )
    const customs = await Promise.all(
      customRows.map((row) =>
        toCustomConnectorView(this.repo, row, bindings.get(row.id) ?? [], true),
      ),
    )
    return [...builtins, ...customs]
  }

  async listForBot(ownerId: string, botId: string): Promise<BotConnectorsOverview> {
    const all = await this.list(ownerId)
    const personal: BotConnectorView[] = all.map((view) => ({
      ...view,
      appliesToBot:
        view.scope === 'global' ? view.connected : Boolean(view.bots?.some((b) => b.id === botId)),
    }))
    const sharedRows = await this.repo.listSharedForBot(botId, ownerId)
    const shared: SharedBotConnectorSummary[] = sharedRows.map((row) => ({
      id: row.id,
      name: row.name,
      description: row.description,
      serverUrl: row.server_url,
      authType: row.auth_type as CustomConnectorAuthType,
      connected: row.status === 'connected',
    }))
    return { personal, shared }
  }

  async listImportable(ownerId: string, targetBotId?: string): Promise<ImportableBot[]> {
    const targetBot = targetBotId ? await this.agoraRepo.getBotById(targetBotId) : undefined
    const targetOwnedByViewer = Boolean(targetBot && targetBot.ownerId === ownerId)

    const myRows = (await this.repo.listByOwner(ownerId)).filter((r) => !r.builtin_id)
    const myBindings = await this.repo.listBindingsForConnectors(myRows.map((r) => r.id))
    const myHeadersMap = new Map<string, Record<string, string>>()
    for (const row of myRows) {
      myHeadersMap.set(row.id, await this.repo.decryptHeaders(row))
    }

    const byBot = new Map<string, ImportableBot>()

    if (targetBotId) {
      for (const row of myRows) {
        if (row.scope === 'global') continue
        if (row.scope === 'bot_shared' && !targetOwnedByViewer) continue
        const boundBots = myBindings.get(row.id) ?? []
        const alreadyOnTarget = boundBots.some((b) => b.id === targetBotId)
        const headers = myHeadersMap.get(row.id) ?? {}
        for (const bot of boundBots) {
          if (bot.id === targetBotId) continue
          const group = byBot.get(bot.id) ?? {
            botId: bot.id,
            botName: bot.name,
            mine: true,
            connectors: [],
          }
          group.connectors.push(
            toImportableConnectorItem(row, headers, {
              own: { shared: row.scope === 'bot_shared' },
              alreadyAdded: alreadyOnTarget,
            }),
          )
          byBot.set(bot.id, group)
        }
      }
    }

    const sharedEntries = await this.repo.listAllSharedForAccessibleBots(ownerId)
    for (const { botId, botName, row } of sharedEntries) {
      if (botId === targetBotId) continue
      const headers = await this.repo.decryptHeaders(row)
      const nonSecretSig = nonSecretConnectorSignature(row.server_url, headers)
      const alreadyAdded = myRows.some((mine) => {
        const mh = myHeadersMap.get(mine.id) ?? {}
        return nonSecretConnectorSignature(mine.server_url, mh) === nonSecretSig
      })
      const group = byBot.get(botId) ?? {
        botId,
        botName,
        mine: false,
        connectors: [],
      }
      group.connectors.push(toImportableConnectorItem(row, headers, { alreadyAdded }))
      byBot.set(botId, group)
    }

    return [...byBot.values()].filter((g) => g.connectors.length > 0)
  }

  async connect(ownerId: string, connectorId: string): Promise<ConnectorView> {
    const builtin = findBuiltinConnector(connectorId)
    if (builtin) {
      if (builtin.auth.type === 'server-env-key') {
        if (!isBuiltinConfigured(builtin, this.env)) {
          throw new ConnectorValidationError(
            `${builtin.name} 需要服务端配置 ${builtin.auth.envKey}`,
          )
        }
        return toBuiltinConnectorView(
          builtin,
          this.env,
          await this.repo.getByOwnerAndBuiltin(ownerId, builtin.id),
        )
      }
      if (builtin.auth.type === 'mcp-oauth') {
        throw new ConnectorValidationError('此连接器需要通过 OAuth 授权连接')
      }
      const target = this.runtime.builtinTarget(ownerId, builtin)
      this.runtime.invalidateDiscovery(builtin.id, target.cacheScope)
      await this.mcp.listTools(target)
      const row = await this.repo.upsertBuiltinConnection({
        ownerId,
        builtinId: builtin.id,
        name: builtin.name,
        description: builtin.description,
        serverUrl: builtin.serverUrl,
        homepageUrl: builtin.homepageUrl,
        iconUrl: builtin.iconUrl,
        authType: builtin.auth.type,
        status: 'connected',
        connectedAt: Date.now(),
      })
      return toBuiltinConnectorView(builtin, this.env, row)
    }

    const row = await this.#requireOwnedCustom(ownerId, connectorId)
    if (row.auth_type === 'mcp-oauth') {
      throw new ConnectorValidationError('此连接器需要通过 OAuth 授权连接')
    }
    const target = await this.runtime.customTarget(row)
    this.runtime.invalidateDiscovery(row.id, target.cacheScope)
    await this.mcp.listTools(target)
    await this.repo.updateStatus(row.id, 'connected', { connectedAt: Date.now() })
    const updated = (await this.repo.getById(row.id))!
    const bindings = await this.repo.listBindingsForConnectors([row.id])
    return toCustomConnectorView(this.repo, updated, bindings.get(row.id) ?? [], true)
  }

  async disconnect(ownerId: string, connectorId: string): Promise<ConnectorView> {
    const builtin = findBuiltinConnector(connectorId)
    if (builtin) {
      if (builtin.autoConnect) {
        throw new ConnectorValidationError(`${builtin.name} 为平台默认连接，无需手动断开`)
      }
      const existing = await this.repo.getByOwnerAndBuiltin(ownerId, builtin.id)
      if (existing) await this.repo.deleteById(existing.id)
      this.runtime.invalidateDiscovery(builtin.id)
      return toBuiltinConnectorView(builtin, this.env, undefined)
    }

    const row = await this.#requireOwnedCustom(ownerId, connectorId)
    await this.repo.updateStatus(row.id, 'disconnected', { clearOAuth: true })
    this.runtime.invalidateDiscovery(row.id)
    const updated = (await this.repo.getById(row.id))!
    const bindings = await this.repo.listBindingsForConnectors([row.id])
    return toCustomConnectorView(this.repo, updated, bindings.get(row.id) ?? [], true)
  }

  async createCustom(ownerId: string, input: CreateCustomConnectorInput): Promise<ConnectorView> {
    const name = normalizeConnectorName(input.name)
    const description = normalizeConnectorDescription(input.description)
    const serverUrl = validateCustomServerUrl(input.serverUrl)
    const headers = validateCustomHeaders(input.headers)
    let authType: CustomConnectorAuthType = input.authType ?? 'none'
    if (authType === 'none' && Object.keys(headers).length > 0) authType = 'headers'
    if (authType === 'headers' && Object.keys(headers).length === 0) {
      throw new ConnectorValidationError('自定义请求头认证至少需要填写一个请求头')
    }
    const scope = this.#normalizeScope(input.scope, authType)
    const botIds =
      scope === 'global' ? [] : await this.#validateBotIds(ownerId, input.botIds ?? [], scope)

    let initialStatus: 'connected' | 'disconnected' = 'disconnected'
    if (authType !== 'mcp-oauth') {
      const probeTarget: McpTransportTarget = {
        connectorId: `probe_${Date.now()}`,
        connectorName: name,
        serverUrl,
        cacheScope: `probe:${ownerId}`,
        headers,
      }
      await this.mcp.listTools(probeTarget)
      initialStatus = 'connected'
    }

    const row = await this.repo.createCustom({
      ownerId,
      name,
      description,
      serverUrl,
      authType,
      scope,
      clientName: input.clientName?.trim() || 'Agora',
      oauthScope: input.oauthScope?.trim() || null,
      status: initialStatus,
      headers,
    })
    if (botIds.length > 0) await this.repo.replaceBindings(row.id, botIds)
    const bindings = await this.repo.listBindingsForConnectors([row.id])
    return toCustomConnectorView(this.repo, row, bindings.get(row.id) ?? [], true)
  }

  async importCustomJson(
    ownerId: string,
    input: ImportCustomConnectorsInput,
  ): Promise<ImportCustomConnectorsResult> {
    const entries = parseMcpServersImportJson(input.json)
    const existingNames = new Set((await this.repo.listByOwner(ownerId)).map((r) => r.name))
    const results: ImportCustomConnectorsResult['results'] = []
    let importedCount = 0
    let failedCount = 0

    for (const entry of entries) {
      const uniqueName = this.#dedupeName(entry.name, existingNames)
      existingNames.add(uniqueName)
      try {
        const scope = this.#normalizeScope(input.scope, entry.authType)
        const botIds =
          scope === 'global' ? [] : await this.#validateBotIds(ownerId, input.botIds ?? [], scope)
        let status: 'connected' | 'disconnected' = 'disconnected'
        if (entry.enabled && entry.authType !== 'mcp-oauth') {
          try {
            await this.mcp.listTools({
              connectorId: `import_${Date.now()}`,
              connectorName: uniqueName,
              serverUrl: entry.serverUrl,
              cacheScope: `import:${ownerId}`,
              headers: entry.headers,
            })
            status = 'connected'
          } catch {
            status = 'disconnected'
          }
        }
        const row = await this.repo.createCustom({
          ownerId,
          name: uniqueName,
          description: entry.description,
          serverUrl: entry.serverUrl,
          authType: entry.authType,
          scope,
          clientName: entry.clientName ?? 'Agora',
          oauthScope: entry.oauthScope ?? null,
          status,
          headers: entry.headers,
        })
        if (botIds.length > 0) await this.repo.replaceBindings(row.id, botIds)
        importedCount += 1
        results.push({ name: uniqueName, ok: true, connectorId: row.id })
      } catch (err) {
        failedCount += 1
        results.push({
          name: entry.name,
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        })
      }
    }

    return { importedCount, failedCount, results }
  }

  async updateCustom(
    ownerId: string,
    connectorId: string,
    input: UpdateCustomConnectorInput,
  ): Promise<ConnectorView> {
    const existing = await this.#requireOwnedCustom(ownerId, connectorId)
    const name = input.name !== undefined ? normalizeConnectorName(input.name) : existing.name
    const description =
      input.description !== undefined
        ? normalizeConnectorDescription(input.description)
        : existing.description
    const serverUrl =
      input.serverUrl !== undefined ? validateCustomServerUrl(input.serverUrl) : existing.server_url
    const headers =
      input.headers !== undefined
        ? validateCustomHeaders(input.headers)
        : await this.repo.decryptHeaders(existing)

    let authType = (input.authType ?? existing.auth_type) as CustomConnectorAuthType
    if (authType === 'none' && Object.keys(headers).length > 0) authType = 'headers'
    if (authType === 'headers' && Object.keys(headers).length === 0) {
      throw new ConnectorValidationError('自定义请求头认证至少需要填写一个请求头')
    }
    const scope = this.#normalizeScope(input.scope ?? existing.scope, authType)
    const urlOrAuthChanged = serverUrl !== existing.server_url || authType !== existing.auth_type

    let nextStatus = existing.status
    if (authType === 'mcp-oauth' && urlOrAuthChanged) {
      nextStatus = 'disconnected'
    } else if (authType !== 'mcp-oauth') {
      const cacheScope = `custom:${ownerId}`
      this.runtime.invalidateDiscovery(existing.id, cacheScope)
      await this.mcp.listTools({
        connectorId: existing.id,
        connectorName: name,
        serverUrl,
        cacheScope,
        headers,
      })
      nextStatus = 'connected'
    }

    const updated = (await this.repo.updateCustom(existing.id, {
      name,
      description,
      serverUrl,
      authType,
      scope,
      clientName: input.clientName !== undefined ? input.clientName.trim() || 'Agora' : undefined,
      oauthScope: input.oauthScope !== undefined ? input.oauthScope.trim() || null : undefined,
      status: nextStatus,
      headers,
      clearOAuth: authType !== 'mcp-oauth' || urlOrAuthChanged,
      connectedAt: nextStatus === 'connected' ? Date.now() : undefined,
    }))!

    if (scope === 'global') {
      await this.repo.replaceBindings(existing.id, [])
    } else if (input.botIds !== undefined) {
      const botIds = await this.#validateBotIds(ownerId, input.botIds, scope)
      await this.repo.replaceBindings(existing.id, botIds)
    }

    this.runtime.invalidateDiscovery(existing.id)
    const bindings = await this.repo.listBindingsForConnectors([existing.id])
    return toCustomConnectorView(this.repo, updated, bindings.get(existing.id) ?? [], true)
  }

  async deleteCustom(ownerId: string, connectorId: string): Promise<{ ok: true; id: string }> {
    const existing = await this.#requireOwnedCustom(ownerId, connectorId)
    await this.repo.deleteById(existing.id)
    this.runtime.invalidateDiscovery(existing.id)
    return { ok: true, id: existing.id }
  }

  async setBotBinding(
    ownerId: string,
    connectorId: string,
    botId: string,
    enabled: boolean,
  ): Promise<{ ok: true; connectorId: string; botId: string; enabled: boolean }> {
    const existing = await this.#requireOwnedCustom(ownerId, connectorId)
    if (existing.scope === 'global') {
      throw new ConnectorValidationError('全局连接器默认对所有 Bot 生效，无需单独绑定')
    }
    if (enabled) await this.#validateBotIds(ownerId, [botId], existing.scope)
    await this.repo.setBotBinding(existing.id, botId, enabled)
    this.runtime.invalidateDiscovery(existing.id)
    return { ok: true, connectorId: existing.id, botId, enabled }
  }

  async startOAuth(
    ownerId: string,
    connectorId: string,
    callbackUrl: string,
    additionalScopes?: string[],
  ) {
    const row = await this.#requireOwnedCustom(ownerId, connectorId)
    return this.runtime.startOAuth(row, callbackUrl, additionalScopes)
  }

  async completeOAuth(
    ownerId: string,
    connectorId: string,
    callbackUrl: string,
    query: Record<string, string | undefined>,
  ) {
    const row = await this.#requireOwnedCustom(ownerId, connectorId)
    return this.runtime.completeOAuth(row, callbackUrl, query)
  }

  discoverForBot(ownerId: string, botId: string): Promise<ConnectorDiscoveryResult> {
    return this.runtime.discoverForBot(ownerId, botId)
  }

  callToolForBot(
    ownerId: string,
    botId: string,
    connectorId: string,
    toolName: string,
    args: Record<string, unknown>,
  ): Promise<McpCallResult> {
    return this.runtime.callToolForBot(ownerId, botId, connectorId, toolName, args)
  }

  #normalizeScope(
    raw: CustomConnectorScope | undefined,
    authType: CustomConnectorAuthType,
  ): CustomConnectorScope {
    if (raw === 'bot_shared') return authType === 'mcp-oauth' ? 'bots' : 'bot_shared'
    if (raw === 'bots') return 'bots'
    return 'global'
  }

  async #validateBotIds(
    ownerId: string,
    botIds: readonly string[],
    scope: CustomConnectorScope,
  ): Promise<string[]> {
    const valid: string[] = []
    for (const id of new Set(botIds)) {
      const bot = await this.agoraRepo.getBotById(id)
      if (!bot) continue
      if (scope === 'bot_shared' && bot.ownerId !== ownerId) {
        throw new ConnectorValidationError('只有 Bot 所有者可以开启「同 Bot 共用」')
      }
      valid.push(bot.id)
    }
    return valid
  }

  async #requireOwnedCustom(ownerId: string, connectorId: string): Promise<ConnectorRow> {
    const row = await this.repo.getById(connectorId)
    if (!row || row.owner_id !== ownerId || row.builtin_id) {
      throw new ConnectorValidationError('未找到该自定义连接器或无权操作')
    }
    return row
  }

  #dedupeName(base: string, existing: Set<string>): string {
    if (!existing.has(base)) return base
    for (let i = 2; i < 100; i += 1) {
      const candidate = `${base} (${i})`
      if (!existing.has(candidate)) return candidate
    }
    return `${base} (${Date.now().toString().slice(-4)})`
  }
}
