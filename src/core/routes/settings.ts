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

    const user = c.get('user')
    const masterSecret = resolveMasterSecret(deps)
    const encrypted = await encryptSecret(parsed.data.apiKey, masterSecret)
    const keyHint = maskApiKey(parsed.data.apiKey)

    await repo.upsertUserCredential(user.id, providerParsed.data, encrypted, keyHint)
    return c.json({ ok: true, provider: providerParsed.data, keyHint })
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

    if (repo) {
      const creds = await repo.listUserCredentials(user.id)
      const saved = creds.find((item) => item.provider === 'opencode-go')
      if (saved) {
        const masterSecret = resolveMasterSecret(deps)
        try {
          apiKey = await decryptSecret(saved.encryptedApiKey, masterSecret)
        } catch {
          apiKey = undefined
        }
      }
    }

    if (!apiKey) {
      apiKey = deps.getEnvProviderApiKey?.('opencode-go')
    }

    if (!apiKey) {
      return c.json({ available: false, usage: null })
    }

    try {
      const res = await fetch('https://opencode.ai/inference/go/v1/usage', {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(8000),
      })
      if (!res.ok) {
        return c.json({ available: false, usage: null })
      }
      const data = (await res.json()) as {
        usage?: {
          rolling?: { status?: string; percent?: number; resetsAt?: string }
          weekly?: { status?: string; percent?: number; resetsAt?: string }
          monthly?: { status?: string; percent?: number; resetsAt?: string }
        }
      }
      if (!data.usage) {
        return c.json({ available: false, usage: null })
      }
      return c.json({ available: true, usage: data.usage })
    } catch {
      return c.json({ available: false, usage: null })
    }
  })

  return app
}
