import type { Wake } from '@earendil-works/pi-durable'
import type { SupportedModelProvider } from '../../core/db/types'
import {
  getBuiltinFallbackCatalog,
  resolveDynamicModelSpec,
  type AgoraModelOverrides,
} from '../../core/actor'
import { decryptSecret } from '../../core/crypto/secret-box'
import { AgoraRepository } from '../../core/db/repositories'
import { createD1Executor } from '../d1-executor'
import {
  ACTIVE_FALLBACK_ALARM_MS,
  LOCAL_FALLBACK_SECRET,
  OWNER_USER_ID,
  type BotActorEnv,
} from './types'

export interface ResolvedModelConfig {
  ownerId: string
  overrides: AgoraModelOverrides
  fingerprint: string
}

export async function resolveModelConfig(
  env: BotActorEnv,
  botId: string,
): Promise<ResolvedModelConfig> {
  let ownerId = OWNER_USER_ID
  const userApiKeys: Partial<Record<SupportedModelProvider, string>> = {}
  let preferredProvider: string | null = null
  let preferredModelId: string | null = null
  let credStamp = 0
  let prefStamp = 0

  if (env.DB) {
    const repo = new AgoraRepository(createD1Executor(env.DB))
    const bot = await repo.getBotById(botId)
    if (bot) {
      ownerId = bot.ownerId || OWNER_USER_ID
      preferredProvider = bot.modelProvider ?? null
      preferredModelId = bot.modelId ?? null
    }

    const [creds, prefs] = await Promise.all([
      repo.listUserCredentials(ownerId),
      repo.getUserModelPreferences(ownerId),
    ])

    const masterSecret = env.BETTER_AUTH_SECRET || env.AGORA_ACCESS_TOKEN || LOCAL_FALLBACK_SECRET
    for (const cred of creds) {
      credStamp = Math.max(credStamp, cred.updatedAt)
      try {
        userApiKeys[cred.provider] = await decryptSecret(cred.encryptedApiKey, masterSecret)
      } catch {
        // Ignore unreadable credential rows
      }
    }

    prefStamp = prefs.updatedAt
    if (!preferredProvider || !preferredModelId) {
      preferredProvider = prefs.defaultProvider
      preferredModelId = prefs.defaultModelId
    }
  }

  const fingerprint = [
    ownerId,
    preferredProvider ?? '',
    preferredModelId ?? '',
    String(credStamp),
    String(prefStamp),
    Object.keys(userApiKeys).sort().join(','),
    env.OPENCODE_API_KEY ? '1' : '0',
    env.ANTHROPIC_API_KEY ? '1' : '0',
    env.OPENAI_API_KEY ? '1' : '0',
    env.GEMINI_API_KEY ? '1' : '0',
  ].join('|')

  return {
    ownerId,
    overrides: { userApiKeys, preferredProvider, preferredModelId },
    fingerprint,
  }
}

export async function resolveDynamicModelForOverrides(overrides: AgoraModelOverrides) {
  const targetProvider = overrides.preferredProvider || 'opencode-go'
  const targetModelId = overrides.preferredModelId
  const isBuiltin = targetModelId
    ? getBuiltinFallbackCatalog().some(
        (m) => m.provider === targetProvider && m.id === targetModelId,
      )
    : true
  return targetModelId && !isBuiltin
    ? await resolveDynamicModelSpec(targetProvider, targetModelId)
    : null
}

export async function computeNextAlarmTarget(
  env: BotActorEnv,
  botId: string | null,
  wake?: Wake,
): Promise<number | null> {
  const candidates: number[] = []
  if (wake?.active) {
    candidates.push(Date.now() + ACTIVE_FALLBACK_ALARM_MS)
  }
  if (wake?.at !== undefined && wake.at !== null) {
    candidates.push(wake.at)
  }

  if (env.DB && botId) {
    const repo = new AgoraRepository(createD1Executor(env.DB))
    const schedules = await repo.listBotSchedules(botId)
    for (const sch of schedules) {
      if (sch.status === 'active' && sch.nextRunAt !== null) {
        candidates.push(sch.nextRunAt)
      }
    }
  }

  if (candidates.length === 0) return null
  const earliest = Math.min(...candidates)
  return Math.max(Date.now() + 1000, earliest)
}
