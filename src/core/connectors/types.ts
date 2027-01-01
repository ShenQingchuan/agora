export type ConnectorConnectMode = 'direct' | 'oauth'
export type CustomConnectorAuthType = 'none' | 'headers' | 'mcp-oauth'
export type BuiltinConnectorAuthType = 'none' | 'server-env-key' | 'mcp-oauth'
export type ConnectorAuthType = CustomConnectorAuthType | BuiltinConnectorAuthType
export type CustomConnectorScope = 'global' | 'bots' | 'bot_shared'
export type ConnectorStatus = 'connected' | 'disconnected' | 'reauth_required' | 'pending'

export interface CustomHeaderEntry {
  name: string
  value: string
}

export interface ConnectorBotRef {
  id: string
  name: string
}

export interface BuiltinConnectorDefinition {
  id: string
  name: string
  description: string
  homepageUrl: string
  iconUrl?: string
  serverUrl: string
  autoConnect?: boolean
  auth:
    | { type: 'none' }
    | { type: 'server-env-key'; envKey: 'TAVILY_API_KEY'; headerName?: string; prefix?: string }
    | { type: 'mcp-oauth'; clientName?: string; scope?: string }
}

export interface ConnectorView {
  id: string
  name: string
  description: string
  homepageUrl: string
  iconUrl?: string
  connectMode: ConnectorConnectMode
  connected: boolean
  needsReauth: boolean
  accountName?: string
  connectedAt?: string
  autoConnect?: boolean
  unavailableReason?: string
  isCustom: boolean
  authType: ConnectorAuthType
  scope: CustomConnectorScope
  serverUrl?: string
  headers?: CustomHeaderEntry[]
  bots?: ConnectorBotRef[]
  clientName?: string
  oauthScope?: string
}

export interface BotConnectorView extends ConnectorView {
  appliesToBot: boolean
}

export interface SharedBotConnectorSummary {
  id: string
  name: string
  description: string
  serverUrl: string
  authType: CustomConnectorAuthType
  connected: boolean
}

export interface BotConnectorsOverview {
  personal: BotConnectorView[]
  shared: SharedBotConnectorSummary[]
}

export interface CreateCustomConnectorInput {
  name: string
  description?: string
  serverUrl: string
  authType: CustomConnectorAuthType
  headers?: Record<string, string>
  scope: CustomConnectorScope
  botIds?: string[]
  clientName?: string
  oauthScope?: string
}

export interface UpdateCustomConnectorInput {
  name?: string
  description?: string
  serverUrl?: string
  authType?: CustomConnectorAuthType
  headers?: Record<string, string>
  scope?: CustomConnectorScope
  botIds?: string[]
  clientName?: string
  oauthScope?: string
}

export interface ImportableHeader {
  name: string
  secret: boolean
  value?: string
}

export interface ImportableConnector {
  id: string
  name: string
  description: string
  serverUrl: string
  authType: CustomConnectorAuthType
  oauthScope?: string
  headers: ImportableHeader[]
  own?: { shared: boolean }
  alreadyAdded: boolean
}

export interface ImportableBot {
  botId: string
  botName: string
  mine: boolean
  connectors: ImportableConnector[]
}

export interface ImportCustomConnectorsInput {
  json: string
  scope: CustomConnectorScope
  botIds?: string[]
}

export interface ImportCustomConnectorsResult {
  importedCount: number
  failedCount: number
  results: Array<{
    name: string
    ok: boolean
    connectorId?: string
    error?: string
  }>
}

export interface ConnectorToolDefinition {
  connectorId: string
  connectorName: string
  id: string
  name: string
  title?: string
  description: string
  inputSchema: Record<string, unknown>
}

export interface ConnectorRuntimeStatus {
  id: string
  name: string
  available: boolean
  toolCount: number
}

export interface ConnectorDiscoveryResult {
  tools: ConnectorToolDefinition[]
  connectors: ConnectorRuntimeStatus[]
}
