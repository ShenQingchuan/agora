import type { BuiltinConnectorDefinition } from './types'

/**
 * Curated built-in remote Streamable HTTP MCP connector whitelist.
 * Business logic never hardcodes connector details — add or remove entries here
 * (or override via AGORA_CONNECTORS_JSON when self-hosting).
 */
export const BUILTIN_CONNECTOR_WHITELIST: readonly BuiltinConnectorDefinition[] = [
  {
    id: 'context7',
    name: 'Context7',
    description: '实时检索主流开源库与框架的最新官方文档和代码示例。',
    homepageUrl: 'https://context7.com/',
    iconUrl: 'https://context7.com/favicon.ico',
    serverUrl: 'https://mcp.context7.com/mcp',
    auth: { type: 'none' },
  },
  {
    id: 'tavily',
    name: 'Tavily',
    description: '实时搜索网页与提取正文内容，默认使用服务端已配置的 Tavily Key。',
    homepageUrl: 'https://www.tavily.com/',
    iconUrl: 'https://www.tavily.com/favicon.ico',
    serverUrl: 'https://mcp.tavily.com/mcp/',
    autoConnect: true,
    auth: {
      type: 'server-env-key',
      envKey: 'TAVILY_API_KEY',
      headerName: 'Authorization',
      prefix: 'Bearer ',
    },
  },
  {
    id: 'deepwiki',
    name: 'DeepWiki',
    description: '检索公开 GitHub 仓库的架构说明与源码文档（仅支持公开仓库）。',
    homepageUrl: 'https://deepwiki.com/',
    iconUrl: 'https://deepwiki.com/favicon.ico',
    serverUrl: 'https://mcp.deepwiki.com/mcp',
    auth: { type: 'none' },
  },
] as const

export interface BuiltinConnectorEnv {
  tavilyApiKey?: string
}

export function listBuiltinConnectors(): readonly BuiltinConnectorDefinition[] {
  return BUILTIN_CONNECTOR_WHITELIST
}

export function findBuiltinConnector(id: string): BuiltinConnectorDefinition | undefined {
  return BUILTIN_CONNECTOR_WHITELIST.find((item) => item.id === id)
}

export function resolveBuiltinEnvKey(
  def: BuiltinConnectorDefinition,
  env: BuiltinConnectorEnv,
): string | undefined {
  if (def.auth.type !== 'server-env-key') return undefined
  if (def.auth.envKey === 'TAVILY_API_KEY') {
    const key = env.tavilyApiKey?.trim()
    return key || undefined
  }
  return undefined
}

export function isBuiltinConfigured(
  def: BuiltinConnectorDefinition,
  env: BuiltinConnectorEnv,
): boolean {
  if (def.auth.type === 'server-env-key') {
    return Boolean(resolveBuiltinEnvKey(def, env))
  }
  return true
}
