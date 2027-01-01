import {
  completeMcpSignIn,
  createMcpAuthProvider,
  McpOAuthAuthorizationRequiredError,
  OAuthError,
  startMcpSignIn,
} from '@earendil-works/pi-mcp/oauth'
import {
  isBuiltinConfigured,
  listBuiltinConnectors,
  resolveBuiltinEnvKey,
  type BuiltinConnectorEnv,
} from './builtin-catalog'
import { ConnectorValidationError } from './config'
import {
  AgoraMcpClient,
  McpGatewayError,
  type McpCallResult,
  type McpTransportTarget,
} from './mcp-client'
import type { ConnectorRow, ConnectorsRepository } from './repo'
import type { BuiltinConnectorDefinition, ConnectorDiscoveryResult } from './types'

export class ConnectorReauthRequiredError extends Error {
  constructor(
    public readonly connectorId: string,
    public readonly connectorName: string,
  ) {
    super(`连接器「${connectorName}」的授权已失效，需要重新授权`)
    this.name = 'ConnectorReauthRequiredError'
  }
}

export class ConnectorRuntime {
  constructor(
    private readonly repo: ConnectorsRepository,
    private readonly mcp: AgoraMcpClient,
    private readonly env: BuiltinConnectorEnv,
  ) {}

  async startOAuth(
    row: ConnectorRow,
    callbackUrl: string,
    additionalScopes?: string[],
  ): Promise<
    | { kind: 'authorized'; connectorName: string }
    | { kind: 'redirect'; connectorName: string; authorizationUrl: string }
  > {
    if (row.auth_type !== 'mcp-oauth') {
      throw new ConnectorValidationError('该连接器不是 OAuth 认证类型')
    }
    const store = this.repo.createMcpOAuthStore(row.id, row.server_url)
    const mergedScope = [
      ...new Set([...(row.oauth_scope?.split(/\s+/) ?? []), ...(additionalScopes ?? [])]),
    ]
      .filter(Boolean)
      .join(' ')
    const settings = {
      clientName: row.client_name || 'Agora',
      ...(mergedScope ? { scope: mergedScope } : {}),
    }

    const result = await startMcpSignIn({
      serverUrl: row.server_url,
      store,
      settings,
      clientName: settings.clientName,
      redirectUrl: callbackUrl,
    })

    if (result.kind === 'authorized') {
      await this.repo.updateStatus(row.id, 'connected', { connectedAt: Date.now() })
      this.mcp.invalidate(row.id)
      return { kind: 'authorized', connectorName: row.name }
    }

    const existingEnv = await this.repo.loadOAuthEnvelope(row)
    const hasTokens = Boolean(existingEnv?.state?.tokens?.access_token)
    await this.repo.saveOAuthEnvelope(
      row.id,
      {
        state: existingEnv?.state ?? { serverUrl: row.server_url },
        pendingAuthorization: result,
        pendingRedirectUrl: callbackUrl,
      },
      { status: hasTokens ? row.status : 'pending' },
    )
    return {
      kind: 'redirect',
      connectorName: row.name,
      authorizationUrl: result.authorizationUrl,
    }
  }

  async completeOAuth(
    row: ConnectorRow,
    callbackUrl: string,
    query: Record<string, string | undefined>,
  ): Promise<{ connectorName: string }> {
    if (query.error) {
      throw new ConnectorValidationError(query.error_description || `授权失败：${query.error}`)
    }
    if (!query.code || !query.state) {
      throw new ConnectorValidationError('回调参数缺少授权码或状态参数')
    }
    const envelope = await this.repo.loadOAuthEnvelope(row)
    if (!envelope?.pendingAuthorization) {
      throw new ConnectorValidationError('授权会话已失效或尚未发起，请重新点击连接')
    }

    const store = this.repo.createMcpOAuthStore(row.id, row.server_url)
    const settings = {
      clientName: row.client_name || 'Agora',
      ...(row.oauth_scope ? { scope: row.oauth_scope } : {}),
    }
    const redirectUrl = envelope.pendingRedirectUrl || callbackUrl
    await completeMcpSignIn({
      serverUrl: row.server_url,
      store,
      settings,
      clientName: settings.clientName,
      redirectUrl,
      authorization: envelope.pendingAuthorization,
      response: {
        code: query.code,
        state: query.state,
        ...(query.iss ? { iss: query.iss } : {}),
      },
    })

    const freshRow = (await this.repo.getById(row.id))!
    const freshEnv = await this.repo.loadOAuthEnvelope(freshRow)
    if (!freshEnv?.state?.tokens?.access_token) {
      throw new ConnectorValidationError('未获取到有效访问令牌')
    }
    await this.repo.saveOAuthEnvelope(
      row.id,
      {
        state: freshEnv.state,
        pendingRedirectUrl: redirectUrl,
      },
      {
        status: 'connected',
        expiresAt: freshEnv.state.tokensExpireAt ?? null,
        connectedAt: Date.now(),
      },
    )
    this.mcp.invalidate(row.id)
    return { connectorName: row.name }
  }

  /** Runtime discovery for a specific Bot conversation (global + Bot-bound + shared). */
  async discoverForBot(ownerId: string, botId: string): Promise<ConnectorDiscoveryResult> {
    const targets = await this.#resolveRuntimeTargets(ownerId, botId)
    if (targets.length === 0) return { tools: [], connectors: [] }

    const groups = await Promise.all(
      targets.map(async (target) => {
        const res = await this.mcp.listToolsWithBudget(target)
        return { target, ...res }
      }),
    )

    return {
      tools: groups.flatMap((g) => g.tools),
      connectors: groups.map(({ target, tools, available }) => ({
        id: target.connectorId,
        name: target.connectorName,
        available,
        toolCount: tools.length,
      })),
    }
  }

  async callToolForBot(
    ownerId: string,
    botId: string,
    connectorId: string,
    toolName: string,
    args: Record<string, unknown>,
  ): Promise<McpCallResult> {
    const targets = await this.#resolveRuntimeTargets(ownerId, botId)
    const target = targets.find((t) => t.connectorId === connectorId)
    if (!target) {
      return {
        isError: true,
        content: [{ type: 'text', text: '当前 Bot 未启用该连接器，或连接已断开。' }],
      }
    }

    try {
      return await this.mcp.callTool(target, toolName, args)
    } catch (err) {
      const root = err instanceof McpGatewayError && err.cause ? err.cause : err
      const isOAuthFail =
        root instanceof McpOAuthAuthorizationRequiredError ||
        (root instanceof OAuthError &&
          ['invalid_grant', 'invalid_token', 'invalid_client', 'unauthorized_client'].includes(
            root.code,
          )) ||
        (root instanceof Error && root.message.includes('401'))

      if (isOAuthFail && target.authProvider) {
        await this.repo.updateStatus(connectorId, 'reauth_required').catch(() => undefined)
        this.mcp.invalidate(connectorId)
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: `连接器「${target.connectorName}」授权已过期，系统已标记为需重新授权，请引导用户在页面右上角或连接器管理页完成重新授权后重试。`,
            },
          ],
        }
      }
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: err instanceof Error ? err.message : String(err),
          },
        ],
      }
    }
  }

  builtinTarget(ownerId: string, def: BuiltinConnectorDefinition): McpTransportTarget {
    const headers: Record<string, string> = {}
    if (def.auth.type === 'server-env-key') {
      const key = resolveBuiltinEnvKey(def, this.env)
      if (key) {
        headers[def.auth.headerName ?? 'Authorization'] = `${def.auth.prefix ?? 'Bearer '}${key}`
      }
    }
    return {
      connectorId: def.id,
      connectorName: def.name,
      serverUrl: def.serverUrl,
      cacheScope: `builtin:${ownerId}`,
      ...(Object.keys(headers).length > 0 ? { headers } : {}),
    }
  }

  async customTarget(row: ConnectorRow): Promise<McpTransportTarget> {
    const headers = await this.repo.decryptHeaders(row)
    let authProvider: McpTransportTarget['authProvider']
    if (row.auth_type === 'mcp-oauth') {
      const env = await this.repo.loadOAuthEnvelope(row)
      const store = this.repo.createMcpOAuthStore(row.id, row.server_url)
      authProvider = createMcpAuthProvider({
        serverUrl: row.server_url,
        store,
        settings: () => ({
          clientName: row.client_name || 'Agora',
          ...(row.oauth_scope ? { scope: row.oauth_scope } : {}),
        }),
        clientName: row.client_name || 'Agora',
        redirectUrl: env?.pendingRedirectUrl,
        onChallenge: () => undefined,
      })
    }
    return {
      connectorId: row.id,
      connectorName: row.name,
      serverUrl: row.server_url,
      cacheScope: `custom:${row.owner_id}`,
      ...(Object.keys(headers).length > 0 ? { headers } : {}),
      ...(authProvider ? { authProvider } : {}),
    }
  }

  async #resolveRuntimeTargets(ownerId: string, botId: string): Promise<McpTransportTarget[]> {
    const targets: McpTransportTarget[] = []
    const stored = await this.repo.listByOwner(ownerId)
    const builtinByKey = new Map<string, ConnectorRow>()
    const customRows: ConnectorRow[] = []

    for (const row of stored) {
      if (row.builtin_id) builtinByKey.set(row.builtin_id, row)
      else customRows.push(row)
    }

    for (const def of listBuiltinConnectors()) {
      const row = builtinByKey.get(def.id)
      const isConnected = def.autoConnect
        ? isBuiltinConfigured(def, this.env)
        : row?.status === 'connected'
      if (!isConnected) continue
      targets.push(this.builtinTarget(ownerId, def))
    }

    const bindings = await this.repo.listBindingsForConnectors(customRows.map((r) => r.id))
    for (const row of customRows) {
      if (row.status !== 'connected') continue
      if (row.scope !== 'global') {
        const bound = bindings.get(row.id) ?? []
        if (!bound.some((b) => b.id === botId)) continue
      }
      targets.push(await this.customTarget(row))
    }

    const sharedRows = await this.repo.listSharedForBot(botId, ownerId)
    for (const row of sharedRows) {
      targets.push(await this.customTarget(row))
    }

    targets.sort(
      (a, b) =>
        a.connectorName.localeCompare(b.connectorName, 'zh-CN') ||
        a.connectorId.localeCompare(b.connectorId),
    )
    return targets
  }
}
