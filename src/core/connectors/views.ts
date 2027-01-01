import { isBuiltinConfigured, type BuiltinConnectorEnv } from './builtin-catalog'
import { headerEntriesList, isSecretHeaderName } from './config'
import type { ConnectorRow, ConnectorsRepository } from './repo'
import type {
  BuiltinConnectorDefinition,
  ConnectorView,
  CustomConnectorAuthType,
  ImportableConnector,
} from './types'

export function toBuiltinConnectorView(
  def: BuiltinConnectorDefinition,
  env: BuiltinConnectorEnv,
  row?: ConnectorRow,
): ConnectorView {
  const configured = isBuiltinConfigured(def, env)
  const connected = def.autoConnect ? configured : row?.status === 'connected'
  return {
    id: def.id,
    name: def.name,
    description: def.description,
    homepageUrl: def.homepageUrl,
    iconUrl: def.iconUrl,
    connectMode: def.auth.type === 'mcp-oauth' ? 'oauth' : 'direct',
    connected,
    needsReauth: row?.status === 'reauth_required',
    accountName: row?.account_name ?? undefined,
    connectedAt: row?.connected_at ? new Date(row.connected_at).toISOString() : undefined,
    autoConnect: def.autoConnect,
    unavailableReason: !configured
      ? `服务端未配置 ${def.auth.type === 'server-env-key' ? def.auth.envKey : '凭证'}`
      : undefined,
    isCustom: false,
    authType: def.auth.type,
    scope: 'global',
    serverUrl: def.serverUrl,
  }
}

export async function toCustomConnectorView(
  repo: ConnectorsRepository,
  row: ConnectorRow,
  bots: { id: string; name: string }[],
  includeHeaders: boolean,
): Promise<ConnectorView> {
  const headers = includeHeaders ? headerEntriesList(await repo.decryptHeaders(row)) : undefined
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    homepageUrl: row.homepage_url,
    iconUrl: row.icon_url || undefined,
    connectMode: row.auth_type === 'mcp-oauth' ? 'oauth' : 'direct',
    connected: row.status === 'connected' || row.status === 'reauth_required',
    needsReauth: row.status === 'reauth_required',
    accountName: row.account_name ?? undefined,
    connectedAt: row.connected_at ? new Date(row.connected_at).toISOString() : undefined,
    isCustom: true,
    authType: row.auth_type,
    scope: row.scope,
    serverUrl: row.server_url,
    ...(headers && headers.length > 0 ? { headers } : {}),
    ...(row.scope !== 'global' ? { bots } : {}),
    ...(row.client_name ? { clientName: row.client_name } : {}),
    ...(row.oauth_scope ? { oauthScope: row.oauth_scope } : {}),
  }
}

export function toImportableConnectorItem(
  row: ConnectorRow,
  headers: Record<string, string>,
  extra: { own?: { shared: boolean }; alreadyAdded: boolean },
): ImportableConnector {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    serverUrl: row.server_url,
    authType: row.auth_type as CustomConnectorAuthType,
    ...(row.oauth_scope ? { oauthScope: row.oauth_scope } : {}),
    headers: Object.entries(headers).map(([name, value]) => {
      const secret = isSecretHeaderName(name)
      return secret ? { name, secret: true } : { name, secret: false, value }
    }),
    ...(extra.own ? { own: extra.own } : {}),
    alreadyAdded: extra.alreadyAdded,
  }
}

export function nonSecretConnectorSignature(
  serverUrl: string,
  headers: Record<string, string>,
): string {
  const nonSecrets = Object.entries(headers)
    .filter(([k]) => !isSecretHeaderName(k))
    .map(([k, v]) => `${k.toLowerCase()}=${v}`)
    .sort()
    .join('&')
  return `${serverUrl.trim().toLowerCase()}|${nonSecrets}`
}
