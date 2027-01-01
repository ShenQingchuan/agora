import type { Extension, Registry } from '@earendil-works/pi-durable'
import { defineExtension, defineTool } from '@earendil-works/pi-durable'
import type {
  ConnectorDiscoveryResult,
  ConnectorRuntimeStatus,
  ConnectorToolDefinition,
  McpCallResult,
} from '../connectors'

export const CONNECTOR_EXTENSION_NAME = 'agora-user-connectors'
export const CONNECTOR_STATUS_SECTION_KEY = 'agora_connectors'

const TITLE = '【已接入的连接器】'
const AUTHORITY =
  '这是平台此刻给出的连接器状态。之前对话里关于连接器的说法如果和这里不一样，以这里为准。'

function formatConnectorStatusLine(connector: ConnectorRuntimeStatus): string {
  if (!connector.available) {
    return `- ${connector.name}：已接入，但这次没连上服务，工具暂时不可用`
  }
  return connector.toolCount > 0
    ? `- ${connector.name}：可用，${connector.toolCount} 个工具`
    : `- ${connector.name}：已接入，但服务没有提供工具`
}

export function renderConnectorStatus(
  connectors: readonly ConnectorRuntimeStatus[] | undefined,
): string {
  if (!connectors) {
    return [
      TITLE,
      '这次没能从平台取到连接器状态，连接器工具暂时不可用。这不代表用户没有配置连接器；被问到时请说明平台暂时没取到，稍后再试。',
    ].join('\n')
  }
  if (connectors.length === 0) {
    return [TITLE, `这个 Bot 当前没有接入外部 MCP 连接器。${AUTHORITY}`].join('\n')
  }
  const unavailable = connectors.some((c) => !c.available)
  return [
    TITLE,
    AUTHORITY,
    ...connectors.map(formatConnectorStatusLine),
    ...(unavailable
      ? [
          '暂时不可用的连接器，被问到时如实说明已接入但本次未连上，请用户稍后再试或到「连接器」检查配置。',
        ]
      : []),
  ].join('\n')
}

export interface ConnectorRuntimeClient {
  discover: () => Promise<ConnectorDiscoveryResult>
  callTool: (
    connectorId: string,
    toolName: string,
    args: Record<string, unknown>,
  ) => Promise<McpCallResult>
}

function buildConnectorExtension(
  tools: ConnectorToolDefinition[],
  client: ConnectorRuntimeClient,
  connectors: ConnectorRuntimeStatus[] | undefined,
): Extension {
  const statusText = renderConnectorStatus(connectors)
  return defineExtension({
    name: CONNECTOR_EXTENSION_NAME,
    sections: [{ key: CONNECTOR_STATUS_SECTION_KEY, tag: false, render: () => statusText }],
    tools: tools.map((tool) =>
      defineTool({
        name: tool.id,
        description: tool.connectorName
          ? `【连接器：${tool.connectorName}】${tool.description}`
          : tool.description,
        parameters: tool.inputSchema as never,
        replay: 'unsafe',
        execute: async (args) => {
          const result = await client.callTool(
            tool.connectorId,
            tool.name,
            (args ?? {}) as Record<string, unknown>,
          )
          return {
            output: result.content as never,
            isError: result.isError,
          }
        },
      }),
    ),
  })
}

export class ConnectorExtensionManager {
  #current: Extension = defineExtension({ name: CONNECTOR_EXTENSION_NAME, tools: [] })
  #tools: ConnectorToolDefinition[] = []

  constructor(
    private readonly registry: Registry,
    private readonly client: ConnectorRuntimeClient,
  ) {
    this.registry.install(this.#current)
  }

  get tools(): readonly ConnectorToolDefinition[] {
    return this.#tools
  }

  async refresh(): Promise<Extension> {
    let tools: ConnectorToolDefinition[] = []
    let connectors: ConnectorRuntimeStatus[] | undefined
    try {
      const discovered = await this.client.discover()
      tools = discovered.tools
      connectors = discovered.connectors
    } catch {
      // Never block primary Bot conversation when remote MCP discovery fails
    }
    this.#tools = tools
    this.#current = buildConnectorExtension(tools, this.client, connectors)
    this.registry.install(this.#current)
    return this.#current
  }
}
