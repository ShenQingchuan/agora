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

export interface AgoraModelOverrides {
  userApiKeys?: Partial<Record<SupportedModelProvider, string>>
  preferredProvider?: string | null
  preferredModelId?: string | null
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
  'opencode-go': 'glm-5.3-flash',
  anthropic: 'claude-sonnet-4-5',
  openai: 'gpt-4.1-mini',
  google: 'gemini-2.5-flash',
}

function buildOpenCodeGoProviderWithDynamicModel(requestedModelId?: string) {
  const base = opencodeGoProvider()
  const targetId = requestedModelId?.trim()
  if (!targetId) return base
  const existing = base.getModels()
  if (existing.some((m) => m.id === targetId)) return base

  const lower = targetId.toLowerCase()
  const prefix = lower.split('-')[0] ?? ''
  const sibling =
    existing.find((m) => m.id.toLowerCase().startsWith(`${prefix}-`)) ??
    (lower.startsWith('claude') || lower.startsWith('qwen') || lower.startsWith('minimax')
      ? existing.find((m) => m.api === 'anthropic-messages')
      : lower.startsWith('gpt') || lower.startsWith('grok') || lower.startsWith('subq')
        ? existing.find((m) => m.api === 'openai-responses')
        : existing.find((m) => m.api === 'openai-completions')) ??
    existing[0]

  if (!sibling) return base

  const dynamicModel = {
    ...sibling,
    id: targetId,
    name: targetId,
  }
  const mergedModels = [...existing, dynamicModel]
  return {
    ...base,
    getModels: () => mergedModels,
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
    models.setProvider(
      buildOpenCodeGoProviderWithDynamicModel(
        !requestedProvider || requestedProvider === 'opencode-go' ? requestedModel : undefined,
      ),
    )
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
