import type { AgoraAppDeps, AgoraHonoEnv } from './context'
import { Hono } from 'hono'
import { z } from 'zod'
import { getBuiltinFallbackCatalog, SUPPORTED_MODEL_PROVIDERS } from '../actor/models'
import { decryptSecret, encryptSecret, maskApiKey } from '../crypto/secret-box'
import { DB_UNAVAILABLE_ERROR, providerEnum, requireRepo } from './context'

const LOCAL_FALLBACK_SECRET = 'agora-local-dev-better-auth-secret-32chars'

const saveCredentialSchema = z.object({
  apiKey: z.string().trim().min(4).max(512),
})

const saveModelPreferencesSchema = z.object({
  defaultProvider: providerEnum.nullable().optional(),
  defaultModelId: z.string().trim().min(1).max(120).nullable().optional(),
  savedModels: z
    .array(
      z.object({
        provider: providerEnum,
        modelId: z.string().trim().min(1).max(120),
        name: z.string().trim().min(1).max(120),
      }),
    )
    .max(60)
    .optional(),
})

interface OpenCodeUsagePayload {
  rolling?: { status?: string; percent?: number; resetsAt?: string }
  weekly?: { status?: string; percent?: number; resetsAt?: string }
  monthly?: { status?: string; percent?: number; resetsAt?: string }
}

type VerifyCredentialResult =
  | { ok: true; usage?: OpenCodeUsagePayload }
  | { ok: false; status: number; code: 'INVALID_API_KEY' | 'VERIFICATION_FAILED'; message: string }

async function fetchOpenCodeUsage(apiKey: string): Promise<VerifyCredentialResult> {
  try {
    const res = await fetch('https://opencode.ai/inference/go/v1/usage', {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(8000),
    })

    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_API_KEY',
        message: 'API Key 无效或未授权，请检查后重试',
      }
    }

    if (!res.ok) {
      return {
        ok: false,
        status: 502,
        code: 'VERIFICATION_FAILED',
        message: `无法连接 OpenCode Go 验证接口（HTTP ${res.status}）`,
      }
    }

    const data = (await res.json().catch(() => null)) as { usage?: OpenCodeUsagePayload } | null
    if (!data?.usage) {
      return {
        ok: false,
        status: 502,
        code: 'VERIFICATION_FAILED',
        message: 'OpenCode Go 未返回有效的订阅用量数据，请确认该 Key 属于 OpenCode Go',
      }
    }

    return { ok: true, usage: data.usage }
  } catch (err) {
    const reason = err instanceof Error && err.name === 'TimeoutError' ? '请求超时' : '网络请求失败'
    return {
      ok: false,
      status: 502,
      code: 'VERIFICATION_FAILED',
      message: `连接 OpenCode Go 失败（${reason}），请稍后重试`,
    }
  }
}

async function verifyProviderCredential(
  provider: string,
  apiKey: string,
): Promise<VerifyCredentialResult> {
  if (provider === 'opencode-go') {
    return fetchOpenCodeUsage(apiKey)
  }
  return { ok: true }
}

function resolveMasterSecret(deps: AgoraAppDeps): string {
  return deps.getMasterSecret?.() || deps.getAccessToken() || LOCAL_FALLBACK_SECRET
}

export function createSettingsRoutes(deps: AgoraAppDeps): Hono<AgoraHonoEnv> {
  const app = new Hono<AgoraHonoEnv>()

  app.get('/settings/models', async (c) => {
    const repo = requireRepo(deps.sql)
    if (!repo) return c.json(DB_UNAVAILABLE_ERROR, 503)

    const user = c.get('user')
    const [creds, prefs] = await Promise.all([
      repo.listUserCredentials(user.id),
      repo.getUserModelPreferences(user.id),
    ])
    const credMap = new Map(creds.map((item) => [item.provider, item]))
    const envFlags = deps.getEnvProviderFlags?.() ?? {}

    return c.json({
      providers: SUPPORTED_MODEL_PROVIDERS.map((p) => {
        const saved = credMap.get(p.id)
        return {
          provider: p.id,
          label: p.label,
          userConfigured: Boolean(saved),
          keyHint: saved?.keyHint ?? null,
          envConfigured: Boolean(envFlags[p.id]),
        }
      }),
      defaultProvider: prefs.defaultProvider,
      defaultModelId: prefs.defaultModelId,
      savedModels: prefs.savedModels,
      fallbackCatalog: getBuiltinFallbackCatalog(),
    })
  })

  app.put('/settings/credentials/:provider', async (c) => {
    const repo = requireRepo(deps.sql)
    if (!repo) return c.json(DB_UNAVAILABLE_ERROR, 503)

    const providerParsed = providerEnum.safeParse(c.req.param('provider'))
    if (!providerParsed.success) {
      return c.json(
        { error: { code: 'INVALID_PROVIDER', message: 'Unsupported model provider.' } },
        400,
      )
    }

    const body: unknown = await c.req.json().catch(() => null)
    const parsed = saveCredentialSchema.safeParse(body)
    if (!parsed.success) {
      return c.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid API key.' } }, 400)
    }

    const verified = await verifyProviderCredential(providerParsed.data, parsed.data.apiKey)
    if (!verified.ok) {
      return c.json(
        { error: { code: verified.code, message: verified.message } },
        verified.status as 400 | 502,
      )
    }

    const user = c.get('user')
    const masterSecret = resolveMasterSecret(deps)
    const encrypted = await encryptSecret(parsed.data.apiKey, masterSecret)
    const keyHint = maskApiKey(parsed.data.apiKey)

    await repo.upsertUserCredential(user.id, providerParsed.data, encrypted, keyHint)
    return c.json({
      ok: true,
      provider: providerParsed.data,
      keyHint,
      verified: true,
      usage: verified.usage ?? null,
    })
  })

  app.post('/settings/credentials/:provider/test', async (c) => {
    const repo = requireRepo(deps.sql)
    const providerParsed = providerEnum.safeParse(c.req.param('provider'))
    if (!providerParsed.success) {
      return c.json(
        { error: { code: 'INVALID_PROVIDER', message: 'Unsupported model provider.' } },
        400,
      )
    }

    const body = (await c.req.json().catch(() => null)) as { apiKey?: unknown } | null
    let apiKey =
      typeof body?.apiKey === 'string' && body.apiKey.trim().length >= 4
        ? body.apiKey.trim()
        : undefined

    if (!apiKey && repo) {
      const user = c.get('user')
      const creds = await repo.listUserCredentials(user.id)
      const saved = creds.find((item) => item.provider === providerParsed.data)
      if (saved) {
        const masterSecret = resolveMasterSecret(deps)
        try {
          apiKey = await decryptSecret(saved.encryptedApiKey, masterSecret)
        } catch {
          return c.json(
            {
              error: {
                code: 'DECRYPT_FAILED',
                message: '已保存的 API Key 无法解密，请重新填写并保存',
              },
            },
            400,
          )
        }
      }
    }

    if (!apiKey) {
      apiKey = deps.getEnvProviderApiKey?.(providerParsed.data)
    }

    if (!apiKey) {
      return c.json(
        { error: { code: 'MISSING_KEY', message: '尚未填写 API Key，请先输入后再测试' } },
        400,
      )
    }

    const verified = await verifyProviderCredential(providerParsed.data, apiKey)
    if (!verified.ok) {
      return c.json(
        { error: { code: verified.code, message: verified.message } },
        verified.status as 400 | 502,
      )
    }

    return c.json({ ok: true, verified: true, usage: verified.usage ?? null })
  })

  app.delete('/settings/credentials/:provider', async (c) => {
    const repo = requireRepo(deps.sql)
    if (!repo) return c.json(DB_UNAVAILABLE_ERROR, 503)

    const providerParsed = providerEnum.safeParse(c.req.param('provider'))
    if (!providerParsed.success) {
      return c.json(
        { error: { code: 'INVALID_PROVIDER', message: 'Unsupported model provider.' } },
        400,
      )
    }

    const user = c.get('user')
    await repo.deleteUserCredential(user.id, providerParsed.data)
    return c.body(null, 204)
  })

  app.put('/settings/model-preferences', async (c) => {
    const repo = requireRepo(deps.sql)
    if (!repo) return c.json(DB_UNAVAILABLE_ERROR, 503)

    const body: unknown = await c.req.json().catch(() => null)
    const parsed = saveModelPreferencesSchema.safeParse(body)
    if (!parsed.success) {
      return c.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Invalid model preferences.',
            details: parsed.error.flatten(),
          },
        },
        400,
      )
    }

    const user = c.get('user')
    const updated = await repo.upsertUserModelPreferences(user.id, parsed.data)
    return c.json({
      defaultProvider: updated.defaultProvider,
      defaultModelId: updated.defaultModelId,
      savedModels: updated.savedModels,
    })
  })

  app.get('/settings/usage/opencode-go', async (c) => {
    const repo = requireRepo(deps.sql)
    const user = c.get('user')
    let apiKey: string | undefined
    let decryptFailed = false

    if (repo) {
      const creds = await repo.listUserCredentials(user.id)
      const saved = creds.find((item) => item.provider === 'opencode-go')
      if (saved) {
        const masterSecret = resolveMasterSecret(deps)
        try {
          apiKey = await decryptSecret(saved.encryptedApiKey, masterSecret)
        } catch {
          decryptFailed = true
        }
      }
    }

    if (decryptFailed) {
      return c.json({
        configured: true,
        available: false,
        usage: null,
        error: '已保存的 API Key 无法解密，请重新填写并保存',
      })
    }

    if (!apiKey) {
      apiKey = deps.getEnvProviderApiKey?.('opencode-go')
    }

    if (!apiKey) {
      return c.json({ configured: false, available: false, usage: null })
    }

    const result = await fetchOpenCodeUsage(apiKey)
    if (!result.ok) {
      return c.json({
        configured: true,
        available: false,
        usage: null,
        error: result.message,
      })
    }

    return c.json({
      configured: true,
      available: true,
      usage: result.usage ?? null,
    })
  })

  return app
}
