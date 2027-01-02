import type { SqlExecutor, SqlParam } from '../src/core/db/types'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import {
  AgoraMcpClient,
  ConnectorRuntime,
  ConnectorsService,
  ConnectorValidationError,
  DEFAULT_DISCOVER_BUDGET_MS,
  DEFAULT_FAILURE_COOLDOWN_MS,
  DISCOVERY_FRESH_MS,
  DISCOVERY_STALE_MS,
  McpGatewayError,
  type ConnectorToolDefinition,
  type McpTransportTarget,
} from '../src/core/connectors'
import { AgoraRepository } from '../src/core/db/repositories'
import {
  createDisconnectGraceCoordinator,
  createPendingSubmissionTracker,
  DISCONNECT_GRACE_MS,
  getReconnectDelayMs,
  SUBMISSION_GRACE_MS,
  SUBMISSION_RETRY_AFTER_MS,
} from '../src/web/utils/conversationResilience'

function makeTarget(id = 'conn_1', scope = 'custom:alice'): McpTransportTarget {
  return {
    connectorId: id,
    connectorName: `Connector ${id}`,
    serverUrl: `https://${id}.example.com/mcp`,
    cacheScope: scope,
  }
}

function makeTool(target: McpTransportTarget, name = 'search'): ConnectorToolDefinition {
  return {
    connectorId: target.connectorId,
    connectorName: target.connectorName,
    id: `${target.connectorId}__${name}`,
    name,
    description: `Tool ${name}`,
    inputSchema: { type: 'object', properties: {} },
  }
}

class ControllableMcpClient extends AgoraMcpClient {
  calls = 0
  handler: (target: McpTransportTarget, callIndex: number) => Promise<ConnectorToolDefinition[]>

  constructor(
    handler: (target: McpTransportTarget, callIndex: number) => Promise<ConnectorToolDefinition[]>,
  ) {
    super()
    this.handler = handler
  }

  protected override async discoverTools(
    target: McpTransportTarget,
  ): Promise<ConnectorToolDefinition[]> {
    this.calls += 1
    return this.handler(target, this.calls)
  }
}

function createTestSql(): { db: DatabaseSync; sql: SqlExecutor } {
  const db = new DatabaseSync(':memory:')
  db.exec(readFileSync(resolve(process.cwd(), 'migrations/0001_initial.sql'), 'utf8'))
  db.exec(readFileSync(resolve(process.cwd(), 'migrations/0007_connectors.sql'), 'utf8'))
  const sql: SqlExecutor = {
    async query<T extends Record<string, unknown>>(
      query: string,
      params: readonly SqlParam[] = [],
    ) {
      return db.prepare(query).all(...(params as Array<string | number | null>)) as T[]
    },
    async execute(query: string, params: readonly SqlParam[] = []) {
      const info = db.prepare(query).run(...(params as Array<string | number | null>))
      return { changes: Number(info.changes) }
    },
  }
  return { db, sql }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('AgoraMcpClient SWR cache', () => {
  it('uses 60s fresh window and 30m stale window', () => {
    expect(DISCOVERY_FRESH_MS).toBe(60_000)
    expect(DISCOVERY_STALE_MS).toBe(1_800_000)
  })

  it('serves fresh cache hits without refetching and stale hits immediately with deduplicated background refresh', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2027-01-01T00:00:00Z'))

    let resolveRefresh!: (tools: ConnectorToolDefinition[]) => void
    const target = makeTarget('swr')
    const client = new ControllableMcpClient((t, call) => {
      if (call === 1) return Promise.resolve([makeTool(t, 'v1')])
      if (call === 2) {
        return new Promise((resolve) => {
          resolveRefresh = resolve
        })
      }
      return Promise.resolve([makeTool(t, 'v3')])
    })

    // Cold fetch
    const first = await client.listTools(target)
    expect(first.map((t) => t.name)).toEqual(['v1'])
    expect(client.calls).toBe(1)

    // Fresh hit within 60s
    await vi.advanceTimersByTimeAsync(30_000)
    const fresh = await client.listTools(target)
    expect(fresh.map((t) => t.name)).toEqual(['v1'])
    expect(client.calls).toBe(1)

    // Enter stale window (60s..30m): returns v1 in 0ms and starts ONE background refresh
    await vi.advanceTimersByTimeAsync(40_000)
    const stale1 = await client.listTools(target)
    const stale2 = await client.listTools(target)
    expect(stale1.map((t) => t.name)).toEqual(['v1'])
    expect(stale2.map((t) => t.name)).toEqual(['v1'])
    expect(client.calls).toBe(2)

    // Resolve background refresh -> cache updated to v2
    resolveRefresh([makeTool(target, 'v2')])
    await Promise.resolve()
    await Promise.resolve()

    const refreshed = await client.listTools(target)
    expect(refreshed.map((t) => t.name)).toEqual(['v2'])
    expect(client.calls).toBe(2)

    // Beyond 30m stale window -> awaits fresh fetch (v3)
    await vi.advanceTimersByTimeAsync(DISCOVERY_STALE_MS + 1_000)
    const expired = await client.listTools(target)
    expect(expired.map((t) => t.name)).toEqual(['v3'])
    expect(client.calls).toBe(3)
  })

  it('rejects cold-cache initial failure and allows immediate retry', async () => {
    const target = makeTarget('cold-fail')
    const client = new ControllableMcpClient((t, call) => {
      if (call === 1) return Promise.reject(new McpGatewayError('ECONNRESET'))
      return Promise.resolve([makeTool(t, 'recovered')])
    })

    await expect(client.listTools(target)).rejects.toThrow('ECONNRESET')
    expect(client.calls).toBe(1)

    const retry = await client.listTools(target)
    expect(retry.map((t) => t.name)).toEqual(['recovered'])
    expect(client.calls).toBe(2)
  })

  it('keeps stale cache intact when background refresh fails and clears cache + notifies on invalidate', async () => {
    vi.useFakeTimers()
    const target = makeTarget('bg-fail')
    const client = new ControllableMcpClient((t, call) => {
      if (call === 1) return Promise.resolve([makeTool(t, 'stable')])
      if (call === 2) return Promise.reject(new McpGatewayError('temporary 503'))
      return Promise.resolve([makeTool(t, 'after-invalidate')])
    })

    const invalidated: Array<{ id: string; scope?: string }> = []
    client.onInvalidate((id, scope) => invalidated.push({ id, scope }))

    expect((await client.listTools(target)).map((t) => t.name)).toEqual(['stable'])

    // Stale hit triggers failing background refresh
    await vi.advanceTimersByTimeAsync(DISCOVERY_FRESH_MS + 1_000)
    expect((await client.listTools(target)).map((t) => t.name)).toEqual(['stable'])
    await Promise.resolve()
    await Promise.resolve()

    // Still returns stale tools
    expect((await client.listTools(target)).map((t) => t.name)).toEqual(['stable'])

    // Explicit invalidation clears cache and fires listener
    client.invalidate(target.connectorId, target.cacheScope)
    expect(invalidated).toEqual([{ id: target.connectorId, scope: target.cacheScope }])

    expect((await client.listTools(target)).map((t) => t.name)).toEqual(['after-invalidate'])
    expect(client.calls).toBe(3)
  })
})

describe('ConnectorRuntime 1.2s discovery budget and 30s failure cooldown', () => {
  it('uses 1200ms budget and 30000ms cooldown defaults', () => {
    expect(DEFAULT_DISCOVER_BUDGET_MS).toBe(1_200)
    expect(DEFAULT_FAILURE_COOLDOWN_MS).toBe(30_000)
  })

  it('caps slow discovery at 1.2s, cools down for 30s, and resets cooldown immediately on invalidateDiscovery', async () => {
    vi.useFakeTimers()
    const { sql } = createTestSql()
    const svc = new ConnectorsService({ sql, masterSecret: 'test-secret-key-32-chars-long!!' })

    const slowTarget = makeTarget('slow')
    const fastTarget = makeTarget('fast')
    let slowAttempts = 0
    const mcp = new ControllableMcpClient((t) => {
      if (t.connectorId === 'slow') {
        slowAttempts += 1
        if (slowAttempts === 1) {
          return new Promise(() => {
            // Never resolves within budget
          })
        }
        return Promise.resolve([makeTool(t, 'fast-now')])
      }
      return Promise.resolve([makeTool(t, 'ok')])
    })

    const runtime = new ConnectorRuntime(svc.repo, mcp, {})

    // Slow connector times out at 1200ms while fast connector succeeds immediately
    const slowPromise = runtime.discoverWithBudget(slowTarget)
    const fastResult = await runtime.discoverWithBudget(fastTarget)
    expect(fastResult.available).toBe(true)
    expect(fastResult.tools).toHaveLength(1)

    await vi.advanceTimersByTimeAsync(1_200)
    const slowResult = await slowPromise
    expect(slowResult.available).toBe(false)
    expect(slowResult.tools).toEqual([])
    expect(slowAttempts).toBe(1)

    // Subsequent call within 30s hits cooldown (0ms, no new attempt)
    await vi.advanceTimersByTimeAsync(10_000)
    const cooled = await runtime.discoverWithBudget(slowTarget)
    expect(cooled.available).toBe(false)
    expect(slowAttempts).toBe(1)

    // invalidateDiscovery clears cooldown immediately
    runtime.invalidateDiscovery(slowTarget.connectorId)
    const recovered = await runtime.discoverWithBudget(slowTarget)
    expect(recovered.available).toBe(true)
    expect(recovered.tools.map((t) => t.name)).toEqual(['fast-now'])
    expect(slowAttempts).toBe(2)
  })

  it('expires failure cooldown after 30s and skips cooldown for local validation errors', async () => {
    vi.useFakeTimers()
    const { sql } = createTestSql()
    const svc = new ConnectorsService({ sql, masterSecret: 'test-secret-key-32-chars-long!!' })

    let attempts = 0
    const mcp = new ControllableMcpClient((t) => {
      attempts += 1
      if (attempts === 1) return Promise.reject(new ConnectorValidationError('missing config'))
      if (attempts === 2) return Promise.reject(new McpGatewayError('502 Bad Gateway'))
      return Promise.resolve([makeTool(t, 'healthy')])
    })

    const runtime = new ConnectorRuntime(svc.repo, mcp, {})
    const target = makeTarget('flaky')

    // Local validation error does NOT enter cooldown
    expect((await runtime.discoverWithBudget(target)).available).toBe(false)
    expect(attempts).toBe(1)

    // Immediate retry hits gateway error and enters 30s cooldown
    expect((await runtime.discoverWithBudget(target)).available).toBe(false)
    expect(attempts).toBe(2)

    // Still cooled down at +29s
    await vi.advanceTimersByTimeAsync(29_000)
    expect((await runtime.discoverWithBudget(target)).available).toBe(false)
    expect(attempts).toBe(2)

    // Cooldown expired after 30s -> retries and succeeds
    await vi.advanceTimersByTimeAsync(1_500)
    const ok = await runtime.discoverWithBudget(target)
    expect(ok.available).toBe(true)
    expect(ok.tools.map((t) => t.name)).toEqual(['healthy'])
    expect(attempts).toBe(3)
  })

  it('invalidates discovery cache before probing in updateCustom and on connect/toggle/delete', async () => {
    const { sql } = createTestSql()
    const agoraRepo = new AgoraRepository(sql)
    await agoraRepo.createBot({
      id: 'bot_1',
      ownerId: 'alice',
      name: 'Bot One',
      handle: 'bot-one',
      avatarSeed: '1',
      visibility: 'private',
    })

    const mcp = new ControllableMcpClient((t) => Promise.resolve([makeTool(t, 'tool')]))
    const invalidateSpy = vi.spyOn(mcp, 'invalidate')

    const svc = new ConnectorsService({
      sql,
      masterSecret: 'test-secret-key-32-chars-long!!',
      mcpClient: mcp,
    })

    const created = await svc.createCustom('alice', {
      name: 'Alpha',
      serverUrl: 'https://alpha.example.com/mcp',
      authType: 'none',
      scope: 'bots',
      botIds: ['bot_1'],
    })

    invalidateSpy.mockClear()
    await svc.updateCustom('alice', created.id, {
      serverUrl: 'https://alpha-v2.example.com/mcp',
    })
    expect(invalidateSpy).toHaveBeenCalledWith(created.id, 'custom:alice')

    invalidateSpy.mockClear()
    await svc.setBotBinding('alice', created.id, 'bot_1', false)
    expect(invalidateSpy).toHaveBeenCalledWith(created.id, undefined)

    invalidateSpy.mockClear()
    await svc.connect('alice', created.id)
    expect(invalidateSpy).toHaveBeenCalledWith(created.id, 'custom:alice')

    invalidateSpy.mockClear()
    await svc.deleteCustom('alice', created.id)
    expect(invalidateSpy).toHaveBeenCalledWith(created.id, undefined)
  })
})

describe('conversationResilience', () => {
  it('uses 250ms fast first reconnect then 1s/2s/3s backoff', () => {
    expect(getReconnectDelayMs(0)).toBe(250)
    expect(getReconnectDelayMs(1)).toBe(1_000)
    expect(getReconnectDelayMs(2)).toBe(2_000)
    expect(getReconnectDelayMs(3)).toBe(3_000)
    expect(getReconnectDelayMs(8)).toBe(3_000)
  })

  it('silently cancels disconnect notice during 2.5s grace and shows/clears only after expiry', async () => {
    vi.useFakeTimers()
    expect(DISCONNECT_GRACE_MS).toBe(2_500)
    const onShowNotice = vi.fn()
    const onClearNotice = vi.fn()
    const grace = createDisconnectGraceCoordinator({ onShowNotice, onClearNotice })

    // Brief disconnect recovers silently within 2.5s
    grace.schedule()
    await vi.advanceTimersByTimeAsync(1_000)
    grace.schedule() // idempotent
    expect(onShowNotice).not.toHaveBeenCalled()
    grace.recover()
    await vi.advanceTimersByTimeAsync(2_000)
    expect(onShowNotice).not.toHaveBeenCalled()
    expect(onClearNotice).not.toHaveBeenCalled()
    expect(grace.isNoticeVisible()).toBe(false)

    // Prolonged disconnect expires grace and shows notice
    grace.schedule()
    await vi.advanceTimersByTimeAsync(2_499)
    expect(onShowNotice).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(onShowNotice).toHaveBeenCalledTimes(1)
    expect(grace.isNoticeVisible()).toBe(true)

    // Recovery clears visible notice
    grace.recover()
    expect(onClearNotice).toHaveBeenCalledTimes(1)
    expect(grace.isNoticeVisible()).toBe(false)
  })

  it('retries once idempotently at 1000ms with same clientMessageId and fails only after 2500ms grace', async () => {
    vi.useFakeTimers()
    expect(SUBMISSION_RETRY_AFTER_MS).toBe(1_000)
    expect(SUBMISSION_GRACE_MS).toBe(2_500)

    const onRetry = vi.fn()
    const onFail = vi.fn()
    const tracker = createPendingSubmissionTracker({ onRetry, onFail })

    tracker.track({
      clientMessageId: 'cid-1',
      botId: 'bot-1',
      text: 'hello',
      optimisticUserMsgId: 'opt-u-1',
      optimisticBotMsgId: 'opt-b-1',
      baselineMessageIds: new Set(['old-1']),
    })

    expect(tracker.hasPending('bot-1')).toBe(true)

    await vi.advanceTimersByTimeAsync(999)
    expect(onRetry).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(onRetry.mock.calls[0]?.[0]?.clientMessageId).toBe('cid-1')
    expect(onFail).not.toHaveBeenCalled()

    // Still waiting until 2500ms grace expires
    await vi.advanceTimersByTimeAsync(1_499)
    expect(onFail).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(onFail).toHaveBeenCalledTimes(1)
    expect(onFail.mock.calls[0]?.[0]?.clientMessageId).toBe('cid-1')
    expect(tracker.hasPending('bot-1')).toBe(false)
  })

  it('reconciles pending submission on snapshot echo (by clientMessageId or content+images) without retry or error', async () => {
    vi.useFakeTimers()
    const onRetry = vi.fn()
    const onFail = vi.fn()
    const tracker = createPendingSubmissionTracker({ onRetry, onFail })

    tracker.track({
      clientMessageId: 'cid-img',
      botId: 'bot-1',
      text: '',
      images: [{ url: '/api/media/img-1.png' }],
      optimisticUserMsgId: 'opt-u-img',
      optimisticBotMsgId: 'opt-b-img',
      baselineMessageIds: new Set(['baseline-img']),
    })

    // Baseline message with identical empty text & image must NOT falsely reconcile
    expect(
      tracker.reconcileSnapshot('bot-1', [
        {
          id: 'baseline-img',
          role: 'user',
          content: '',
          images: [{ url: '/api/media/old.png' }],
          createdAt: Date.now() - 10_000,
        },
      ]),
    ).toEqual([])

    // Real echoed message arriving at 400ms reconciles cleanly
    await vi.advanceTimersByTimeAsync(400)
    const settled = tracker.reconcileSnapshot('bot-1', [
      {
        id: 'server-msg-2',
        role: 'user',
        content: '',
        clientMessageId: 'cid-img',
        images: [{ url: '/api/media/img-1.png' }],
        createdAt: Date.now(),
      },
    ])
    expect(settled).toEqual(['cid-img'])

    await vi.advanceTimersByTimeAsync(3_000)
    expect(onRetry).not.toHaveBeenCalled()
    expect(onFail).not.toHaveBeenCalled()
  })

  it('reconciles pending submission when bot reply arrives or explicit ack lands', async () => {
    vi.useFakeTimers()
    const onRetry = vi.fn()
    const onFail = vi.fn()
    const tracker = createPendingSubmissionTracker({ onRetry, onFail })

    tracker.track({
      clientMessageId: 'cid-ack',
      botId: 'bot-1',
      text: 'ping',
      optimisticUserMsgId: 'opt-u-ack',
      optimisticBotMsgId: 'opt-b-ack',
      baselineMessageIds: new Set(),
    })

    expect(tracker.acknowledge('cid-ack')).toBe(true)
    expect(tracker.hasPending('bot-1')).toBe(false)

    tracker.track({
      clientMessageId: 'cid-reply',
      botId: 'bot-2',
      text: 'hi',
      optimisticUserMsgId: 'opt-u-reply',
      optimisticBotMsgId: 'opt-b-reply',
      baselineMessageIds: new Set(),
    })

    expect(tracker.reconcileBotReply('bot-2')).toEqual(['cid-reply'])

    await vi.advanceTimersByTimeAsync(3_000)
    expect(onRetry).not.toHaveBeenCalled()
    expect(onFail).not.toHaveBeenCalled()
  })
})
