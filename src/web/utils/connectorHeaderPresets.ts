import type { CustomHeaderEntry } from '../../core/connectors/types'

/**
 * Suggested value entry for a known HTTP/MCP header preset.
 * `labelKey` resolves under `connectors.headerPresets.*` in i18n locales.
 */
export interface HeaderValuePreset {
  value: string
  labelKey: string
}

/**
 * Generic open-source HTTP/MCP header preset.
 * Only headers explicitly marked `secret: false` are treated as non-secret;
 * every other header (including unknown names) defaults to `secret = true`.
 */
export interface HeaderPreset {
  name: string
  labelKey: string
  secret: boolean
  values?: readonly HeaderValuePreset[]
}

export const HEADER_PRESETS: readonly HeaderPreset[] = [
  {
    name: 'Authorization',
    labelKey: 'authorization',
    secret: true,
    values: [{ value: 'Bearer ', labelKey: 'bearerPrefix' }],
  },
  {
    name: 'X-API-Key',
    labelKey: 'apiKey',
    secret: true,
  },
  {
    name: 'X-Workspace-Id',
    labelKey: 'workspaceId',
    secret: false,
  },
  {
    name: 'X-Tenant-Id',
    labelKey: 'tenantId',
    secret: false,
  },
  {
    name: 'Accept',
    labelKey: 'accept',
    secret: false,
    values: [
      { value: 'application/json, text/event-stream', labelKey: 'mcpAccept' },
      { value: 'application/json', labelKey: 'jsonAccept' },
    ],
  },
  {
    name: 'User-Agent',
    labelKey: 'userAgent',
    secret: false,
  },
]

/** Additional non-secret routing headers aligned with core connector config. */
const EXTRA_NON_SECRET_HEADER_NAMES: ReadonlySet<string> = new Set([
  'x-workspace',
  'x-tenant',
  'x-environment',
  'x-env',
  'x-region',
  'accept-language',
])

export function findHeaderPreset(name: string): HeaderPreset | undefined {
  const key = name.trim().toLowerCase()
  return key ? HEADER_PRESETS.find((preset) => preset.name.toLowerCase() === key) : undefined
}

/**
 * Filter header name presets by input substring.
 * Returns all presets when empty and hides suggestions once an exact match is entered.
 */
export function matchHeaderPresets(query: string): HeaderPreset[] {
  const key = query.trim().toLowerCase()
  if (!key) return [...HEADER_PRESETS]
  if (findHeaderPreset(key)) return []
  return HEADER_PRESETS.filter((preset) => preset.name.toLowerCase().includes(key))
}

/**
 * Filter header value presets for the given header name.
 * Hides suggestions once the input matches one of the preset values exactly.
 */
export function matchHeaderValuePresets(name: string, query: string): HeaderValuePreset[] {
  const values = findHeaderPreset(name)?.values ?? []
  const key = query.trim().toLowerCase()
  if (values.some((item) => item.value.trim().toLowerCase() === key)) return []
  return values.filter((item) => item.value.toLowerCase().includes(key))
}

/**
 * Returns true when the header value should be treated as sensitive/secret.
 * Defaults to `true` for empty or unknown header names for safety.
 */
export function isSecretHeader(name: string): boolean {
  const key = name.trim().toLowerCase()
  if (!key) return true
  const preset = findHeaderPreset(key)
  if (preset) return preset.secret
  return !EXTRA_NON_SECRET_HEADER_NAMES.has(key)
}

/**
 * Prepare header rows when duplicating a connector:
 * preserves header keys and non-secret values while clearing every secret/unknown value.
 */
export function stripSecretHeadersForDuplicate(
  headers: readonly CustomHeaderEntry[] | undefined,
): CustomHeaderEntry[] {
  if (!headers || headers.length === 0) return []
  return headers.map((entry) => ({
    name: entry.name,
    value: isSecretHeader(entry.name) ? '' : entry.value,
  }))
}
