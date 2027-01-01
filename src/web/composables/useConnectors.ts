import type {
  BotConnectorsOverview,
  ConnectorView,
  CreateCustomConnectorInput,
  ImportableBot,
  ImportCustomConnectorsInput,
  ImportCustomConnectorsResult,
  UpdateCustomConnectorInput,
} from '../../core/connectors/types'
import { defineQueryOptions, useMutation, useQuery, useQueryCache } from '@pinia/colada'
import { computed, shallowRef } from 'vue'
import { i18n } from '../i18n'
import { resolveApiUrl } from '../utils/runtime'
import { fetchJson } from './apiFetch'

export const connectorsRootKey = ['connectors'] as const
export const connectorCatalogKey = ['connectors', 'catalog'] as const
export const botConnectorsRootKey = ['connectors', 'bot'] as const
export const botConnectorsKey = (botId: string) => ['connectors', 'bot', botId] as const

export function userConnectorCatalogQuery() {
  return defineQueryOptions({
    key: connectorCatalogKey,
    query: async () => (await fetchJson<ConnectorView[]>('/api/connectors')) ?? [],
    staleTime: 15_000,
  })
}

export function botConnectorsQuery(botId: string) {
  return defineQueryOptions({
    key: botConnectorsKey(botId),
    query: async () =>
      (await fetchJson<BotConnectorsOverview>(
        `/api/connectors/bots/${encodeURIComponent(botId)}`,
      )) ?? {
        personal: [],
        shared: [],
      },
    staleTime: 15_000,
  })
}

export function importableConnectorsQuery(targetBotId?: string) {
  return defineQueryOptions({
    key: [...connectorsRootKey, 'importable', targetBotId ?? ''] as const,
    query: async () =>
      (await fetchJson<ImportableBot[]>(
        targetBotId
          ? `/api/connectors/importable?botId=${encodeURIComponent(targetBotId)}`
          : '/api/connectors/importable',
      )) ?? [],
    staleTime: 15_000,
  })
}

export function connectorOAuthStartUrl(
  connectorId: string,
  scopes: readonly string[] = [],
): string {
  const path = `/api/connectors/${encodeURIComponent(connectorId)}/oauth/start`
  const full = resolveApiUrl(path)
  return scopes.length ? `${full}?scopes=${encodeURIComponent(scopes.join(' '))}` : full
}

interface OAuthCallbackMessage {
  type?: string
  connectorId?: string
  ok?: boolean
  error?: string
}

interface PendingOAuthSession {
  connectorId: string
  promise: Promise<{ ok: boolean; blocked?: boolean }>
}

let activeOAuthSession: PendingOAuthSession | undefined
let oauthBroadcastChannel: BroadcastChannel | undefined

export function useConnectors() {
  const queryCache = useQueryCache()
  const busyId = shallowRef('')
  const actionError = shallowRef('')
  const catalogQuery = useQuery(() => ({
    ...userConnectorCatalogQuery(),
    placeholderData: (prev: ConnectorView[] | undefined) => prev,
  }))

  if (typeof window !== 'undefined' && !oauthBroadcastChannel && 'BroadcastChannel' in window) {
    oauthBroadcastChannel = new BroadcastChannel('agora-connector-oauth')
    oauthBroadcastChannel.onmessage = (event: MessageEvent<OAuthCallbackMessage>) => {
      if (event.data?.type !== 'agora:connector-oauth-result' || !event.data.ok) return
      void queryCache.invalidateQueries({ key: connectorsRootKey })
      void queryCache.invalidateQueries({ key: botConnectorsRootKey })
    }
  }

  const reauthConnectors = computed(() =>
    (catalogQuery.data.value ?? []).filter((c) => c.connected && c.needsReauth),
  )

  function writeView(view: ConnectorView | null) {
    if (!view) return
    const current = queryCache.getQueryData<ConnectorView[]>(connectorCatalogKey) ?? []
    const exists = current.some((c) => c.id === view.id)
    queryCache.setQueryData(
      connectorCatalogKey,
      exists ? current.map((c) => (c.id === view.id ? view : c)) : [...current, view],
    )
    void queryCache.invalidateQueries({ key: botConnectorsRootKey })
  }

  function invalidateAll() {
    void queryCache.invalidateQueries({ key: connectorsRootKey })
    void queryCache.invalidateQueries({ key: botConnectorsRootKey })
  }

  const connectMutation = useMutation({
    mutation: (connectorId: string) =>
      fetchJson<ConnectorView>(`/api/connectors/${encodeURIComponent(connectorId)}/connect`, {
        method: 'POST',
      }),
    onSuccess: writeView,
  })

  const disconnectMutation = useMutation({
    mutation: (connectorId: string) =>
      fetchJson<ConnectorView>(`/api/connectors/${encodeURIComponent(connectorId)}`, {
        method: 'DELETE',
      }),
    onSuccess: writeView,
  })

  const createMutation = useMutation({
    mutation: (input: CreateCustomConnectorInput) =>
      fetchJson<ConnectorView>('/api/connectors/custom', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    onSuccess: writeView,
    onSettled: invalidateAll,
  })

  const importMutation = useMutation({
    mutation: (input: ImportCustomConnectorsInput) =>
      fetchJson<ImportCustomConnectorsResult>('/api/connectors/custom/import', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    onSettled: invalidateAll,
  })

  const updateMutation = useMutation({
    mutation: ({ id, input }: { id: string; input: UpdateCustomConnectorInput }) =>
      fetchJson<ConnectorView>(`/api/connectors/custom/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      }),
    onSuccess: writeView,
    onSettled: invalidateAll,
  })

  const deleteMutation = useMutation({
    mutation: (id: string) =>
      fetchJson<{ ok: boolean; id: string }>(`/api/connectors/custom/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }),
    onSuccess: (_res, id) => {
      const current = queryCache.getQueryData<ConnectorView[]>(connectorCatalogKey) ?? []
      queryCache.setQueryData(
        connectorCatalogKey,
        current.filter((item) => item.id !== id),
      )
    },
    onSettled: invalidateAll,
  })

  const toggleBotMutation = useMutation({
    mutation: ({
      connectorId,
      botId,
      enabled,
    }: {
      connectorId: string
      botId: string
      enabled: boolean
    }) =>
      fetchJson<{ ok: boolean }>(
        `/api/connectors/custom/${encodeURIComponent(connectorId)}/bots/${encodeURIComponent(botId)}`,
        {
          method: 'PUT',
          body: JSON.stringify({ enabled }),
        },
      ),
    onSettled: invalidateAll,
  })

  async function perform<T>(id: string, fn: () => Promise<T>): Promise<T | undefined> {
    busyId.value = id
    actionError.value = ''
    try {
      return await fn()
    } catch (err) {
      actionError.value = err instanceof Error ? err.message : String(err)
      return undefined
    } finally {
      busyId.value = ''
    }
  }

  function authorize(connectorId: string, scopes: readonly string[] = []) {
    if (activeOAuthSession?.connectorId === connectorId) {
      return activeOAuthSession.promise
    }
    actionError.value = ''
    const width = 540
    const height = 700
    const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2))
    const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2))
    const popup = window.open(
      connectorOAuthStartUrl(connectorId, scopes),
      'agora-connector-oauth',
      `popup=yes,width=${width},height=${height},left=${left},top=${top}`,
    )

    if (!popup) {
      actionError.value = i18n.global.t('connectors.popupBlocked')
      return Promise.resolve({ ok: false, blocked: true })
    }
    popup.focus()
    busyId.value = connectorId

    const promise = new Promise<{ ok: boolean; blocked?: boolean }>((resolve) => {
      let settled = false
      let channel: BroadcastChannel | undefined
      let timer = 0

      const cleanup = () => {
        window.removeEventListener('message', onMessage)
        window.removeEventListener('focus', onFocus)
        if (timer) window.clearInterval(timer)
        channel?.close()
        if (activeOAuthSession?.promise === promise) activeOAuthSession = undefined
        if (busyId.value === connectorId) busyId.value = ''
      }

      const finish = async (ok: boolean, error?: string) => {
        if (settled) return
        settled = true
        cleanup()
        if (!ok && error) actionError.value = error
        await catalogQuery.refetch().catch(() => undefined)
        void queryCache.invalidateQueries({ key: botConnectorsRootKey })
        const updated = (queryCache.getQueryData<ConnectorView[]>(connectorCatalogKey) ?? []).find(
          (item) => item.id === connectorId,
        )
        resolve({ ok: ok && Boolean(updated?.connected && !updated.needsReauth) })
      }

      const handlePayload = (payload: OAuthCallbackMessage | null | undefined) => {
        if (
          !payload ||
          payload.type !== 'agora:connector-oauth-result' ||
          payload.connectorId !== connectorId
        ) {
          return
        }
        void finish(Boolean(payload.ok), payload.error)
      }

      const onMessage = (event: MessageEvent) => {
        if (event.origin !== window.location.origin) return
        handlePayload(event.data as OAuthCallbackMessage)
      }

      const onFocus = () => {
        if (popup.closed) void finish(true)
      }

      window.addEventListener('message', onMessage)
      window.addEventListener('focus', onFocus)

      if ('BroadcastChannel' in window) {
        channel = new BroadcastChannel('agora-connector-oauth')
        channel.onmessage = (e) => handlePayload(e.data as OAuthCallbackMessage)
      }
      timer = window.setInterval(() => {
        if (popup.closed) void finish(true)
      }, 600)
    })

    activeOAuthSession = { connectorId, promise }
    return promise
  }

  async function connect(connector: ConnectorView): Promise<boolean> {
    if (connector.connectMode === 'oauth') {
      return (await authorize(connector.id)).ok
    }
    return Boolean(await perform(connector.id, () => connectMutation.mutateAsync(connector.id)))
  }

  return {
    catalogQuery,
    reauthConnectors,
    busyId,
    actionError,
    authorize,
    connect,
    disconnect: async (id: string) =>
      Boolean(await perform(id, () => disconnectMutation.mutateAsync(id))),
    createCustom: (input: CreateCustomConnectorInput) =>
      perform('__create__', () => createMutation.mutateAsync(input)),
    importCustom: (input: ImportCustomConnectorsInput) =>
      perform('__import__', () => importMutation.mutateAsync(input)),
    updateCustom: (id: string, input: UpdateCustomConnectorInput) =>
      perform(id, () => updateMutation.mutateAsync({ id, input })),
    deleteCustom: async (id: string) =>
      Boolean(await perform(id, () => deleteMutation.mutateAsync(id))),
    toggleBotBinding: async (connectorId: string, botId: string, enabled: boolean) =>
      Boolean(
        await perform(connectorId, () =>
          toggleBotMutation.mutateAsync({ connectorId, botId, enabled }),
        ),
      ),
  }
}
