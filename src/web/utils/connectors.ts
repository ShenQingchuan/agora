import type {
  ConnectorView,
  CustomConnectorAuthType,
  ImportableConnector,
} from '../../core/connectors/types'

export interface HeaderPreset {
  name: string
  secret: boolean
  label: string
  valueSuggestions?: readonly string[]
}

export const CONNECTOR_HEADER_PRESETS: readonly HeaderPreset[] = [
  { name: 'Authorization', secret: true, label: 'Bearer Token', valueSuggestions: ['Bearer '] },
  { name: 'X-API-Key', secret: true, label: 'API Key' },
  { name: 'X-Workspace', secret: false, label: 'Workspace' },
  { name: 'X-Tenant', secret: false, label: 'Tenant' },
  {
    name: 'Accept-Language',
    secret: false,
    label: 'Language',
    valueSuggestions: ['zh-CN', 'en-US'],
  },
]

const NON_SECRET_LOWER = new Set([
  'x-workspace',
  'x-tenant',
  'x-environment',
  'x-env',
  'x-region',
  'accept-language',
])

export function isSecretHeader(name: string): boolean {
  return !NON_SECRET_LOWER.has(name.trim().toLowerCase())
}

export function isCustomAuthType(authType: string): authType is CustomConnectorAuthType {
  return authType === 'none' || authType === 'headers' || authType === 'mcp-oauth'
}

export function isUnboundBotConnector(
  connector: ConnectorView,
  usableBotIds: ReadonlySet<string> | undefined,
): boolean {
  if (!connector.isCustom || connector.scope === 'global') return false
  const bound = connector.bots ?? []
  if (bound.length === 0) return true
  if (!usableBotIds) return false
  return !bound.some((b) => usableBotIds.has(b.id))
}

export function belongsToGlobalCatalog(
  connector: ConnectorView,
  usableBotIds: ReadonlySet<string> | undefined,
): boolean {
  if (!connector.isCustom || connector.scope === 'global') return true
  return isUnboundBotConnector(connector, usableBotIds)
}

export interface PreviewServerEntry {
  name: string
  url: string
  authType: CustomConnectorAuthType
  headerNames: string[]
  enabled: boolean
  error?: string
}

export interface ParsedImportPreview {
  entries: PreviewServerEntry[]
  error?: string
}

const SUPPORTED_TYPES = new Set(['http', 'streamable_http', 'streamable-http', 'streamablehttp'])

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

function deriveNameFromUrl(url: unknown): string {
  if (typeof url === 'string') {
    try {
      const parsed = new URL(url)
      return parsed.pathname.split('/').filter(Boolean).pop() || parsed.hostname
    } catch {
      return 'custom-mcp'
    }
  }
  return 'custom-mcp'
}

export function previewMcpServersJson(rawJson: string): ParsedImportPreview {
  const trimmed = rawJson.trim()
  if (!trimmed) return { entries: [] }

  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return { entries: [], error: 'invalid_json' }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { entries: [], error: 'not_object' }
  }

  const root = parsed as Record<string, unknown>
  let serverMap: Record<string, unknown>

  if ('mcpServers' in root) {
    if (!root.mcpServers || typeof root.mcpServers !== 'object' || Array.isArray(root.mcpServers)) {
      return { entries: [], error: 'invalid_mcp_servers' }
    }
    serverMap = root.mcpServers as Record<string, unknown>
  } else if (typeof root.url === 'string' || typeof root.command === 'string') {
    const name =
      typeof root.name === 'string' && root.name.trim()
        ? root.name.trim()
        : deriveNameFromUrl(root.url)
    serverMap = { [name]: root }
  } else {
    serverMap = root
  }

  const rawEntries = Object.entries(serverMap)
  if (rawEntries.length === 0) return { entries: [], error: 'empty' }

  const entries: PreviewServerEntry[] = rawEntries.map(([name, rawEntry]) => {
    if (!rawEntry || typeof rawEntry !== 'object' || Array.isArray(rawEntry)) {
      return {
        name,
        url: '',
        authType: 'none',
        headerNames: [],
        enabled: true,
        error: 'invalid_entry',
      }
    }
    const entry = rawEntry as Record<string, unknown>
    const rawType = typeof entry.type === 'string' ? entry.type.trim().toLowerCase() : ''
    if (rawType === 'stdio' || typeof entry.command === 'string') {
      return {
        name,
        url: '',
        authType: 'none',
        headerNames: [],
        enabled: true,
        error: 'unsupported_stdio',
      }
    }
    if (rawType === 'sse') {
      return {
        name,
        url: '',
        authType: 'none',
        headerNames: [],
        enabled: true,
        error: 'unsupported_sse',
      }
    }
    if (rawType && !SUPPORTED_TYPES.has(rawType)) {
      return {
        name,
        url: '',
        authType: 'none',
        headerNames: [],
        enabled: true,
        error: 'unsupported_type',
      }
    }

    const url = typeof entry.url === 'string' ? entry.url.trim() : ''
    if (!url || !isValidHttpUrl(url)) {
      return { name, url, authType: 'none', headerNames: [], enabled: true, error: 'invalid_url' }
    }

    const headersObj =
      entry.headers && typeof entry.headers === 'object' && !Array.isArray(entry.headers)
        ? (entry.headers as Record<string, unknown>)
        : {}
    const headerNames = Object.keys(headersObj)
      .map((k) => k.trim())
      .filter(Boolean)
    const authType: CustomConnectorAuthType =
      entry.oauth && typeof entry.oauth === 'object'
        ? 'mcp-oauth'
        : headerNames.length > 0
          ? 'headers'
          : 'none'

    return {
      name,
      url,
      authType,
      headerNames,
      enabled: entry.enabled !== false,
    }
  })

  return { entries }
}

export type SecretDrafts = Record<string, Record<string, string>>

export function secretHeaderNames(connector: ImportableConnector): string[] {
  return connector.headers.filter((h) => h.secret).map((h) => h.name)
}

export function canReusePrevious(
  connectors: readonly ImportableConnector[],
  index: number,
): boolean {
  if (index <= 0) return false
  const prev = secretHeaderNames(connectors[index - 1]!)
  const curr = secretHeaderNames(connectors[index]!)
  if (curr.length === 0 || prev.length !== curr.length) return false
  const prevSet = new Set(prev.map((n) => n.toLowerCase()))
  return curr.every((n) => prevSet.has(n.toLowerCase()))
}

export function hasMissingSecrets(
  connectors: readonly ImportableConnector[],
  drafts: SecretDrafts,
  sameAsPrevious: ReadonlySet<string>,
): boolean {
  const resolved: Array<Record<string, string>> = []
  for (let i = 0; i < connectors.length; i += 1) {
    const conn = connectors[i]!
    const names = secretHeaderNames(conn)
    const reuse = sameAsPrevious.has(conn.id) && canReusePrevious(connectors, i)
    const values: Record<string, string> = {}
    for (const name of names) {
      const val = reuse ? resolved[i - 1]?.[name.toLowerCase()] : drafts[conn.id]?.[name]
      if (!val || !val.trim()) return true
      values[name.toLowerCase()] = val.trim()
    }
    resolved.push(values)
  }
  return false
}

export function buildImportJson(
  connectors: readonly ImportableConnector[],
  drafts: SecretDrafts,
  sameAsPrevious: ReadonlySet<string>,
  withSecrets: boolean,
): string {
  const servers: Record<string, Record<string, unknown>> = {}
  const resolved: Array<Record<string, string>> = []

  for (let i = 0; i < connectors.length; i += 1) {
    const conn = connectors[i]!
    const reuse = sameAsPrevious.has(conn.id) && canReusePrevious(connectors, i)
    const headers: Record<string, string> = {}
    const secretMap: Record<string, string> = {}

    for (const h of conn.headers) {
      if (!h.secret && h.value) {
        headers[h.name] = h.value
      } else if (h.secret && withSecrets) {
        const val = reuse ? resolved[i - 1]?.[h.name.toLowerCase()] : drafts[conn.id]?.[h.name]
        if (val?.trim()) {
          headers[h.name] = val.trim()
          secretMap[h.name.toLowerCase()] = val.trim()
        }
      }
    }
    resolved.push(secretMap)

    const entry: Record<string, unknown> = {
      url: conn.serverUrl,
      ...(conn.description ? { description: conn.description } : {}),
      ...(Object.keys(headers).length > 0 ? { headers } : {}),
      ...(conn.authType === 'mcp-oauth'
        ? { oauth: conn.oauthScope ? { scope: conn.oauthScope } : {} }
        : {}),
      enabled: withSecrets || secretHeaderNames(conn).length === 0,
    }
    servers[conn.name] = entry
  }

  return JSON.stringify({ mcpServers: servers }, null, 2)
}
