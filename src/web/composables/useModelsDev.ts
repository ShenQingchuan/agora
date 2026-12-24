import type {
  FallbackCatalogModelDTO,
  SavedModelEntry,
  SupportedModelProvider,
  UserModelSettingsDTO,
} from '../../core/db/types'
import { useQuery, useQueryCache } from '@pinia/colada'
import { computed, ref } from 'vue'

const MODELS_DEV_URL = 'https://models.dev/api.json?type=all'
const MODELS_DEV_TTL_MS = 6 * 60 * 60 * 1000
const DB_NAME = 'agora-model-catalog'
const STORE_NAME = 'snapshots'
const SNAPSHOT_KEY = 'models.dev-v1'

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

const SUPPORTED_SET = new Set<string>(['opencode-go', 'anthropic', 'openai', 'google'])

// Shared modal open state so AppShell, MyBotsPage, and Toast actions can open Personal Settings
export const personalSettingsOpen = ref(false)
export const personalSettingsInitialProvider = ref<SupportedModelProvider | null>(null)

export function openPersonalSettings(provider?: SupportedModelProvider) {
  personalSettingsInitialProvider.value = provider ?? null
  personalSettingsOpen.value = true
}

export function closePersonalSettings() {
  personalSettingsOpen.value = false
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
  if (rawId === 'opencode') return 'opencode-go'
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
  const map = new Map<string, CatalogModelItem>()
  for (const item of fallbackEntries) {
    map.set(`${item.provider}:${item.id}`, { ...item })
  }
  for (const item of liveEntries) {
    const key = `${item.provider}:${item.id}`
    const prev = map.get(key)
    map.set(key, {
      ...prev,
      ...item,
      contextWindow: item.contextWindow ?? prev?.contextWindow,
      reasoning: item.reasoning ?? prev?.reasoning,
      costInput: item.costInput ?? prev?.costInput,
      costOutput: item.costOutput ?? prev?.costOutput,
    })
  }
  return Array.from(map.values())
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...init,
  })
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new Error(body || `HTTP ${res.status}`)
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

export function useModelSettingsActions() {
  const queryCache = useQueryCache()

  async function saveCredential(provider: SupportedModelProvider, apiKey: string) {
    await fetchJson(`/api/settings/credentials/${encodeURIComponent(provider)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey }),
    })
    await queryCache.invalidateQueries({ key: ['settings', 'models'] })
  }

  async function deleteCredential(provider: SupportedModelProvider) {
    await fetchJson(`/api/settings/credentials/${encodeURIComponent(provider)}`, {
      method: 'DELETE',
    })
    await queryCache.invalidateQueries({ key: ['settings', 'models'] })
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
    deleteCredential,
    savePreferences,
  }
}
