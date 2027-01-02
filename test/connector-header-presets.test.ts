import { describe, expect, it } from 'vite-plus/test'
import {
  HEADER_PRESETS,
  findHeaderPreset,
  isSecretHeader,
  matchHeaderPresets,
  matchHeaderValuePresets,
  stripSecretHeadersForDuplicate,
} from '../src/web/utils/connectorHeaderPresets'

describe('connectorHeaderPresets', () => {
  it('exposes generic HTTP/MCP header presets with safe secret flags', () => {
    const names = HEADER_PRESETS.map((p) => p.name)
    expect(names).toEqual([
      'Authorization',
      'X-API-Key',
      'X-Workspace-Id',
      'X-Tenant-Id',
      'Accept',
      'User-Agent',
    ])
    expect(findHeaderPreset('authorization')?.secret).toBe(true)
    expect(findHeaderPreset('  x-api-key  ')?.secret).toBe(true)
    expect(findHeaderPreset('X-Workspace-Id')?.secret).toBe(false)
    expect(findHeaderPreset('X-Tenant-Id')?.secret).toBe(false)
    expect(findHeaderPreset('Accept')?.secret).toBe(false)
    expect(findHeaderPreset('User-Agent')?.secret).toBe(false)
    expect(findHeaderPreset('X-Does-Not-Exist')).toBeUndefined()
  })

  it('defaults unknown and empty headers to secret for safety', () => {
    expect(isSecretHeader('')).toBe(true)
    expect(isSecretHeader('   ')).toBe(true)
    expect(isSecretHeader('Authorization')).toBe(true)
    expect(isSecretHeader('X-API-Key')).toBe(true)
    expect(isSecretHeader('Cookie')).toBe(true)
    expect(isSecretHeader('X-Custom-Token')).toBe(true)
    expect(isSecretHeader('X-Unknown-Header')).toBe(true)

    expect(isSecretHeader('X-Workspace-Id')).toBe(false)
    expect(isSecretHeader('x-tenant-id')).toBe(false)
    expect(isSecretHeader('Accept')).toBe(false)
    expect(isSecretHeader('User-Agent')).toBe(false)
    // Existing core config non-secret routing headers
    expect(isSecretHeader('X-Workspace')).toBe(false)
    expect(isSecretHeader('X-Tenant')).toBe(false)
    expect(isSecretHeader('Accept-Language')).toBe(false)
  })

  it('filters header name presets and hides menu on exact match', () => {
    expect(matchHeaderPresets('')).toHaveLength(HEADER_PRESETS.length)
    expect(matchHeaderPresets('x-').map((p) => p.name)).toEqual([
      'X-API-Key',
      'X-Workspace-Id',
      'X-Tenant-Id',
    ])
    expect(matchHeaderPresets('auth').map((p) => p.name)).toEqual(['Authorization'])
    expect(matchHeaderPresets('Authorization')).toEqual([])
    expect(matchHeaderPresets('authorization')).toEqual([])
    expect(matchHeaderPresets('zzz')).toEqual([])
  })

  it('filters header value presets for Authorization and Accept', () => {
    expect(matchHeaderValuePresets('Authorization', '').map((v) => v.value)).toEqual(['Bearer '])
    expect(matchHeaderValuePresets('authorization', 'bea').map((v) => v.value)).toEqual(['Bearer '])
    expect(matchHeaderValuePresets('Authorization', 'Bearer')).toEqual([])
    expect(matchHeaderValuePresets('Accept', '').map((v) => v.value)).toEqual([
      'application/json, text/event-stream',
      'application/json',
    ])
    expect(matchHeaderValuePresets('Accept', 'stream').map((v) => v.value)).toEqual([
      'application/json, text/event-stream',
    ])
    expect(matchHeaderValuePresets('X-Unknown', '')).toEqual([])
  })

  it('strips secret and unknown header values when duplicating a connector', () => {
    expect(stripSecretHeadersForDuplicate(undefined)).toEqual([])
    expect(stripSecretHeadersForDuplicate([])).toEqual([])

    const result = stripSecretHeadersForDuplicate([
      { name: 'Authorization', value: 'Bearer sk-live-secret' },
      { name: 'X-API-Key', value: 'ak_secret_123' },
      { name: 'X-Custom-Header', value: 'must-be-cleared' },
      { name: 'X-Workspace-Id', value: 'ws_prod_01' },
      { name: 'X-Tenant-Id', value: 'tenant_acme' },
      { name: 'Accept', value: 'application/json, text/event-stream' },
      { name: 'User-Agent', value: 'Agora/1.0' },
      { name: 'X-Workspace', value: 'ai-lab' },
    ])

    expect(result).toEqual([
      { name: 'Authorization', value: '' },
      { name: 'X-API-Key', value: '' },
      { name: 'X-Custom-Header', value: '' },
      { name: 'X-Workspace-Id', value: 'ws_prod_01' },
      { name: 'X-Tenant-Id', value: 'tenant_acme' },
      { name: 'Accept', value: 'application/json, text/event-stream' },
      { name: 'User-Agent', value: 'Agora/1.0' },
      { name: 'X-Workspace', value: 'ai-lab' },
    ])
  })
})
