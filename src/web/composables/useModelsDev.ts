import type {
  FallbackCatalogModelDTO,
  SavedModelEntry,
  SupportedModelProvider,
  UserModelSettingsDTO,
} from '../../core/db/types'
import { useQuery, useQueryCache } from '@pinia/colada'
import { computed } from 'vue'
import { router } from '../router'
import { apiFetch } from '../utils/runtime'

const MODELS_DEV_URL = 'https://models.dev/api.json?type=all'
const MODELS_DEV_TTL_MS = 6 * 60 * 60 * 1000
const DB_NAME = 'agora-model-catalog'
const STORE_NAME = 'snapshots'
const SNAPSHOT_KEY = 'models.dev-v3'

export interface CatalogModelItem {
  provider: SupportedModelProvider
  id: string
  name: string
  contextWindow?: number
  reasoning?: boolean
  costInput?: number
  costOutput?: number
}

interface CachedSnapshot {
  entries: CatalogModelItem[]
  fetchedAt: number
  expiresAt: number
}

const SUPPORTED_SET = new Set<string>(['opencode-go'])

export function openPersonalSettings(provider?: SupportedModelProvider) {
  void router.push({
    name: 'settings',
    query: {
      tab: 'models',
      ...(provider ? { provider } : {}),
    },
  })
}

let memorySnapshot: CachedSnapshot | null = null
let inFlightFetch: Promise<CatalogModelItem[]> | null = null

function openCatalogDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME)
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

async function readStoredSnapshot(): Promise<CachedSnapshot | null> {
  const db = await openCatalogDb()
  if (!db) return null
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly')
      const req = tx.objectStore(STORE_NAME).get(SNAPSHOT_KEY)
      req.onsuccess = () => {
        const val = req.result as Partial<CachedSnapshot> | undefined
        if (val && Array.isArray(val.entries) && typeof val.expiresAt === 'number') {
          resolve(val as CachedSnapshot)
        } else {
          resolve(null)
        }
      }
      req.onerror = () => resolve(null)
      tx.oncomplete = () => db.close()
      tx.onabort = () => {
        db.close()
        resolve(null)
      }
    } catch {
      db.close()
      resolve(null)
    }
  })
}

async function writeStoredSnapshot(snapshot: CachedSnapshot): Promise<void> {
  const db = await openCatalogDb()
  if (!db) return
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.objectStore(STORE_NAME).put(snapshot, SNAPSHOT_KEY)
      tx.oncomplete = () => {
        db.close()
        resolve()
      }
      tx.onerror = () => {
        db.close()
        resolve()
      }
    } catch {
      db.close()
      resolve()
    }
  })
}

function normalizeProviderId(rawId: string): SupportedModelProvider | null {
  if (SUPPORTED_SET.has(rawId)) return rawId as SupportedModelProvider
  return null
}

function parseModelsDevPayload(payload: unknown): CatalogModelItem[] {
  if (!payload || typeof payload !== 'object') return []
  const entries: CatalogModelItem[] = []
  const seen = new Set<string>()

  for (const [rawProviderKey, providerVal] of Object.entries(payload as Record<string, unknown>)) {
    const provider = normalizeProviderId(rawProviderKey)
    if (!provider || !providerVal || typeof providerVal !== 'object') continue
    const modelsObj = (providerVal as { models?: Record<string, unknown> }).models
    if (!modelsObj || typeof modelsObj !== 'object') continue

    for (const [modelKey, rawModel] of Object.entries(modelsObj)) {
      if (!rawModel || typeof rawModel !== 'object') continue
      const m = rawModel as {
        id?: string
        name?: string
        reasoning?: boolean
        limit?: { context?: number }
        cost?: { input?: number; output?: number }
      }
      const id = (m.id || modelKey).trim()
      if (!id) continue
      const dedupeKey = `${provider}:${id}`
      if (seen.has(dedupeKey)) continue
      seen.add(dedupeKey)
      entries.push({
        provider,
        id,
        name: (m.name || id).trim(),
        contextWindow: typeof m.limit?.context === 'number' ? m.limit.context : undefined,
        reasoning: Boolean(m.reasoning),
        costInput: typeof m.cost?.input === 'number' ? m.cost.input : undefined,
        costOutput: typeof m.cost?.output === 'number' ? m.cost.output : undefined,
      })
    }
  }
  return entries
}

export async function fetchModelsDevCatalog(forceRefresh = false): Promise<CatalogModelItem[]> {
  const now = Date.now()
  if (!forceRefresh && memorySnapshot && memorySnapshot.expiresAt > now) {
    return memorySnapshot.entries
  }

  if (!forceRefresh) {
    const stored = await readStoredSnapshot()
    if (stored && stored.expiresAt > now) {
      memorySnapshot = stored
      return stored.entries
    }
  }

  if (inFlightFetch) return inFlightFetch

  inFlightFetch = (async () => {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 10_000)
    try {
      const res = await fetch(MODELS_DEV_URL, { signal: controller.signal })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const json: unknown = await res.json()
      const entries = parseModelsDevPayload(json)
      if (entries.length > 0) {
        const snapshot: CachedSnapshot = {
          entries,
          fetchedAt: Date.now(),
          expiresAt: Date.now() + MODELS_DEV_TTL_MS,
        }
        memorySnapshot = snapshot
        await writeStoredSnapshot(snapshot)
      }
      return entries
    } catch {
      return memorySnapshot?.entries ?? []
    } finally {
      clearTimeout(timeout)
      inFlightFetch = null
    }
  })()

  return inFlightFetch
}

export function mergeCatalogModels(
  liveEntries: CatalogModelItem[],
  fallbackEntries: FallbackCatalogModelDTO[],
): CatalogModelItem[] {
  if (liveEntries.length > 0) {
    return [...liveEntries].sort((a, b) => a.name.localeCompare(b.name))
  }
  return [...fallbackEntries].sort((a, b) => a.name.localeCompare(b.name))
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await apiFetch(url, init)
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    let message = text || `HTTP ${res.status}`
    try {
      const parsed = JSON.parse(text) as { error?: { message?: string } }
      if (parsed?.error?.message) message = parsed.error.message
    } catch {
      // keep raw text
    }
    throw new Error(message)
  }
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

export function useModelSettingsQuery() {
  const query = useQuery<UserModelSettingsDTO>({
    key: ['settings', 'models'],
    query: () => fetchJson<UserModelSettingsDTO>('/api/settings/models'),
    staleTime: 30_000,
  })

  return {
    settings: computed(() => query.data.value ?? null),
    status: query.status,
    refetch: query.refetch,
  }
}

export interface OpenCodeUsageWindow {
  status?: string
  percent?: number
  resetsAt?: string
}

export interface OpenCodeUsageDTO {
  configured?: boolean
  available: boolean
  usage: {
    rolling?: OpenCodeUsageWindow
    weekly?: OpenCodeUsageWindow
    monthly?: OpenCodeUsageWindow
  } | null
  error?: string
}

export function useOpenCodeUsageQuery(enabled: () => boolean = () => true) {
  const query = useQuery<OpenCodeUsageDTO>({
    key: ['settings', 'usage', 'opencode-go'],
    query: () => fetchJson<OpenCodeUsageDTO>('/api/settings/usage/opencode-go'),
    enabled,
    staleTime: 60_000,
    gcTime: 10 * 60_000,
    refetchOnWindowFocus: true,
  })

  return {
    usage: computed(() => (query.data.value?.available ? query.data.value.usage : null)),
    usageError: computed(() =>
      query.data.value?.configured && !query.data.value?.available
        ? query.data.value.error || null
        : null,
    ),
    status: query.status,
    refetch: query.refetch,
  }
}

export function useModelSettingsActions() {
  const queryCache = useQueryCache()

  async function saveCredential(provider: SupportedModelProvider, apiKey: string) {
    const result = await fetchJson<{
      ok: boolean
      provider: SupportedModelProvider
      keyHint: string
      verified?: boolean
      usage?: OpenCodeUsageDTO['usage']
    }>(`/api/settings/credentials/${encodeURIComponent(provider)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey }),
    })
    if (provider === 'opencode-go' && result.usage) {
      queryCache.setQueryData<OpenCodeUsageDTO>(['settings', 'usage', 'opencode-go'], {
        configured: true,
        available: true,
        usage: result.usage,
      })
    }
    await Promise.all([
      queryCache.invalidateQueries({ key: ['settings', 'models'] }),
      queryCache.invalidateQueries({ key: ['settings', 'usage', provider] }),
    ])
    return result
  }

  async function testCredential(provider: SupportedModelProvider, apiKey?: string) {
    const result = await fetchJson<{
      ok: boolean
      verified: boolean
      usage?: OpenCodeUsageDTO['usage']
    }>(`/api/settings/credentials/${encodeURIComponent(provider)}/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(apiKey ? { apiKey } : {}),
    })
    if (provider === 'opencode-go' && result.usage) {
      queryCache.setQueryData<OpenCodeUsageDTO>(['settings', 'usage', 'opencode-go'], {
        configured: true,
        available: true,
        usage: result.usage,
      })
    }
    return result
  }

  async function deleteCredential(provider: SupportedModelProvider) {
    await fetchJson(`/api/settings/credentials/${encodeURIComponent(provider)}`, {
      method: 'DELETE',
    })
    await Promise.all([
      queryCache.invalidateQueries({ key: ['settings', 'models'] }),
      queryCache.invalidateQueries({ key: ['settings', 'usage', provider] }),
    ])
  }

  async function savePreferences(patch: {
    defaultProvider?: SupportedModelProvider | null
    defaultModelId?: string | null
    savedModels?: SavedModelEntry[]
  }) {
    await fetchJson('/api/settings/model-preferences', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    })
    await queryCache.invalidateQueries({ key: ['settings', 'models'] })
  }

  return {
    saveCredential,
    testCredential,
    deleteCredential,
    savePreferences,
  }
}
