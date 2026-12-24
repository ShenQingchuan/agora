import type { ModelRef } from '@earendil-works/pi-durable'
import { createModels, type MutableModels } from '@earendil-works/pi-ai/models'
import { anthropicProvider } from '@earendil-works/pi-ai/providers/anthropic'
import {
  fauxAssistantMessage,
  fauxProvider,
  type FauxResponseFactory,
} from '@earendil-works/pi-ai/providers/faux'
import { googleProvider } from '@earendil-works/pi-ai/providers/google'
import { openaiProvider } from '@earendil-works/pi-ai/providers/openai'
import { opencodeGoProvider } from '@earendil-works/pi-ai/providers/opencode-go'

export interface AgoraModelEnv {
  LLM_PROVIDER?: string
  LLM_MODEL?: string
  OPENCODE_API_KEY?: string
  OPENAI_API_KEY?: string
  ANTHROPIC_API_KEY?: string
  GEMINI_API_KEY?: string
}

export interface AgoraModelsBundle {
  models: MutableModels
  defaultModel: ModelRef
  isOfflineDemo: boolean
}

function buildOfflineReplyFactory(): FauxResponseFactory {
  return (context) => {
    const lastUser = [...context.messages].reverse().find((m) => m.role === 'user')
    let text = ''
    if (lastUser) {
      if (typeof lastUser.content === 'string') {
        text = lastUser.content
      } else if (Array.isArray(lastUser.content)) {
        text = lastUser.content
          .filter((b): b is { type: 'text'; text: string } => b.type === 'text')
          .map((b) => b.text)
          .join('')
      }
    }
    const reply = text.trim()
      ? `收到，我记下了：「${text.trim().slice(0, 80)}」。当前尚未配置 LLM API Key（推荐在 .dev.vars 中配置 OPENCODE_API_KEY 接入 opencode-go），配置后我将按你的设定自动搜集信息并对话。`
      : '你好！我已经就绪，直接告诉我你想关注什么方向、多久发一次帖就行。'
    return fauxAssistantMessage(reply)
  }
}

/**
 * Builds a `@earendil-works/pi-ai` Models registry from Worker/Node environment variables.
 * Prioritizes `opencode-go` (`OPENCODE_API_KEY`), with Anthropic/OpenAI/Google also supported,
 * and falls back cleanly to a local offline provider when no key is configured.
 */
export function createAgoraModels(env: AgoraModelEnv): AgoraModelsBundle {
  const envMap: Record<string, string | undefined> = {
    OPENCODE_API_KEY: env.OPENCODE_API_KEY,
    OPENAI_API_KEY: env.OPENAI_API_KEY,
    ANTHROPIC_API_KEY: env.ANTHROPIC_API_KEY,
    GEMINI_API_KEY: env.GEMINI_API_KEY,
  }

  const models = createModels({
    authContext: {
      env: async (name: string) => envMap[name],
      fileExists: async () => false,
    },
  })

  if (env.OPENCODE_API_KEY) {
    models.setProvider(opencodeGoProvider())
  }
  if (env.OPENAI_API_KEY) {
    models.setProvider(openaiProvider())
  }
  if (env.ANTHROPIC_API_KEY) {
    models.setProvider(anthropicProvider())
  }
  if (env.GEMINI_API_KEY) {
    models.setProvider(googleProvider())
  }

  const requestedProvider = env.LLM_PROVIDER?.trim()
  const requestedModel = env.LLM_MODEL?.trim()

  if (requestedProvider && requestedModel && models.getProvider(requestedProvider)) {
    return {
      models,
      defaultModel: { provider: requestedProvider, modelId: requestedModel },
      isOfflineDemo: false,
    }
  }

  if (env.OPENCODE_API_KEY) {
    return {
      models,
      defaultModel: { provider: 'opencode-go', modelId: requestedModel || 'glm-5.3-flash' },
      isOfflineDemo: false,
    }
  }

  if (env.ANTHROPIC_API_KEY) {
    return {
      models,
      defaultModel: { provider: 'anthropic', modelId: requestedModel || 'claude-sonnet-4-5' },
      isOfflineDemo: false,
    }
  }

  if (env.OPENAI_API_KEY) {
    return {
      models,
      defaultModel: { provider: 'openai', modelId: requestedModel || 'gpt-4.1-mini' },
      isOfflineDemo: false,
    }
  }

  if (env.GEMINI_API_KEY) {
    return {
      models,
      defaultModel: { provider: 'google', modelId: requestedModel || 'gemini-2.5-flash' },
      isOfflineDemo: false,
    }
  }

  const faux = fauxProvider({
    provider: 'agora-local',
    models: [{ id: 'agora-echo', name: 'Agora Local Echo' }],
    tokensPerSecond: 1000,
  })
  const factory = buildOfflineReplyFactory()
  faux.setResponses(Array.from({ length: 100 }, () => factory))
  models.setProvider(faux.provider)

  return {
    models,
    defaultModel: { provider: 'agora-local', modelId: 'agora-echo' },
    isOfflineDemo: true,
  }
}
