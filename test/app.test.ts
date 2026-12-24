import { describe, expect, it } from 'vite-plus/test'
import { createAgoraApp } from '../src/core/app'
import {
  constantTimeEqual,
  extractBearerToken,
  extractCookieValue,
  verifyAccessToken,
} from '../src/core/auth'

describe('auth helpers', () => {
  it('compares tokens in constant time', () => {
    expect(constantTimeEqual('secret-123', 'secret-123')).toBe(true)
    expect(constantTimeEqual('secret-123', 'secret-124')).toBe(false)
    expect(constantTimeEqual('short', 'longer')).toBe(false)
  })

  it('extracts bearer token and session cookie', () => {
    expect(extractBearerToken('Bearer my-token')).toBe('my-token')
    expect(extractBearerToken('Basic abc')).toBeUndefined()
    expect(extractCookieValue('foo=1; agora_session=tok%2B1; bar=2', 'agora_session')).toBe('tok+1')
  })

  it('verifies access token from either header or cookie', () => {
    expect(verifyAccessToken('tok', 'Bearer tok', undefined)).toBe(true)
    expect(verifyAccessToken('tok', undefined, 'agora_session=tok')).toBe(true)
    expect(verifyAccessToken('tok', 'Bearer wrong', undefined)).toBe(false)
    expect(verifyAccessToken(undefined, 'Bearer tok', undefined)).toBe(false)
  })
})

describe('createAgoraApp HTTP contract', () => {
  const app = createAgoraApp({
    version: '0.1.0-test',
    getAccessToken: () => 'test-secret',
    botActors: {
      ping: async (botId) => ({ ok: true, botId, storageReady: true }),
    },
  })

  it('exposes public /api/health without authentication', async () => {
    const res = await app.request('/api/health')
    expect(res.status).toBe(200)
    const body = (await res.json()) as { ok: boolean; service: string; version: string }
    expect(body.ok).toBe(true)
    expect(body.service).toBe('agora')
    expect(body.version).toBe('0.1.0-test')
  })

  it('rejects unauthenticated requests to protected /api/* routes', async () => {
    const res = await app.request('/api/me')
    expect(res.status).toBe(401)
    const body = (await res.json()) as { error: { code: string } }
    expect(body.error.code).toBe('UNAUTHORIZED')
  })

  it('allows authenticated Bearer requests to /api/me and /api/bots/:id/ping', async () => {
    const meRes = await app.request('/api/me', {
      headers: { Authorization: 'Bearer test-secret' },
    })
    expect(meRes.status).toBe(200)

    const pingRes = await app.request('/api/bots/ai-infra/ping', {
      headers: { Cookie: 'agora_session=test-secret' },
    })
    expect(pingRes.status).toBe(200)
    expect(await pingRes.json()).toEqual({
      ok: true,
      botId: 'ai-infra',
      storageReady: true,
    })
  })
})
