import type { AuthProvider, LlmContent } from '@earendil-works/pi-mcp'
import {
  createMcpToolName,
  limitMcpContent,
  McpClient,
  normalizeMcpInputSchema,
  StreamableHttpTransport,
  toLlmContent,
} from '@earendil-works/pi-mcp'
import type { ConnectorToolDefinition } from './types'

const DISCOVERY_TIMEOUT_MS = 5_000
export const DISCOVERY_FRESH_MS = 60_000
export const DISCOVERY_STALE_MS = 30 * 60_000
const CALL_TIMEOUT_MS = 120_000

export type DiscoveryInvalidateListener = (connectorId: string, cacheScope?: string) => void

function unrefTimer(timer: ReturnType<typeof setTimeout>): void {
  if (typeof timer === 'object' && timer !== null && 'unref' in timer) {
    const candidate = (timer as { unref?: unknown }).unref
    if (typeof candidate === 'function') candidate.call(timer)
  }
}

export class McpGatewayError extends Error {
  override cause?: unknown
  constructor(message: string, cause?: unknown) {
    super(message)
    this.name = 'McpGatewayError'
    this.cause = cause
  }
}

export interface McpTransportTarget {
  connectorId: string
  connectorName: string
  serverUrl: string
  cacheScope: string
  headers?: Record<string, string>
  authProvider?: AuthProvider
}

export interface McpCallResult {
  content: LlmContent[]
  isError: boolean
}

interface DiscoveryCacheEntry {
  value?: ConnectorToolDefinition[]
  freshUntil: number
  staleUntil: number
  inFlight?: Promise<ConnectorToolDefinition[]>
}

export class AgoraMcpClient {
  #discoveries = new Map<string, DiscoveryCacheEntry>()
  #cooldowns = new Map<string, number>()
  #invalidateListeners = new Set<DiscoveryInvalidateListener>()

  onInvalidate(listener: DiscoveryInvalidateListener): () => void {
    this.#invalidateListeners.add(listener)
    return () => {
      this.#invalidateListeners.delete(listener)
    }
  }

  invalidate(connectorId: string, cacheScope?: string): void {
    if (cacheScope) {
      this.#discoveries.delete(`${connectorId}\0${cacheScope}`)
      this.#cooldowns.delete(`${cacheScope}\0${connectorId}`)
    } else {
      const prefix = `${connectorId}\0`
      for (const key of this.#discoveries.keys()) {
        if (key.startsWith(prefix)) this.#discoveries.delete(key)
      }
      const suffix = `\0${connectorId}`
      for (const key of this.#cooldowns.keys()) {
        if (key.endsWith(suffix)) this.#cooldowns.delete(key)
      }
    }
    for (const listener of this.#invalidateListeners) {
      listener(connectorId, cacheScope)
    }
  }

  async listTools(target: McpTransportTarget): Promise<ConnectorToolDefinition[]> {
    const cacheKey = `${target.connectorId}\0${target.cacheScope}`
    const now = Date.now()
    const cached = this.#discoveries.get(cacheKey)
    if (cached?.value !== undefined && cached.freshUntil > now) {
      return cached.value
    }
    if (cached?.value !== undefined && cached.staleUntil > now) {
      this.#revalidateInBackground(cacheKey, target, cached)
      return cached.value
    }
    if (cached?.inFlight) {
      return cached.inFlight
    }

    const inFlight = this.discoverTools(target)
    const entry: DiscoveryCacheEntry = { freshUntil: 0, staleUntil: 0, inFlight }
    this.#discoveries.set(cacheKey, entry)
    try {
      const tools = await inFlight
      if (this.#discoveries.get(cacheKey) === entry) {
        const settledAt = Date.now()
        entry.value = tools
        entry.freshUntil = settledAt + DISCOVERY_FRESH_MS
        entry.staleUntil = settledAt + DISCOVERY_STALE_MS
        entry.inFlight = undefined
      }
      return tools
    } catch (err) {
      if (this.#discoveries.get(cacheKey) === entry) {
        this.#discoveries.delete(cacheKey)
      }
      throw err
    }
  }

  async listToolsWithBudget(
    target: McpTransportTarget,
    budgetMs = 1_200,
    cooldownMs = 30_000,
  ): Promise<{ tools: ConnectorToolDefinition[]; available: boolean }> {
    const cooldownKey = `${target.cacheScope}\0${target.connectorId}`
    const cooldownUntil = this.#cooldowns.get(cooldownKey)
    if (cooldownUntil && cooldownUntil > Date.now()) {
      return { tools: [], available: false }
    }

    const discovery = this.listTools(target)
      .then((tools) => {
        this.#cooldowns.delete(cooldownKey)
        return { tools, available: true }
      })
      .catch((err) => {
        if (cooldownMs > 0 && err instanceof McpGatewayError) {
          this.#cooldowns.set(cooldownKey, Date.now() + cooldownMs)
        }
        return { tools: [] as ConnectorToolDefinition[], available: false }
      })

    if (budgetMs <= 0) return discovery

    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<{ tools: ConnectorToolDefinition[]; available: boolean }>(
      (resolve) => {
        timer = setTimeout(() => {
          if (cooldownMs > 0) {
            this.#cooldowns.set(cooldownKey, Date.now() + cooldownMs)
          }
          resolve({ tools: [], available: false })
        }, budgetMs)
        unrefTimer(timer)
      },
    )

    try {
      return await Promise.race([discovery, timeout])
    } finally {
      if (timer) clearTimeout(timer)
    }
  }

  async callTool(
    target: McpTransportTarget,
    toolName: string,
    args: Record<string, unknown>,
  ): Promise<McpCallResult> {
    return this.#withClient(target, async (client) => {
      const result = await client.callTool(toolName, args, { timeoutMs: CALL_TIMEOUT_MS })
      const content = toLlmContent(result)
      const limited = await limitMcpContent(content)
      return {
        content: limited.content,
        isError: result.isError === true,
      }
    })
  }

  #revalidateInBackground(
    cacheKey: string,
    target: McpTransportTarget,
    entry: DiscoveryCacheEntry,
  ): void {
    if (entry.inFlight) return
    const refresh = this.discoverTools(target)
      .then((tools) => {
        if (this.#discoveries.get(cacheKey) === entry) {
          const settledAt = Date.now()
          entry.value = tools
          entry.freshUntil = settledAt + DISCOVERY_FRESH_MS
          entry.staleUntil = settledAt + DISCOVERY_STALE_MS
        }
        return tools
      })
      .catch(() => entry.value ?? [])
      .finally(() => {
        if (entry.inFlight === refresh) entry.inFlight = undefined
      })
    entry.inFlight = refresh
  }

  protected async discoverTools(target: McpTransportTarget): Promise<ConnectorToolDefinition[]> {
    return this.#withClient(target, async (client) => {
      const tools = await client.listTools({ timeoutMs: DISCOVERY_TIMEOUT_MS })
      const names = new Set<string>()
      return tools.map((tool) => {
        const id = createMcpToolName(target.connectorId, tool.name, (n) => names.has(n))
        names.add(id)
        return {
          connectorId: target.connectorId,
          connectorName: target.connectorName,
          id,
          name: tool.name,
          ...(tool.title ? { title: tool.title } : {}),
          description: tool.description || tool.title || tool.name,
          inputSchema: normalizeMcpInputSchema(tool.inputSchema) as Record<string, unknown>,
        }
      })
    })
  }

  async #withClient<T>(
    target: McpTransportTarget,
    operation: (client: McpClient) => Promise<T>,
  ): Promise<T> {
    const client = new McpClient({
      name: 'agora-connector',
      version: '0.1.0',
      requestTimeoutMs: DISCOVERY_TIMEOUT_MS,
    })
    try {
      await client.connect(
        new StreamableHttpTransport({
          url: target.serverUrl,
          ...(target.headers && Object.keys(target.headers).length > 0
            ? { headers: target.headers }
            : {}),
          ...(target.authProvider ? { authProvider: target.authProvider } : {}),
          openGetStream: false,
        }),
      )
      return await operation(client)
    } catch (err) {
      if (err instanceof McpGatewayError) throw err
      const detail = err instanceof Error ? err.message : String(err)
      throw new McpGatewayError(`连接器 ${target.connectorName} 调用失败：${detail}`, err)
    } finally {
      await client.close().catch(() => undefined)
    }
  }
}

export const sharedMcpClient = new AgoraMcpClient()
