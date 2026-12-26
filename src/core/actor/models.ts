import type { ModelRef } from '@earendil-works/pi-durable'
import type { FallbackCatalogModelDTO, SupportedModelProvider } from '../db/types'
import { createModels, type MutableModels } from '@earendil-works/pi-ai/models'
import { anthropicProvider } from '@earendil-works/pi-ai/providers/anthropic'
import { fauxAssistantMessage, fauxProvider } from '@earendil-works/pi-ai/providers/faux'
import { googleProvider } from '@earendil-works/pi-ai/providers/google'
import { openaiProvider } from '@earendil-works/pi-ai/providers/openai'
import { opencodeGoProvider } from '@earendil-works/pi-ai/providers/opencode-go'

export const SUPPORTED_MODEL_PROVIDERS: ReadonlyArray<{
  id: SupportedModelProvider
  label: string
}> = [{ id: 'opencode-go', label: 'OpenCode Go' }]

export interface AgoraModelEnv {
  LLM_PROVIDER?: string
  LLM_MODEL?: string
  OPENCODE_API_KEY?: string
  OPENAI_API_KEY?: string
  ANTHROPIC_API_KEY?: string
  GEMINI_API_KEY?: string
}

export interface DynamicModelSpec {
  id: string
  name: string
  api: 'anthropic-messages' | 'google-generative-ai' | 'openai-completions' | 'openai-responses'
  baseUrl: string
  reasoning: boolean
  input: Array<'text' | 'image'>
  contextWindow: number
  maxTokens: number
  cost: {
    input: number
    output: number
    cacheRead: number
    cacheWrite: number
  }
}

export interface AgoraModelOverrides {
  userApiKeys?: Partial<Record<SupportedModelProvider, string>>
  preferredProvider?: string | null
  preferredModelId?: string | null
  dynamicModelSpec?: DynamicModelSpec | null
}

export interface AgoraModelsBundle {
  models: MutableModels
  defaultModel: ModelRef
  hasConfiguredProvider: boolean
  isOfflineDemo: boolean
}

export function getBuiltinFallbackCatalog(): FallbackCatalogModelDTO[] {
  const entries: Array<{
    provider: SupportedModelProvider
    factory: () => { getModels: () => readonly unknown[] }
  }> = [{ provider: 'opencode-go', factory: opencodeGoProvider }]

  const result: FallbackCatalogModelDTO[] = []
  for (const entry of entries) {
    const rawModels = entry.factory().getModels() as Array<{
      id: string
      name?: string
      contextWindow?: number
      reasoning?: boolean
      cost?: { input?: number; output?: number }
    }>
    for (const m of rawModels) {
      result.push({
        provider: entry.provider,
        id: m.id,
        name: m.name || m.id,
        contextWindow: m.contextWindow,
        reasoning: m.reasoning,
        costInput: m.cost?.input,
        costOutput: m.cost?.output,
      })
    }
  }
  return result
}

const DEFAULT_MODEL_BY_PROVIDER: Record<SupportedModelProvider, string> = {
  'opencode-go': 'muse-ember-1.1',
  anthropic: 'claude-sonnet-4-5',
  openai: 'gpt-4.1-mini',
  google: 'gemini-2.5-flash',
}

const MODELS_DEV_TTL_MS = 6 * 60 * 60 * 1000
let modelsDevRawCache: { data: Record<string, unknown>; expiresAt: number } | null = null

function mapModelsDevNpmToPiApi(
  npm?: string,
): 'anthropic-messages' | 'google-generative-ai' | 'openai-completions' | 'openai-responses' {
  if (npm === '@ai-sdk/anthropic') return 'anthropic-messages'
  if (npm === '@ai-sdk/google') return 'google-generative-ai'
  if (npm === '@ai-sdk/openai') return 'openai-responses'
  return 'openai-completions'
}

function normalizeBaseUrl(api: DynamicModelSpec['api'], rawUrl: string): string {
  const trimmed = rawUrl.replace(/\/+$/, '')
  if (api === 'anthropic-messages' && trimmed.endsWith('/v1')) {
    return trimmed.slice(0, -3)
  }
  return trimmed
}

/**
 * Fetches exact model metadata (wire protocol, baseUrl, limits, cost) from models.dev
 * when a user selects a newly released model not yet present in pi-ai's static bundle.
 */
export async function resolveDynamicModelSpec(
  providerId: string,
  modelId: string,
): Promise<DynamicModelSpec | null> {
  const now = Date.now()
  let catalog: Record<string, unknown> | null =
    modelsDevRawCache && modelsDevRawCache.expiresAt > now ? modelsDevRawCache.data : null

  if (!catalog) {
    try {
      const res = await fetch('https://models.dev/api.json')
      if (!res.ok) return null
      const parsed = (await res.json()) as Record<string, unknown>
      if (parsed && typeof parsed === 'object') {
        catalog = parsed
        modelsDevRawCache = { data: parsed, expiresAt: now + MODELS_DEV_TTL_MS }
      }
    } catch {
      return null
    }
  }

  const providerObj = catalog?.[providerId] as
    | { api?: string; npm?: string; models?: Record<string, Record<string, unknown>> }
    | undefined
  const rawModel = providerObj?.models?.[modelId]
  if (!providerObj || !rawModel) return null

  const modelProvider = rawModel.provider as { api?: string; npm?: string } | undefined
  const api = mapModelsDevNpmToPiApi(modelProvider?.npm ?? providerObj.npm)
  const rawUrl = modelProvider?.api ?? providerObj.api
  if (!rawUrl) return null

  const limit = rawModel.limit as { context?: number; output?: number } | undefined
  const cost = rawModel.cost as
    | { input?: number; output?: number; cache_read?: number; cache_write?: number }
    | undefined
  const modalities = rawModel.modalities as { input?: string[] } | undefined
  const inputModalities: Array<'text' | 'image'> = modalities?.input?.includes('image')
    ? ['text', 'image']
    : ['text']

  return {
    id: modelId,
    name: typeof rawModel.name === 'string' && rawModel.name.trim() ? rawModel.name : modelId,
    api,
    baseUrl: normalizeBaseUrl(api, rawUrl),
    reasoning: Boolean(rawModel.reasoning),
    input: inputModalities,
    contextWindow: typeof limit?.context === 'number' && limit.context > 0 ? limit.context : 128000,
    maxTokens: typeof limit?.output === 'number' && limit.output > 0 ? limit.output : 32768,
    cost: {
      input: typeof cost?.input === 'number' ? cost.input : 0,
      output: typeof cost?.output === 'number' ? cost.output : 0,
      cacheRead: typeof cost?.cache_read === 'number' ? cost.cache_read : 0,
      cacheWrite: typeof cost?.cache_write === 'number' ? cost.cache_write : 0,
    },
  }
}

function attachDynamicModelToOpenCodeGo(spec?: DynamicModelSpec | null) {
  const base = opencodeGoProvider()
  if (!spec) return base
  const existing = base.getModels()
  if (existing.some((m) => m.id === spec.id)) return base

  const registeredModel = {
    type: 'chat' as const,
    provider: 'opencode-go',
    id: spec.id,
    name: spec.name,
    api: spec.api,
    baseUrl: spec.baseUrl,
    reasoning: spec.reasoning,
    input: spec.input,
    contextWindow: spec.contextWindow,
    maxTokens: spec.maxTokens,
    cost: spec.cost,
  }
  const merged = [...existing, registeredModel]
  return {
    ...base,
    getModels: () => merged,
  }
}

/**
 * Builds a `@earendil-works/pi-ai` Models registry from user-provided keys (highest priority)
 * and Worker environment variables. Never synthesizes fake chat replies when unconfigured;
 * callers check `hasConfiguredProvider` and surface a structured error instead.
 */
export function createAgoraModels(
  env: AgoraModelEnv,
  overrides?: AgoraModelOverrides,
): AgoraModelsBundle {
  const opencodeKey = overrides?.userApiKeys?.['opencode-go'] || env.OPENCODE_API_KEY
  const anthropicKey = overrides?.userApiKeys?.anthropic || env.ANTHROPIC_API_KEY
  const openaiKey = overrides?.userApiKeys?.openai || env.OPENAI_API_KEY
  const googleKey = overrides?.userApiKeys?.google || env.GEMINI_API_KEY

  const envMap: Record<string, string | undefined> = {
    OPENCODE_API_KEY: opencodeKey,
    ANTHROPIC_API_KEY: anthropicKey,
    OPENAI_API_KEY: openaiKey,
    GEMINI_API_KEY: googleKey,
  }

  const models = createModels({
    authContext: {
      env: async (name: string) => envMap[name],
      fileExists: async () => false,
    },
  })

  const requestedProvider = (overrides?.preferredProvider || env.LLM_PROVIDER)?.trim()
  const requestedModel = (overrides?.preferredModelId || env.LLM_MODEL)?.trim()

  if (opencodeKey) {
    models.setProvider(attachDynamicModelToOpenCodeGo(overrides?.dynamicModelSpec))
  }
  if (anthropicKey) models.setProvider(anthropicProvider())
  if (openaiKey) models.setProvider(openaiProvider())
  if (googleKey) models.setProvider(googleProvider())

  if (requestedProvider && requestedModel && models.getProvider(requestedProvider)) {
    return {
      models,
      defaultModel: { provider: requestedProvider, modelId: requestedModel },
      hasConfiguredProvider: true,
      isOfflineDemo: false,
    }
  }

  const fallbackOrder: Array<{ provider: SupportedModelProvider; key?: string }> = [
    { provider: 'opencode-go', key: opencodeKey },
    { provider: 'anthropic', key: anthropicKey },
    { provider: 'openai', key: openaiKey },
    { provider: 'google', key: googleKey },
  ]

  for (const item of fallbackOrder) {
    if (item.key) {
      return {
        models,
        defaultModel: {
          provider: item.provider,
          modelId:
            requestedProvider === item.provider && requestedModel
              ? requestedModel
              : DEFAULT_MODEL_BY_PROVIDER[item.provider],
        },
        hasConfiguredProvider: true,
        isOfflineDemo: false,
      }
    }
  }

  // Unconfigured placeholder only so Harness construction never throws on history load.
  const faux = fauxProvider({
    provider: 'agora-unconfigured',
    models: [{ id: 'none', name: 'Unconfigured' }],
    tokensPerSecond: 1000,
  })
  faux.setResponses([() => fauxAssistantMessage('')])
  models.setProvider(faux.provider)

  return {
    models,
    defaultModel: { provider: 'agora-unconfigured', modelId: 'none' },
    hasConfiguredProvider: false,
    isOfflineDemo: true,
  }
}
