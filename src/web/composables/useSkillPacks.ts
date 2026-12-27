import type { MaybeRefOrGetter } from 'vue'
import { useMutation, useQuery, useQueryCache } from '@pinia/colada'
import { toValue } from 'vue'
import { apiFetch } from '../utils/runtime'
import type {
  BotSkillPackDTO,
  SkillFileDTO,
  SkillPackDetailDTO,
  SkillPackScope,
  SkillPackSummaryDTO,
  SkillPackVisibility,
} from '../../core/skills/types'

export const skillPacksRootKey = ['agora', 'skill-packs'] as const
export const skillPackCatalogKey = () => [...skillPacksRootKey, 'catalog'] as const
export const skillPackDetailKey = (name: string) => [...skillPacksRootKey, 'detail', name] as const
export const skillFileKey = (pack: string, skill: string, path: string) =>
  [...skillPacksRootKey, 'file', pack, skill, path] as const
export const botSkillPacksKey = (botId: string) => [...skillPacksRootKey, 'bot', botId] as const

async function requestSkillApi<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await apiFetch(url, {
    ...init,
    headers: { 'content-type': 'application/json', ...init?.headers },
  })
  const data = (await res.json().catch(() => ({}))) as {
    error?: { message?: string }
  }
  if (!res.ok) {
    throw new Error(data.error?.message || `HTTP ${res.status}`)
  }
  return data as T
}

export function useSkillPackCatalogQuery() {
  return useQuery({
    key: skillPackCatalogKey,
    query: async (): Promise<SkillPackSummaryDTO[]> => {
      const data = await requestSkillApi<{ items: SkillPackSummaryDTO[] }>('/api/skill-packs')
      return data.items ?? []
    },
    staleTime: 30_000,
    placeholderData: (prev) => prev,
  })
}

export function useSkillPackDetailQuery(name: MaybeRefOrGetter<string>) {
  return useQuery({
    key: () => skillPackDetailKey(toValue(name)),
    enabled: () => Boolean(toValue(name)),
    query: async (): Promise<SkillPackDetailDTO> => {
      const packName = encodeURIComponent(toValue(name))
      return requestSkillApi<SkillPackDetailDTO>(`/api/skill-packs/${packName}`)
    },
    staleTime: 30_000,
    placeholderData: (prev) => prev,
  })
}

export function useSkillFileQuery(
  pack: MaybeRefOrGetter<string>,
  skill: MaybeRefOrGetter<string>,
  path: MaybeRefOrGetter<string>,
) {
  return useQuery({
    key: () => skillFileKey(toValue(pack), toValue(skill), toValue(path)),
    enabled: () => Boolean(toValue(pack) && toValue(skill)),
    query: async (): Promise<SkillFileDTO> => {
      const p = encodeURIComponent(toValue(pack))
      const s = encodeURIComponent(toValue(skill))
      const q = encodeURIComponent(toValue(path) || 'SKILL.md')
      return requestSkillApi<SkillFileDTO>(`/api/skill-packs/${p}/skills/${s}/file?path=${q}`)
    },
    staleTime: 60_000,
    placeholderData: (prev) => (prev?.skill === toValue(skill) ? prev : undefined),
  })
}

export function useBotSkillPacksQuery(botId: MaybeRefOrGetter<string>) {
  return useQuery({
    key: () => botSkillPacksKey(toValue(botId)),
    enabled: () => Boolean(toValue(botId)),
    query: async (): Promise<BotSkillPackDTO[]> => {
      const id = encodeURIComponent(toValue(botId))
      const data = await requestSkillApi<{ items: BotSkillPackDTO[] }>(
        `/api/skill-packs/bots/${id}`,
      )
      return data.items ?? []
    },
    staleTime: 30_000,
    placeholderData: (prev) => prev,
  })
}

export function useSkillPackActions() {
  const queryCache = useQueryCache()

  const invalidateAll = () => queryCache.invalidateQueries({ key: skillPacksRootKey })

  const connectMutation = useMutation({
    mutation: ({ name, scope }: { name: string; scope: SkillPackScope }) =>
      requestSkillApi<SkillPackDetailDTO>(
        `/api/skill-packs/${encodeURIComponent(name)}/connection`,
        { method: 'PUT', body: JSON.stringify({ scope }) },
      ),
    onSuccess: (detail) => {
      queryCache.setQueryData(skillPackDetailKey(detail.name), detail)
    },
    onSettled: invalidateAll,
  })

  const disconnectMutation = useMutation({
    mutation: (name: string) =>
      requestSkillApi<{ name: string; disconnected: true }>(
        `/api/skill-packs/${encodeURIComponent(name)}/connection`,
        { method: 'DELETE' },
      ),
    onSettled: invalidateAll,
  })

  const visibilityMutation = useMutation({
    mutation: ({ name, visibility }: { name: string; visibility: SkillPackVisibility }) =>
      requestSkillApi<SkillPackDetailDTO>(
        `/api/skill-packs/${encodeURIComponent(name)}/visibility`,
        { method: 'PUT', body: JSON.stringify({ visibility }) },
      ),
    onSuccess: (detail) => {
      queryCache.setQueryData(skillPackDetailKey(detail.name), detail)
    },
    onSettled: invalidateAll,
  })

  const listingMutation = useMutation({
    mutation: ({ name, listed }: { name: string; listed: boolean }) =>
      requestSkillApi<SkillPackDetailDTO>(`/api/skill-packs/${encodeURIComponent(name)}/listing`, {
        method: 'PUT',
        body: JSON.stringify({ listed }),
      }),
    onSuccess: (detail) => {
      queryCache.setQueryData(skillPackDetailKey(detail.name), detail)
    },
    onSettled: invalidateAll,
  })

  const botToggleMutation = useMutation({
    mutation: ({ name, botId, enabled }: { name: string; botId: string; enabled: boolean }) =>
      requestSkillApi<{ items: BotSkillPackDTO[] }>(
        `/api/skill-packs/${encodeURIComponent(name)}/bots/${encodeURIComponent(botId)}`,
        { method: 'PUT', body: JSON.stringify({ enabled }) },
      ),
    onSuccess: (data, vars) => {
      queryCache.setQueryData(botSkillPacksKey(vars.botId), data.items)
    },
    onSettled: invalidateAll,
  })

  return {
    connect: (name: string, scope: SkillPackScope) => connectMutation.mutateAsync({ name, scope }),
    disconnect: (name: string) => disconnectMutation.mutateAsync(name),
    setVisibility: (name: string, visibility: SkillPackVisibility) =>
      visibilityMutation.mutateAsync({ name, visibility }),
    setListing: (name: string, listed: boolean) => listingMutation.mutateAsync({ name, listed }),
    setBotEnabled: (name: string, botId: string, enabled: boolean) =>
      botToggleMutation.mutateAsync({ name, botId, enabled }),
  }
}
