import type {
  Conversation,
  Harness,
  InputEntry,
  ModelRef,
  TaskId,
  Wake,
} from '@earendil-works/pi-durable'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { DurableObject } from 'cloudflare:workers'
import { clientWsMessageSchema, type ServerWsMessage, type SimpleChatMessage } from '../core/actor'
import { AgoraRepository } from '../core/db/repositories'
import { SqliteBackgroundTaskStore } from './bot-do/bg-task-store'
import { runPostCommentReply } from './bot-do/comment-reply'
import { computeNextAlarmTarget, resolveModelConfig } from './bot-do/config'
import { openBotHarness } from './bot-do/harness'
import { loadSimpleHistoryPage, type LoadSimpleHistoryPageOptions } from './bot-do/history'
import { executeDueSchedules } from './bot-do/schedules'
import { prepareChatUserSubmission, runSubmissionStream } from './bot-do/stream-runner'
import {
  BOOTSTRAP_MARKER,
  OWNER_USER_ID,
  type ActiveRunState,
  type BotActorEnv,
} from './bot-do/types'
import { createD1Executor } from './d1-executor'

export type { BotActorEnv } from './bot-do/types'

/**
 * Per-bot SQLite-backed Durable Object running `@earendil-works/pi-durable` + `@earendil-works/pi-ai`
 * with Hibernating WebSockets and idempotent DO Alarm scheduling.
 */
export class BotDurableObject extends DurableObject<BotActorEnv> {
  #botId: string | null = null
  #harness: Harness | null = null
  #initPromise: Promise<Harness> | null = null
  #configFingerprint: string | null = null
  #defaultModel: ModelRef | null = null
  #hasConfiguredProvider = false
  #refreshConnectors: (() => Promise<void>) | null = null
  #quotedPostByConv = new Map<string, string>()
  #wakeTimer: ReturnType<typeof setTimeout> | null = null
  #activeRun: ActiveRunState | null = null
  #bootstrapped = false
  #replyingPosts = new Set<string>()
  #dispatchedSubmissions = new Set<string>()
  #bgTaskStore: SqliteBackgroundTaskStore

  constructor(ctx: DurableObjectState, env: BotActorEnv) {
    super(ctx, env)
    this.#ensureAuxTables()
    this.#bgTaskStore = new SqliteBackgroundTaskStore(this.ctx.storage.sql)
  }

  #ensureAuxTables(): void {
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS agora_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS agora_conv_meta (
        conversation_id TEXT PRIMARY KEY,
        episode_seen_seq INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS agora_alarm_runs (
        run_key TEXT PRIMARY KEY,
        executed_at INTEGER NOT NULL
      );
    `)
    const row = this.ctx.storage.sql
      .exec<{ value: string }>(`SELECT value FROM agora_meta WHERE key = 'bot_id'`)
      .toArray()[0]
    if (row?.value) {
      this.#botId = row.value
    }
  }

  #persistBotId(botId: string): void {
    if (this.#botId === botId) return
    this.#botId = botId
    this.ctx.storage.sql.exec(
      `INSERT INTO agora_meta (key, value) VALUES ('bot_id', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      botId,
    )
  }

  async #armAlarm(wake?: Wake): Promise<void> {
    const target = await computeNextAlarmTarget(this.env, this.#botId, wake)
    if (target === null) {
      await this.ctx.storage.deleteAlarm()
      return
    }
    await this.ctx.storage.setAlarm(target)
  }

  #broadcast(msg: ServerWsMessage, conversationId?: string): void {
    const payload = JSON.stringify(msg)
    const sockets = conversationId
      ? this.ctx.getWebSockets(conversationId)
      : this.ctx.getWebSockets()
    for (const ws of sockets) {
      try {
        ws.send(payload)
      } catch {
        // Ignore already-closed sockets
      }
    }
  }

  async #ensureHarness(botId: string, forceRefresh = false): Promise<Harness> {
    this.#persistBotId(botId)
    const resolved = await resolveModelConfig(this.env, botId)

    if (this.#harness && !forceRefresh && this.#configFingerprint === resolved.fingerprint) {
      return this.#harness
    }

    if (this.#harness && (forceRefresh || this.#configFingerprint !== resolved.fingerprint)) {
      try {
        await this.#harness.close(BACKGROUND_CONTEXT)
      } catch {
        // Best-effort close before reopening with updated model/credentials
      }
      this.#harness = null
      this.#initPromise = null
      this.#defaultModel = null
      this.#hasConfiguredProvider = false
    }

    if (this.#initPromise) return this.#initPromise

    this.#initPromise = (async () => {
      const onWake = (wake: Wake) => {
        if (this.#wakeTimer) {
          clearTimeout(this.#wakeTimer)
          this.#wakeTimer = null
        }
        if (wake.at !== undefined && wake.at !== null) {
          const delay = Math.max(50, wake.at - Date.now())
          if (delay <= 30_000) {
            this.#wakeTimer = setTimeout(() => {
              this.#wakeTimer = null
              this.#harness?.resume()
            }, delay)
          }
        }
        void this.#armAlarm(wake).catch(() => {
          // Best-effort alarm update
        })
      }

      const { harness, defaultModel, hasConfiguredProvider, refreshConnectors } =
        await openBotHarness({
          storage: this.ctx.storage,
          env: this.env,
          botId,
          resolved,
          bgTaskStore: this.#bgTaskStore,
          requestCancelTask: (taskId) => this.#cancelBackgroundTask(botId, taskId),
          onTaskScheduled: async () => {
            await this.#armAlarm({ ...this.#harness?.wake(), active: true })
            this.#harness?.resume()
          },
          getQuotedPostContext: (convId) => this.#quotedPostByConv.get(convId),
          broadcast: (msg, convId) => this.#broadcast(msg, convId),
          onScheduleChanged: async () => {
            await this.#armAlarm(this.#harness?.wake())
          },
          onWake,
        })

      this.#defaultModel = defaultModel
      this.#hasConfiguredProvider = hasConfiguredProvider
      this.#refreshConnectors = refreshConnectors
      this.#configFingerprint = resolved.fingerprint
      this.#harness = harness
      await this.#armAlarm(harness.wake())
      harness.resume()
      return harness
    })()

    return this.#initPromise
  }

  async #getPrimaryConversation(botId: string): Promise<Conversation> {
    const harness = await this.#ensureHarness(botId)
    return harness.root(BACKGROUND_CONTEXT)
  }

  async #loadSimpleHistoryPage(botId: string, options: LoadSimpleHistoryPageOptions = {}) {
    const conv = await this.#getPrimaryConversation(botId)
    return loadSimpleHistoryPage(conv, { ...options, botId })
  }

  async bootstrapGreeting(botId: string): Promise<void> {
    if (this.#bootstrapped || this.#activeRun) return
    const harness = await this.#ensureHarness(botId)
    if (!this.#hasConfiguredProvider) return

    const conv = await harness.root(BACKGROUND_CONTEXT)
    const page = await conv.entries({ order: 'descending' }, 5, undefined, BACKGROUND_CONTEXT)
    if (page.items.length > 0) {
      this.#bootstrapped = true
      return
    }

    this.#bootstrapped = true
    let botName = 'Agora Bot'
    if (this.env.DB) {
      const repo = new AgoraRepository(createD1Executor(this.env.DB))
      const bot = await repo.getBotById(botId)
      if (bot?.name) botName = bot.name
    }

    const prompt = [
      BOOTSTRAP_MARKER,
      `你刚刚作为「${botName}」被创建，这是你与用户的第一句开场白。`,
      '请根据你的名字与定位，用 1–2 句自然、简短、有性格但不油腻的中文主动打个招呼，并顺口问一下用户想关注的具体方向、信源或更新频率。不要提及系统提示、工具或任何技术细节。',
    ].join('\n')

    const submission = await conv.submit(
      {
        type: 'input',
        content: prompt,
        requestId: `bootstrap_${botId}`,
      },
      BACKGROUND_CONTEXT,
    )
    this.#runSubmissionInBackground(botId, 'primary', harness, conv, submission, '')
  }

  #runSubmissionInBackground(
    botId: string,
    conversationId: string,
    harness: Harness,
    conv: Conversation,
    submission: Awaited<ReturnType<Conversation['submit']>>,
    userPromptSummary: string,
    clientMessageId?: string,
  ): void {
    const pendingMessageId = `msg_${String(submission.id)}`
    const startedAt = Date.now()
    this.#activeRun = {
      conversationId,
      messageId: pendingMessageId,
      partialText: '',
      startedAt,
    }

    const runPromise = runSubmissionStream({
      env: this.env,
      botId,
      conversationId,
      pendingMessageId,
      clientMessageId,
      harness,
      conv,
      submission,
      userPromptSummary,
      onPartialText: (text) => {
        if (this.#activeRun) this.#activeRun.partialText = text
      },
      onFinally: () => {
        this.#activeRun = null
      },
      broadcast: (msg, convId) => this.#broadcast(msg, convId),
      armAlarm: (wake) => this.#armAlarm(wake),
    })

    this.ctx.waitUntil(runPromise)
  }

  async ping(botId: string): Promise<{ ok: true; botId: string; storageReady: boolean }> {
    this.#persistBotId(botId)
    const cursor = this.ctx.storage.sql.exec<{ value: number }>('SELECT 1 AS value')
    const row = cursor.one()
    return {
      ok: true,
      botId,
      storageReady: row.value === 1,
    }
  }

  async #cancelBackgroundTask(
    botId: string,
    taskId: string,
  ): Promise<'marked' | 'terminal' | 'not_found'> {
    const parsedId = Number(taskId)
    if (!Number.isSafeInteger(parsedId) || parsedId <= 0) return 'not_found'
    if (!this.#bgTaskStore.get(taskId)) return 'not_found'
    const harness = await this.#ensureHarness(botId)
    const result = await harness.abortTask(parsedId as TaskId, BACKGROUND_CONTEXT)
    harness.resume()
    await this.#armAlarm(harness.wake())
    return result
  }

  async getRecentHistory(botId: string, limit = 50) {
    this.#persistBotId(botId)
    const page = await this.#loadSimpleHistoryPage(botId, { limit })
    const tasks = this.#bgTaskStore.collectForHistory(page.messages, true)
    return { ...page, tasks }
  }

  async isReplyingToPost(postId: string): Promise<boolean> {
    return this.#replyingPosts.has(postId)
  }

  async replyToPostComment(botId: string, postId: string, commentId: string): Promise<void> {
    if (!this.env.DB) return
    this.#persistBotId(botId)
    this.#replyingPosts.add(postId)

    const runPromise = (async () => {
      try {
        const harness = await this.#ensureHarness(botId)
        if (!this.#hasConfiguredProvider || !this.#defaultModel) return

        await runPostCommentReply({
          env: this.env,
          botId,
          postId,
          commentId,
          harness,
          defaultModel: this.#defaultModel,
          broadcast: (msg, convId) => this.#broadcast(msg, convId),
        })
      } finally {
        this.#replyingPosts.delete(postId)
      }
    })()

    this.ctx.waitUntil(runPromise)
    await runPromise
  }

  async onScheduleChanged(botId: string): Promise<void> {
    this.#persistBotId(botId)
    await this.#armAlarm(this.#harness?.wake())
  }

  async onBotDeleted(_botId: string): Promise<void> {
    if (this.#harness) {
      await this.#harness.close(BACKGROUND_CONTEXT)
      this.#harness = null
      this.#initPromise = null
      this.#defaultModel = null
      this.#hasConfiguredProvider = false
    }
    await this.ctx.storage.deleteAlarm()
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const botId = url.searchParams.get('botId') ?? this.#botId ?? 'default'
    const conversationId = url.searchParams.get('conv') ?? 'primary'

    if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      this.#persistBotId(botId)
      const pair = new WebSocketPair()
      const [client, server] = Object.values(pair) as [WebSocket, WebSocket]
      this.ctx.acceptWebSocket(server, [conversationId, `bot:${botId}`])
      return new Response(null, { status: 101, webSocket: client })
    }

    if (url.pathname.endsWith('/history')) {
      const beforeEntryId = url.searchParams.get('beforeEntryId') ?? undefined
      const page = await this.#loadSimpleHistoryPage(botId, { beforeEntryId })
      const tasks = this.#bgTaskStore.collectForHistory(page.messages, !beforeEntryId)
      return Response.json({
        conversationId,
        messages: page.messages,
        tasks,
        hasMore: page.hasMore,
        nextBeforeEntryId: page.nextBeforeEntryId,
        foldedOlderCount: page.foldedOlderCount,
        foldedOlderHasMore: page.foldedOlderHasMore,
      })
    }

    return Response.json({ ok: true, botId })
  }

  override async webSocketMessage(ws: WebSocket, rawMessage: string | ArrayBuffer): Promise<void> {
    const rawText =
      typeof rawMessage === 'string' ? rawMessage : new TextDecoder().decode(rawMessage)
    let json: unknown
    try {
      json = JSON.parse(rawText)
    } catch {
      ws.send(JSON.stringify({ type: 'error', code: 'INVALID_JSON', message: 'Invalid JSON.' }))
      return
    }

    const parsed = clientWsMessageSchema.safeParse(json)
    if (!parsed.success) {
      ws.send(
        JSON.stringify({
          type: 'error',
          code: 'INVALID_PAYLOAD',
          message: parsed.error.issues.map((i) => i.message).join('; '),
        }),
      )
      return
    }

    const tags = this.ctx.getTags(ws)
    const botTag = tags.find((t) => t.startsWith('bot:'))
    const botId = botTag ? botTag.slice(4) : (this.#botId ?? 'default')
    const msg = parsed.data

    if (msg.type === 'ping') {
      ws.send(
        JSON.stringify({
          type: 'pong',
          ts: typeof msg.ts === 'number' && Number.isFinite(msg.ts) ? msg.ts : Date.now(),
        }),
      )
      return
    }

    if (msg.type === 'chat.history') {
      const isPrepend = Boolean(msg.beforeEntryId)
      const page = await this.#loadSimpleHistoryPage(botId, {
        beforeEntryId: msg.beforeEntryId,
        limit: msg.limit ?? (isPrepend ? 30 : 50),
      })
      if (!isPrepend && page.messages.length === 0 && !page.hasMore && !this.#activeRun) {
        await this.bootstrapGreeting(botId).catch(() => undefined)
      }
      const isRunning = Boolean(
        !isPrepend && this.#activeRun && this.#activeRun.conversationId === msg.conversationId,
      )
      const streamingMessage: SimpleChatMessage | undefined =
        isRunning && this.#activeRun?.partialText
          ? {
              id: this.#activeRun.messageId,
              role: 'bot',
              content: this.#activeRun.partialText,
              createdAt: this.#activeRun.startedAt,
            }
          : undefined
      const tasks = this.#bgTaskStore.collectForHistory(page.messages, !isPrepend)
      const reply: ServerWsMessage = {
        type: 'chat.history_page',
        conversationId: msg.conversationId,
        mode: isPrepend ? 'prepend' : 'initial',
        messages: page.messages,
        tasks,
        hasMore: page.hasMore,
        nextBeforeEntryId: page.nextBeforeEntryId,
        foldedOlderCount: page.foldedOlderCount,
        foldedOlderHasMore: page.foldedOlderHasMore,
        ...(isPrepend ? {} : { running: isRunning, streamingMessage }),
      }
      ws.send(JSON.stringify(reply))
      return
    }

    if (msg.type === 'task.cancel') {
      await this.#cancelBackgroundTask(botId, msg.taskId)
      return
    }

    if (msg.type === 'chat.stop') {
      const conv = await this.#getPrimaryConversation(botId)
      await conv.abort(BACKGROUND_CONTEXT)
      return
    }

    if (msg.type === 'chat.compact') {
      const harness = await this.#ensureHarness(botId)
      if (!this.#hasConfiguredProvider) {
        ws.send(
          JSON.stringify({
            type: 'error',
            code: 'MISSING_MODEL_CONFIG',
            message: '当前缺少模型 API Key 配置，请前往「个人设置」完成配置后再执行压缩。',
          }),
        )
        return
      }
      const conv = await harness.root(BACKGROUND_CONTEXT)
      await conv.compact(msg.instructions || undefined, BACKGROUND_CONTEXT)
      await this.#armAlarm({ ...harness.wake(), active: true })
      ws.send(
        JSON.stringify({
          type: 'chat.compacted',
          conversationId: msg.conversationId,
        }),
      )
      return
    }

    // chat.send
    if (msg.text.trim().length === 0 && (msg.images?.length ?? 0) === 0) {
      ws.send(
        JSON.stringify({
          type: 'error',
          code: 'INVALID_PAYLOAD',
          message: 'Message must include text or at least one image.',
        }),
      )
      return
    }

    const harness = await this.#ensureHarness(botId)
    if (!this.#hasConfiguredProvider) {
      ws.send(
        JSON.stringify({
          type: 'error',
          code: 'MISSING_MODEL_CONFIG',
          message: '当前缺少模型 API Key 配置，请前往「个人设置」完成配置后再对话。',
        }),
      )
      return
    }
    const conv = await harness.root(BACKGROUND_CONTEXT)

    if (msg.quotePostId && this.env.DB) {
      const repo = new AgoraRepository(createD1Executor(this.env.DB))
      const post = await repo.getPostById(msg.quotePostId, OWNER_USER_ID)
      if (post) {
        this.#quotedPostByConv.set(
          String(conv.id),
          `帖子正文：${post.content}\n来源：${post.sources.map((s) => `${s.title} (${s.url})`).join('; ') || '无'}`,
        )
      }
    } else {
      this.#quotedPostByConv.delete(String(conv.id))
    }

    await this.#refreshConnectors?.()
    await this.#armAlarm({ ...harness.wake(), active: true })
    const prepared = prepareChatUserSubmission({
      botId,
      text: msg.text,
      images: msg.images,
      clientMessageId: msg.clientMessageId,
      requestId: msg.requestId,
    })
    const submission = await conv.submit(
      {
        type: 'input',
        content: prepared.content,
        entry: prepared.entry as InputEntry,
        requestId: prepared.requestId,
      },
      BACKGROUND_CONTEXT,
    )
    const submissionKey = String(submission.id)
    const alreadyDispatched = this.#dispatchedSubmissions.has(submissionKey)
    if (!alreadyDispatched) {
      if (this.#dispatchedSubmissions.size >= 200) {
        const oldest = this.#dispatchedSubmissions.values().next().value
        if (oldest !== undefined) this.#dispatchedSubmissions.delete(oldest)
      }
      this.#dispatchedSubmissions.add(submissionKey)
    }

    this.#broadcast(
      {
        type: 'user_message',
        conversationId: msg.conversationId,
        messageId: submissionKey,
        clientMessageId: prepared.clientMessageId,
        content: prepared.text,
        images: prepared.images,
        createdAt: prepared.createdAt,
      },
      msg.conversationId,
    )
    try {
      ws.send(
        JSON.stringify({
          type: 'chat.ack',
          conversationId: msg.conversationId,
          requestId: msg.requestId,
        }),
      )
    } catch {
      // Ignore already-closed sockets; client reconciles on reconnect snapshot.
    }
    if (alreadyDispatched) return
    this.#runSubmissionInBackground(
      botId,
      msg.conversationId,
      harness,
      conv,
      submission,
      prepared.userPromptSummary,
      prepared.clientMessageId,
    )
  }

  override async alarm(): Promise<void> {
    if (!this.#botId) return
    const botId = this.#botId
    const harness = await this.#ensureHarness(botId)
    await this.#refreshConnectors?.()
    await this.#armAlarm({ ...harness.wake(), active: true })
    harness.resume()

    await executeDueSchedules({
      env: this.env,
      storageSql: this.ctx.storage.sql,
      botId,
      harness,
      defaultModel: this.#defaultModel,
      hasConfiguredProvider: this.#hasConfiguredProvider,
      broadcast: (msg, convId) => this.#broadcast(msg, convId),
    })

    await this.#armAlarm(harness.wake())
  }
}
