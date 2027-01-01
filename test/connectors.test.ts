import type { SqlExecutor, SqlParam } from '../src/core/db/types'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createRegistry } from '@earendil-works/pi-durable'
import { describe, expect, it } from 'vite-plus/test'
import {
  CONNECTOR_EXTENSION_NAME,
  ConnectorExtensionManager,
  renderConnectorStatus,
} from '../src/core/actor/connector-extension'
import {
  AgoraMcpClient,
  ConnectorsService,
  ConnectorValidationError,
  listBuiltinConnectors,
  parseMcpServersImportJson,
  validateCustomHeaders,
  validateCustomServerUrl,
  type ConnectorToolDefinition,
  type McpCallResult,
  type McpTransportTarget,
} from '../src/core/connectors'
import { AgoraRepository } from '../src/core/db/repositories'

function createTestSql(): { db: DatabaseSync; sql: SqlExecutor } {
  const db = new DatabaseSync(':memory:')
  db.exec(readFileSync(resolve(process.cwd(), 'migrations/0001_initial.sql'), 'utf8'))
  db.exec(readFileSync(resolve(process.cwd(), 'migrations/0007_connectors.sql'), 'utf8'))

  const sql: SqlExecutor = {
    async query<T extends Record<string, unknown>>(
      query: string,
      params: readonly SqlParam[] = [],
    ) {
      const stmt = db.prepare(query)
      return stmt.all(...(params as Array<string | number | null>)) as T[]
    },
    async execute(query: string, params: readonly SqlParam[] = []) {
      const stmt = db.prepare(query)
      const info = stmt.run(...(params as Array<string | number | null>))
      return { changes: Number(info.changes) }
    },
  }
  return { db, sql }
}

class StubMcpClient extends AgoraMcpClient {
  override async listTools(target: McpTransportTarget): Promise<ConnectorToolDefinition[]> {
    return [
      {
        connectorId: target.connectorId,
        connectorName: target.connectorName,
        id: `${target.connectorId.replace(/[^a-z0-9]/gi, '_')}__search`,
        name: 'search',
        description: `Search via ${target.connectorName}`,
        inputSchema: { type: 'object', properties: { q: { type: 'string' } } },
      },
    ]
  }

  override async listToolsWithBudget(target: McpTransportTarget) {
    const tools = await this.listTools(target)
    return { tools, available: true }
  }

  override async callTool(
    target: McpTransportTarget,
    toolName: string,
    args: Record<string, unknown>,
  ): Promise<McpCallResult> {
    return {
      isError: false,
      content: [
        { type: 'text', text: `${target.connectorName}:${toolName}:${JSON.stringify(args)}` },
      ],
    }
  }
}

describe('010 MCP Connectors', () => {
  it('exposes the exact 3 curated builtin whitelist connectors (Context7, Tavily, DeepWiki)', () => {
    const ids = listBuiltinConnectors().map((c) => c.id)
    expect(ids).toEqual(['context7', 'tavily', 'deepwiki'])
  })

  it('validates Streamable HTTP URLs, blocks SSRF/private IPs & forbidden headers, and parses mcpServers JSON', () => {
    expect(validateCustomServerUrl('https://mcp.example.com/v1')).toBe('https://mcp.example.com/v1')
    expect(() => validateCustomServerUrl('http://localhost:8080/mcp')).toThrow(
      ConnectorValidationError,
    )
    expect(() => validateCustomServerUrl('http://127.0.0.1/mcp')).toThrow(ConnectorValidationError)
    expect(() => validateCustomServerUrl('http://169.254.169.254/latest')).toThrow(
      ConnectorValidationError,
    )
    expect(() => validateCustomServerUrl('http://192.168.1.10/mcp')).toThrow(
      ConnectorValidationError,
    )
    expect(() => validateCustomHeaders({ Host: 'evil.com' })).toThrow(ConnectorValidationError)

    const parsed = parseMcpServersImportJson(
      JSON.stringify({
        mcpServers: {
          docs: { url: 'https://mcp.deepwiki.com/mcp' },
          privateApi: {
            url: 'https://api.example.com/mcp',
            headers: { Authorization: 'Bearer tok-123' },
          },
        },
      }),
    )
    expect(parsed).toHaveLength(2)
    expect(parsed[0]?.authType).toBe('none')
    expect(parsed[1]?.authType).toBe('headers')

    expect(() =>
      parseMcpServersImportJson(
        JSON.stringify({ mcpServers: { local: { command: 'npx', args: [] } } }),
      ),
    ).toThrow(/stdio/)
    expect(() =>
      parseMcpServersImportJson(
        JSON.stringify({ mcpServers: { old: { type: 'sse', url: 'https://example.com/sse' } } }),
      ),
    ).toThrow(/SSE/)
  })

  it('persists encrypted headers, enforces global/per-bot/shared scopes, and redacts secrets in listImportable', async () => {
    const { db, sql } = createTestSql()
    const agoraRepo = new AgoraRepository(sql)
    await agoraRepo.createBot({
      id: 'bot_a',
      ownerId: 'alice',
      name: 'Alice Bot A',
      handle: 'alice-a',
      avatarSeed: 'a',
      visibility: 'public',
    })
    await agoraRepo.createBot({
      id: 'bot_b',
      ownerId: 'alice',
      name: 'Alice Bot B',
      handle: 'alice-b',
      avatarSeed: 'b',
      visibility: 'private',
    })
    await agoraRepo.createBot({
      id: 'bot_bob',
      ownerId: 'bob',
      name: 'Bob Bot',
      handle: 'bob-bot',
      avatarSeed: 'bob',
      visibility: 'private',
    })

    const svc = new ConnectorsService({
      sql,
      masterSecret: 'test-master-secret-32-chars-long!!',
      env: { tavilyApiKey: 'tvly-test-key' },
      mcpClient: new StubMcpClient(),
    })

    // Built-in Tavily auto-connects when TAVILY_API_KEY is configured
    const initial = await svc.list('alice')
    expect(initial.find((c) => c.id === 'tavily')?.connected).toBe(true)
    expect(initial.find((c) => c.id === 'deepwiki')?.connected).toBe(false)

    // Connect DeepWiki built-in
    const connectedDeepWiki = await svc.connect('alice', 'deepwiki')
    expect(connectedDeepWiki.connected).toBe(true)

    // Create bot-shared custom connector on bot_a with secret + non-secret headers
    const custom = await svc.createCustom('alice', {
      name: 'Research MCP',
      serverUrl: 'https://research.example.com/mcp',
      authType: 'headers',
      headers: {
        Authorization: 'Bearer super-secret-token',
        'X-Workspace': 'ai-lab',
      },
      scope: 'bot_shared',
      botIds: ['bot_a'],
    })
    expect(custom.connected).toBe(true)
    expect(custom.scope).toBe('bot_shared')

    // Raw DB row must NOT contain plaintext secret
    const rawRow = db
      .prepare('SELECT encrypted_headers FROM user_connectors WHERE id = ?')
      .get(custom.id) as { encrypted_headers: string }
    expect(rawRow.encrypted_headers).toMatch(/^v1:/)
    expect(rawRow.encrypted_headers).not.toContain('super-secret-token')

    // bot_a sees Research MCP + DeepWiki + Tavily; bot_b does NOT see Research MCP yet
    const discA = await svc.discoverForBot('alice', 'bot_a')
    expect(discA.connectors.map((c) => c.name)).toContain('Research MCP')
    expect(discA.connectors.map((c) => c.name)).toContain('DeepWiki')

    const discB = await svc.discoverForBot('alice', 'bot_b')
    expect(discB.connectors.map((c) => c.name)).not.toContain('Research MCP')
    expect(discB.connectors.map((c) => c.name)).toContain('DeepWiki')

    // Bob can see Alice's shared connector on public bot_a in listImportable, WITHOUT Alice's secret value
    const bobImportable = await svc.listImportable('bob', 'bot_bob')
    expect(bobImportable).toHaveLength(1)
    const sharedItem = bobImportable[0]!.connectors[0]!
    expect(sharedItem.name).toBe('Research MCP')
    expect(sharedItem.headers).toEqual([
      { name: 'Authorization', secret: true },
      { name: 'X-Workspace', secret: false, value: 'ai-lab' },
    ])

    // Alice can enable her own connector directly on bot_b
    await svc.setBotBinding('alice', custom.id, 'bot_b', true)
    const discBAfter = await svc.discoverForBot('alice', 'bot_b')
    expect(discBAfter.connectors.map((c) => c.name)).toContain('Research MCP')

    // Batch import JSON
    const batch = await svc.importCustomJson('alice', {
      json: JSON.stringify({
        mcpServers: {
          'Batch One': { url: 'https://one.example.com/mcp' },
          'Batch Two': { url: 'https://two.example.com/mcp' },
        },
      }),
      scope: 'global',
    })
    expect(batch.importedCount).toBe(2)
    expect(batch.failedCount).toBe(0)
  })

  it('hot-replaces connector tools on pi-durable Registry and renders authoritative status prompt', async () => {
    const registry = createRegistry()
    const manager = new ConnectorExtensionManager(registry, {
      discover: async () => ({
        tools: [
          {
            connectorId: 'deepwiki',
            connectorName: 'DeepWiki',
            id: 'deepwiki__ask',
            name: 'ask',
            description: 'Ask public repo docs',
            inputSchema: { type: 'object', properties: {} },
          },
        ],
        connectors: [
          { id: 'deepwiki', name: 'DeepWiki', available: true, toolCount: 1 },
          { id: 'context7', name: 'Context7', available: false, toolCount: 0 },
        ],
      }),
      callTool: async () => ({ isError: false, content: [{ type: 'text', text: 'ok' }] }),
    })

    await manager.refresh()
    const snap = registry.snapshot()
    const ext = snap.extension(CONNECTOR_EXTENSION_NAME)
    expect(ext?.tools?.map((t) => t.name)).toEqual(['deepwiki__ask'])

    const status = renderConnectorStatus([
      { id: 'deepwiki', name: 'DeepWiki', available: true, toolCount: 1 },
      { id: 'context7', name: 'Context7', available: false, toolCount: 0 },
    ])
    expect(status).toContain('【已接入的连接器】')
    expect(status).toContain('DeepWiki：可用，1 个工具')
    expect(status).toContain('Context7：已接入，但这次没连上服务')
  })
})
