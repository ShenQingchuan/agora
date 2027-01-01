import type { CustomConnectorAuthType, CustomHeaderEntry } from './types'

export class ConnectorValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ConnectorValidationError'
  }
}

export interface ParsedCustomConnectorImport {
  name: string
  description: string
  serverUrl: string
  authType: CustomConnectorAuthType
  headers: Record<string, string>
  clientName?: string
  oauthScope?: string
  enabled: boolean
}

const MAX_NAME_LENGTH = 80
const MAX_DESCRIPTION_LENGTH = 300
const MAX_URL_LENGTH = 1024
const MAX_HEADER_COUNT = 30
const MAX_HEADER_NAME_LENGTH = 128
const MAX_HEADER_VALUE_LENGTH = 4096
const HEADER_NAME_PATTERN = /^[!#$%&'*+\-.^`|~\w]+$/

/** Non-secret routing/workspace headers whose values may safely carry over when copying a shared connector. */
export const NON_SECRET_HEADER_NAMES: ReadonlySet<string> = new Set([
  'x-workspace',
  'x-tenant',
  'x-environment',
  'x-env',
  'x-region',
  'accept-language',
])

export function isSecretHeaderName(name: string): boolean {
  return !NON_SECRET_HEADER_NAMES.has(name.trim().toLowerCase())
}

const FORBIDDEN_HEADER_NAMES = new Set([
  'host',
  'content-length',
  'transfer-encoding',
  'connection',
  'upgrade',
  'keep-alive',
  'te',
  'trailer',
  'proxy-connection',
])

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata.goog',
])

const SUPPORTED_HTTP_TYPES = new Set([
  'http',
  'streamable_http',
  'streamable-http',
  'streamablehttp',
])

const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/

function isBlockedIpv4(ip: string): boolean {
  const m = IPV4_RE.exec(ip)
  if (!m) return false
  const parts = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])]
  if (parts.some((p) => p > 255)) return true
  const [a, b] = parts as [number, number, number, number]
  // 0.0.0.0/8, 10.0.0.0/8, 100.64.0.0/10, 127.0.0.0/8, 169.254.0.0/16, 172.16.0.0/12, 192.168.0.0/16, 224.0.0.0/4+
  return (
    a === 0 ||
    a === 10 ||
    (a === 100 && b >= 64 && b <= 127) ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a >= 224
  )
}

function isBlockedIpHost(host: string): boolean {
  if (IPV4_RE.test(host)) return isBlockedIpv4(host)
  if (!host.includes(':')) return false
  const lower = host.toLowerCase()
  if (lower === '::' || lower === '::1') return true
  if (lower.startsWith('::ffff:')) {
    const mapped = lower.slice(7)
    if (IPV4_RE.test(mapped)) return isBlockedIpv4(mapped)
  }
  const firstHextet = Number.parseInt(lower.split(':')[0] || '0', 16)
  if (!Number.isNaN(firstHextet)) {
    // fc00::/7 (ULA), fe80::/10 (link-local), ff00::/8 (multicast)
    if (
      (firstHextet & 0xfe00) === 0xfc00 ||
      (firstHextet & 0xffc0) === 0xfe80 ||
      (firstHextet & 0xff00) === 0xff00
    ) {
      return true
    }
  }
  return false
}

export function normalizeConnectorName(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new ConnectorValidationError('连接器名称不能为空')
  }
  const name = raw.trim()
  if (name.length > MAX_NAME_LENGTH) {
    throw new ConnectorValidationError(`连接器名称不能超过 ${MAX_NAME_LENGTH} 个字符`)
  }
  return name
}

export function normalizeConnectorDescription(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  const text = raw.trim()
  if (text.length > MAX_DESCRIPTION_LENGTH) {
    throw new ConnectorValidationError(`连接器描述不能超过 ${MAX_DESCRIPTION_LENGTH} 个字符`)
  }
  return text
}

export function validateCustomServerUrl(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new ConnectorValidationError('服务地址不能为空')
  }
  const trimmed = raw.trim()
  if (trimmed.length > MAX_URL_LENGTH) {
    throw new ConnectorValidationError(`服务地址不能超过 ${MAX_URL_LENGTH} 个字符`)
  }

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new ConnectorValidationError('服务地址不是合法的 URL')
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new ConnectorValidationError('服务地址仅支持 http 或 https 协议')
  }
  if (parsed.username || parsed.password) {
    throw new ConnectorValidationError('服务地址不能包含用户名或密码')
  }

  const host = parsed.hostname.toLowerCase()
  const bareHost = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host
  if (!bareHost) {
    throw new ConnectorValidationError('服务地址缺少主机名')
  }
  if (
    BLOCKED_HOSTNAMES.has(bareHost) ||
    bareHost.endsWith('.localhost') ||
    bareHost.endsWith('.local') ||
    bareHost.endsWith('.internal')
  ) {
    throw new ConnectorValidationError('不允许接入本机或保留域名地址')
  }
  if (isBlockedIpHost(bareHost)) {
    throw new ConnectorValidationError('不允许接入私有网络、回环或实例元数据地址')
  }
  return parsed.toString()
}

export function validateCustomHeaders(raw: unknown): Record<string, string> {
  if (raw === undefined || raw === null) return {}
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ConnectorValidationError('请求头配置必须是键值对对象')
  }
  const entries = Object.entries(raw as Record<string, unknown>)
  if (entries.length > MAX_HEADER_COUNT) {
    throw new ConnectorValidationError(`自定义请求头不能超过 ${MAX_HEADER_COUNT} 个`)
  }

  const result: Record<string, string> = {}
  const seenLower = new Set<string>()
  for (const [rawKey, rawValue] of entries) {
    const name = rawKey.trim()
    if (!name) throw new ConnectorValidationError('请求头名称不能为空')
    if (name.length > MAX_HEADER_NAME_LENGTH || !HEADER_NAME_PATTERN.test(name)) {
      throw new ConnectorValidationError(`请求头名称无效：${name}`)
    }
    const lower = name.toLowerCase()
    if (FORBIDDEN_HEADER_NAMES.has(lower)) {
      throw new ConnectorValidationError(`不允许覆盖受保护的请求头：${name}`)
    }
    if (seenLower.has(lower)) {
      throw new ConnectorValidationError(`存在重复的请求头：${name}`)
    }
    seenLower.add(lower)

    if (typeof rawValue !== 'string' || !rawValue.trim()) {
      throw new ConnectorValidationError(`请求头 ${name} 的值不能为空`)
    }
    if (/[\r\n\0]/.test(rawValue)) {
      throw new ConnectorValidationError(`请求头 ${name} 的值包含非法换行符`)
    }
    const value = rawValue.trim()
    if (value.length > MAX_HEADER_VALUE_LENGTH) {
      throw new ConnectorValidationError(`请求头 ${name} 的值过长`)
    }
    result[name] = value
  }
  return result
}

export function headerEntriesList(headers: Record<string, string>): CustomHeaderEntry[] {
  return Object.entries(headers).map(([name, value]) => ({ name, value }))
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

export function parseMcpServersImportJson(rawJson: string): ParsedCustomConnectorImport[] {
  const trimmed = rawJson.trim()
  if (!trimmed) throw new ConnectorValidationError('请粘贴 mcpServers JSON 配置')

  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    throw new ConnectorValidationError('JSON 格式错误，请检查括号与引号')
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ConnectorValidationError('JSON 顶层必须是对象')
  }

  const root = parsed as Record<string, unknown>
  let serverMap: Record<string, unknown>

  if ('mcpServers' in root) {
    if (!root.mcpServers || typeof root.mcpServers !== 'object' || Array.isArray(root.mcpServers)) {
      throw new ConnectorValidationError('mcpServers 字段必须是对象')
    }
    serverMap = root.mcpServers as Record<string, unknown>
  } else if (typeof root.url === 'string' || typeof root.command === 'string') {
    const derived =
      typeof root.name === 'string' && root.name.trim()
        ? root.name.trim()
        : deriveNameFromUrl(root.url)
    serverMap = { [derived]: root }
  } else {
    serverMap = root
  }

  const entries = Object.entries(serverMap)
  if (entries.length === 0) {
    throw new ConnectorValidationError('未找到任何 MCP 服务配置')
  }
  if (entries.length > 20) {
    throw new ConnectorValidationError('单次最多批量导入 20 个连接器')
  }

  return entries.map(([rawName, rawEntry]) => {
    const name = normalizeConnectorName(rawName)
    if (!rawEntry || typeof rawEntry !== 'object' || Array.isArray(rawEntry)) {
      throw new ConnectorValidationError(`${name}: 配置项必须是对象`)
    }
    const entry = rawEntry as Record<string, unknown>
    const rawType = typeof entry.type === 'string' ? entry.type.trim().toLowerCase() : ''
    if (rawType === 'stdio' || typeof entry.command === 'string') {
      throw new ConnectorValidationError(
        `${name}: 暂不支持本地 stdio 命令型 MCP，请使用远程 HTTP 地址`,
      )
    }
    if (rawType === 'sse') {
      throw new ConnectorValidationError(`${name}: 暂不支持旧版 SSE 传输，请使用 Streamable HTTP`)
    }
    if (rawType && !SUPPORTED_HTTP_TYPES.has(rawType)) {
      throw new ConnectorValidationError(`${name}: 不支持的连接类型 ${rawType}`)
    }

    const serverUrl = validateCustomServerUrl(entry.url)
    const description = normalizeConnectorDescription(entry.description)
    const headers = validateCustomHeaders(entry.headers)
    const oauthObj =
      entry.oauth && typeof entry.oauth === 'object' && !Array.isArray(entry.oauth)
        ? (entry.oauth as Record<string, unknown>)
        : undefined
    const authType: CustomConnectorAuthType = oauthObj
      ? 'mcp-oauth'
      : Object.keys(headers).length > 0
        ? 'headers'
        : 'none'
    const clientName =
      typeof oauthObj?.clientName === 'string' && oauthObj.clientName.trim()
        ? oauthObj.clientName.trim().slice(0, 80)
        : undefined
    const oauthScope =
      typeof oauthObj?.scope === 'string' && oauthObj.scope.trim()
        ? oauthObj.scope.trim().slice(0, 500)
        : undefined

    return {
      name,
      description,
      serverUrl,
      authType,
      headers,
      ...(clientName ? { clientName } : {}),
      ...(oauthScope ? { oauthScope } : {}),
      enabled: entry.enabled !== false,
    }
  })
}
