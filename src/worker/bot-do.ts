import type { Conversation, Harness, Wake } from '@earendil-works/pi-durable'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import {
  AssistantEntry,
  createRegistry,
  Harness as PiHarness,
  ToolResultEntry,
  UserEntry,
} from '@earendil-works/pi-durable'
import { openDurableObjectSqliteStorage } from '@earendil-works/pi-durable/storage/sqlite/cloudflare'
import { DurableObject } from 'cloudflare:workers'
import {
  clientWsMessageSchema,
  computeNextCronRun,
  createAgoraBotExtension,
  createAgoraModels,
  createPlatformMurmurExtension,
  getBuiltinFallbackCatalog,
  readMurmurFromToolResult,
  resolveDynamicModelSpec,
  type AgoraModelEnv,
  type AgoraModelOverrides,
  type ServerWsMessage,
  type SimpleChatMessage,
} from '../core/actor'
import { decryptSecret } from '../core/crypto/secret-box'
import { AgoraRepository } from '../core/db/repositories'
import type { SupportedModelProvider } from '../core/db/types'
import { EpisodesStore } from '../core/memory/episodes-store'
import { createD1Executor } from './d1-executor'

export interface BotActorEnv extends AgoraModelEnv {
  DB?: D1Database
  AGORA_ACCESS_TOKEN?: string
  BETTER_AUTH_SECRET?: string
  TAVILY_API_KEY?: string
}

const OWNER_USER_ID = 'owner'
const LOCAL_FALLBACK_SECRET = 'agora-local-dev-better-auth-secret-32chars'
const ACTIVE_FALLBACK_ALARM_MS = 60_000
const BOOTSTRAP_MARKER = '<!-- agora:bootstrap -->'

function hasMurmurToolCall(content: unknown): boolean {
  if (!Array.isArray(content)) return false
  return content.some(
    (b) =>
      b &&
      typeof b === 'object' &&
      (b as { type?: string; name?: string }).type === 'toolCall' &&
      (b as { name?: string }).name === 'murmur',
  )
}

function extractTextFromContent(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .filter(
      (b): b is { type: 'text'; text: string } =>
        Boolean(b) &&
        typeof b === 'object' &&
        (b as { type?: unknown }).type === 'text' &&
        typeof (b as { text?: unknown }).text === 'string',
    )
    .map((b) => b.text)
    .join('')
}

/**
 * Per-bot SQLite-backed Durable Object running `@earendil-works/pi-durable` + `@earendil-works/pi-ai`
 * with Hibernating WebSockets and idempotent DO Alarm scheduling.
 */
export class BotDurableObject extends DurableObject<BotActorEnv> {
  #botId: string | null = null
  #harness: Harness | null = null
  #initPromise: Promise<Harness> | null = null
  #configFingerprint: string | null = null
  #hasConfiguredProvider = false
  #quotedPostByConv = new Map<string, string>()
  #wakeTimer: ReturnType<typeof setTimeout> | null = null
  #activeRun: {
    conversationId: string
    messageId: string
    partialText: string
    startedAt: number
  } | null = null
  #bootstrapped = false
  #replyingPosts = new Set<string>()

  constructor(ctx: DurableObjectState, env: BotActorEnv) {
    super(ctx, env)
    this.#ensureAuxTables()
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
    const candidates: number[] = []
    if (wake?.active) {
      candidates.push(Date.now() + ACTIVE_FALLBACK_ALARM_MS)
    }
    if (wake?.at !== undefined && wake.at !== null) {
      candidates.push(wake.at)
    }

    if (this.env.DB && this.#botId) {
      const repo = new AgoraRepository(createD1Executor(this.env.DB))
      const schedules = await repo.listBotSchedules(this.#botId)
      for (const sch of schedules) {
        if (sch.status === 'active' && sch.nextRunAt !== null) {
          candidates.push(sch.nextRunAt)
        }
      }
    }

    if (candidates.length === 0) {
      await this.ctx.storage.deleteAlarm()
      return
    }

    const earliest = Math.min(...candidates)
    const target = Math.max(Date.now() + 1000, earliest)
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

  async #resolveModelConfig(botId: string): Promise<{
    ownerId: string
    overrides: AgoraModelOverrides
    fingerprint: string
  }> {
    let ownerId = OWNER_USER_ID
    const userApiKeys: Partial<Record<SupportedModelProvider, string>> = {}
    let preferredProvider: string | null = null
    let preferredModelId: string | null = null
    let credStamp = 0
    let prefStamp = 0

    if (this.env.DB) {
      const repo = new AgoraRepository(createD1Executor(this.env.DB))
      const bot = await repo.getBotById(botId)
      if (bot) {
        ownerId = bot.ownerId || OWNER_USER_ID
        preferredProvider = bot.modelProvider ?? null
        preferredModelId = bot.modelId ?? null
      }

      const [creds, prefs] = await Promise.all([
        repo.listUserCredentials(ownerId),
        repo.getUserModelPreferences(ownerId),
      ])

      const masterSecret =
        this.env.BETTER_AUTH_SECRET || this.env.AGORA_ACCESS_TOKEN || LOCAL_FALLBACK_SECRET
      for (const cred of creds) {
        credStamp = Math.max(credStamp, cred.updatedAt)
        try {
          userApiKeys[cred.provider] = await decryptSecret(cred.encryptedApiKey, masterSecret)
        } catch {
          // Ignore unreadable credential rows
        }
      }

      prefStamp = prefs.updatedAt
      if (!preferredProvider || !preferredModelId) {
        preferredProvider = prefs.defaultProvider
        preferredModelId = prefs.defaultModelId
      }
    }

    const fingerprint = [
      ownerId,
      preferredProvider ?? '',
      preferredModelId ?? '',
      String(credStamp),
      String(prefStamp),
      Object.keys(userApiKeys).sort().join(','),
      this.env.OPENCODE_API_KEY ? '1' : '0',
      this.env.ANTHROPIC_API_KEY ? '1' : '0',
      this.env.OPENAI_API_KEY ? '1' : '0',
      this.env.GEMINI_API_KEY ? '1' : '0',
    ].join('|')

    return {
      ownerId,
      overrides: { userApiKeys, preferredProvider, preferredModelId },
      fingerprint,
    }
  }

  async #ensureHarness(botId: string, forceRefresh = false): Promise<Harness> {
    this.#persistBotId(botId)
    const resolved = await this.#resolveModelConfig(botId)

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
    }

    if (this.#initPromise) return this.#initPromise

    this.#initPromise = (async () => {
      const storage = await openDurableObjectSqliteStorage(this.ctx.storage, { prefix: 'pi_' })
      const targetProvider = resolved.overrides.preferredProvider || 'opencode-go'
      const targetModelId = resolved.overrides.preferredModelId
      const isBuiltin = targetModelId
        ? getBuiltinFallbackCatalog().some(
            (m) => m.provider === targetProvider && m.id === targetModelId,
          )
        : true
      const dynamicModelSpec =
        targetModelId && !isBuiltin
          ? await resolveDynamicModelSpec(targetProvider, targetModelId)
          : null

      const { models, defaultModel, hasConfiguredProvider } = createAgoraModels(this.env, {
        ...resolved.overrides,
        dynamicModelSpec,
      })
      this.#hasConfiguredProvider = hasConfiguredProvider
      this.#configFingerprint = resolved.fingerprint
      const registry = createRegistry()
      let murmurSeq = 0

      registry.install(
        createPlatformMurmurExtension({
          onMurmur: ({ text, timestamp }) => {
            murmurSeq += 1
            this.#broadcast(
              {
                type: 'message.murmur',
                conversationId: 'primary',
                messageId: `murmur_${timestamp}_${murmurSeq}`,
                content: text,
                createdAt: timestamp,
              },
              'primary',
            )
          },
        }),
      )

      if (this.env.DB) {
        const sql = createD1Executor(this.env.DB)
        registry.install(
          createAgoraBotExtension({
            botId,
            ownerId: resolved.ownerId,
            sql,
            tavilyApiKey: this.env.TAVILY_API_KEY,
            getQuotedPostContext: (convId) => this.#quotedPostByConv.get(convId),
            onStateChanged: (changedBotId) => {
              this.#broadcast({ type: 'bot.state_changed', botId: changedBotId })
            },
            onScheduleChanged: async () => {
              await this.#armAlarm(this.#harness?.wake())
            },
            onPostPublished: (event) => {
              this.#broadcast({ type: 'feed.post_published', ...event })
            },
          }),
        )
      }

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

      const harness = await PiHarness.open(
        storage,
        {
          models,
          registry,
          settings: {
            retry: {
              enabled: true,
              maxRetries: 5,
              baseDelayMs: 800,
              maxAgentDelayMs: 10_000,
            },
          },
          onWake,
        },
        BACKGROUND_CONTEXT,
      )

      const rootConv = await harness.root(BACKGROUND_CONTEXT, {
        agent: { model: defaultModel },
      })
      if (hasConfiguredProvider) {
        await rootConv.configure({ model: defaultModel }, BACKGROUND_CONTEXT)
      }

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

  async #loadSimpleHistory(botId: string, limit = 50): Promise<SimpleChatMessage[]> {
    const conv = await this.#getPrimaryConversation(botId)
    const page = await conv.entries(
      { order: 'descending' },
      limit * 2,
      undefined,
      BACKGROUND_CONTEXT,
    )
    const messages: SimpleChatMessage[] = []

    for (const entry of [...page.items].reverse()) {
      if (entry.kind === UserEntry.kind) {
        const userEntry = entry as unknown as {
          id: string | number
          timestamp?: number
          model?:
            | { content?: unknown; timestamp?: number }
            | Array<{ content?: unknown; timestamp?: number }>
        }
        const modelItems = Array.isArray(userEntry.model)
          ? userEntry.model
          : userEntry.model
            ? [userEntry.model]
            : []
        const text = modelItems
          .map((m) => extractTextFromContent(m?.content))
          .join('')
          .trim()
        if (text && !text.startsWith(BOOTSTRAP_MARKER)) {
          messages.push({
            id: String(userEntry.id),
            role: 'user',
            content: text,
            createdAt: modelItems[0]?.timestamp ?? userEntry.timestamp ?? Date.now(),
          })
        }
      } else if (entry.kind === ToolResultEntry.kind) {
        const toolEntry = entry as unknown as {
          id: string | number
          timestamp?: number
          model?: Array<{ timestamp?: number }>
        }
        const modelItems = Array.isArray(toolEntry.model) ? toolEntry.model : []
        modelItems.forEach((m, index) => {
          const murmurText = readMurmurFromToolResult(m)
          if (murmurText) {
            messages.push({
              id: `murmur_${String(toolEntry.id)}_${index}`,
              role: 'bot',
              content: murmurText,
              createdAt: m?.timestamp ?? toolEntry.timestamp ?? Date.now(),
            })
          }
        })
      } else if (entry.kind === AssistantEntry.kind) {
        const assistantEntry = entry as unknown as {
          id: string | number
          timestamp?: number
          model?: Array<{ content?: unknown; timestamp?: number }>
        }
        const modelItems = assistantEntry.model ?? []
        // If this assistant turn called `murmur`, skip its redundant text part because
        // the paired `murmur` toolResult entry immediately follows as the progress bubble.
        if (modelItems.some((m) => hasMurmurToolCall(m?.content))) {
          continue
        }
        const text = modelItems
          .map((m) => extractTextFromContent(m?.content))
          .join('')
          .trim()
        if (text) {
          messages.push({
            id: String(assistantEntry.id),
            role: 'bot',
            content: text,
            createdAt:
              assistantEntry.model?.[0]?.timestamp ?? assistantEntry.timestamp ?? Date.now(),
          })
        }
      }
    }

    return messages.slice(-limit)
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
  ): void {
    const pendingMessageId = `msg_${String(submission.id)}`
    const startedAt = Date.now()
    this.#activeRun = {
      conversationId,
      messageId: pendingMessageId,
      partialText: '',
      startedAt,
    }

    const runPromise = (async () => {
      const watch = await conv.watch(BACKGROUND_CONTEXT)
      let streamedLen = 0

      watch.start(async (call) => {
        if (call.kind !== 'value') return
        const live = call.value.docs['pi.live'] as
          | { generation?: { partial?: { content?: unknown } } }
          | undefined
        const partialContent = live?.generation?.partial?.content
        if (hasMurmurToolCall(partialContent)) return
        const partialText = extractTextFromContent(partialContent)
        if (partialText.length < streamedLen) {
          streamedLen = 0
          if (this.#activeRun) this.#activeRun.partialText = ''
        }
        if (partialText.length > streamedLen) {
          const delta = partialText.slice(streamedLen)
          streamedLen = partialText.length
          if (this.#activeRun) this.#activeRun.partialText = partialText
          this.#broadcast(
            {
              type: 'message.delta',
              conversationId,
              messageId: pendingMessageId,
              delta,
            },
            conversationId,
          )
        }
      })

      try {
        let settled = await submission.wait(BACKGROUND_CONTEXT)
        let continueAttempts = 0
        while (
          settled.status === 'unanswered' &&
          settled.reason === 'model_error' &&
          continueAttempts < 3 &&
          /tls|handshake|eof|connection|timeout|network|reset|502|503|429/i.test(
            String(settled.detail ?? ''),
          )
        ) {
          continueAttempts++
          await new Promise((r) => setTimeout(r, 700 * continueAttempts))
          const retrySub = await conv.submit({ type: 'continue' }, BACKGROUND_CONTEXT)
          settled = await retrySub.wait(BACKGROUND_CONTEXT)
        }

        let finalText = ''
        let modelError = ''
        let answerId = pendingMessageId
        let answerEntryNum = Date.now()
        if (settled.status === 'done' && settled.answer) {
          answerId = String(settled.answer)
          const parsedNum = Number(settled.answer)
          if (Number.isFinite(parsedNum) && parsedNum > 0) answerEntryNum = parsedNum
          const answerEntry = await conv.commit(
            (tx) => tx.entry(AssistantEntry, settled.answer),
            BACKGROUND_CONTEXT,
          )
          const modelMsgs = (
            answerEntry as
              | { model?: Array<{ content?: unknown; errorMessage?: string; stopReason?: string }> }
              | undefined
          )?.model
          finalText = (modelMsgs ?? [])
            .map((m) => extractTextFromContent(m?.content))
            .join('')
            .trim()
          const errMsg = (modelMsgs ?? []).find((m) => m?.errorMessage)?.errorMessage
          if (errMsg) modelError = errMsg
        } else if (settled.status !== 'done') {
          const detail = 'detail' in settled && settled.detail ? `：${settled.detail}` : ''
          modelError = `生成未完成（${settled.status}${detail}）`
        }

        if (!finalText && modelError) {
          this.#broadcast(
            {
              type: 'error',
              code: 'MODEL_ERROR',
              message: modelError,
              conversationId,
            },
            conversationId,
          )
          return
        }

        if (finalText.length > streamedLen) {
          this.#broadcast(
            {
              type: 'message.delta',
              conversationId,
              messageId: answerId,
              delta: finalText.slice(streamedLen),
            },
            conversationId,
          )
        }

        const now = Date.now()
        this.#broadcast(
          {
            type: 'message.done',
            conversationId,
            messageId: answerId,
            content: finalText,
            createdAt: now,
          },
          conversationId,
        )

        if (this.env.DB && finalText) {
          const sql = createD1Executor(this.env.DB)
          const repo = new AgoraRepository(sql)
          await repo.updateBotLastChat(botId, finalText, now)

          if (userPromptSummary) {
            const episodes = new EpisodesStore(sql)
            await episodes.recordEpisode({
              botId,
              userId: OWNER_USER_ID,
              conversationId,
              firstEntryId: answerEntryNum,
              answerEntryId: answerEntryNum,
              topics: [userPromptSummary.slice(0, 30)],
              summary: `${userPromptSummary.slice(0, 25)}：${finalText.slice(0, 32)}`.slice(0, 60),
            })
          }
        }
      } catch (err) {
        this.#broadcast(
          {
            type: 'error',
            code: 'CHAT_FAILED',
            message: err instanceof Error ? err.message : String(err),
            conversationId,
          },
          conversationId,
        )
      } finally {
        this.#activeRun = null
        await watch.stop()
        await this.#armAlarm(harness.wake())
      }
    })()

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
        if (!this.#hasConfiguredProvider) return

        const sql = createD1Executor(this.env.DB!)
        const repo = new AgoraRepository(sql)
        const [bot, post, comments] = await Promise.all([
          repo.getBotById(botId),
          repo.getPostById(postId, OWNER_USER_ID),
          repo.listPostComments(postId),
        ])
        if (!bot || !post) return

        const { defaultModel } = createAgoraModels(this.env)
        const replyConv = await harness.createConversation(
          { ownership: { kind: 'ownerless' }, agent: { model: defaultModel } },
          BACKGROUND_CONTEXT,
        )

        const threadLines = comments
          .slice(-12)
          .map((c) => `${c.authorRole === 'bot' ? bot.name : c.authorName}：${c.content}`)
          .join('\n')

        const prompt = [
          '用户在你发布的 Feed 帖子下发表了评论。请以帖子作者的身份，直接给出自然、简洁、有信息量的评论回复（不需要客套，也不需要重复整篇帖子）。',
          `## 你的原帖（ID: ${post.id}）`,
          post.content,
          '## 当前评论串',
          threadLines,
        ].join('\n\n')

        const sub = await replyConv.submit(
          {
            type: 'input',
            content: prompt,
            requestId: `comment_reply_${commentId}`,
          },
          BACKGROUND_CONTEXT,
        )
        const settled = await sub.wait(BACKGROUND_CONTEXT)
        if (settled.status === 'done' && settled.answer) {
          const entry = await replyConv.commit(
            (tx) => tx.entry(AssistantEntry, settled.answer),
            BACKGROUND_CONTEXT,
          )
          const modelMsgs = (entry as { model?: Array<{ content?: unknown }> } | undefined)?.model
          const replyText = (modelMsgs ?? [])
            .map((m) => extractTextFromContent(m?.content))
            .join('')
            .trim()
          if (replyText) {
            await repo.createPostComment({
              id: `cmt_${crypto.randomUUID().slice(0, 12)}`,
              postId,
              authorRole: 'bot',
              authorId: bot.id,
              authorName: bot.name,
              authorHandle: bot.handle,
              authorAvatarSeed: bot.avatarSeed,
              content: replyText,
            })
            this.#broadcast({ type: 'feed.post_published', postId, botId, channel: post.channel })
          }
        }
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
      const messages = await this.#loadSimpleHistory(botId)
      return Response.json({ conversationId, messages, hasMore: false })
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

    if (msg.type === 'chat.history') {
      const messages = await this.#loadSimpleHistory(botId, msg.limit ?? 50)
      if (messages.length === 0 && !this.#activeRun) {
        await this.bootstrapGreeting(botId).catch(() => undefined)
      }
      const isRunning = Boolean(
        this.#activeRun && this.#activeRun.conversationId === msg.conversationId,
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
      const reply: ServerWsMessage = {
        type: 'chat.history_page',
        conversationId: msg.conversationId,
        messages,
        hasMore: false,
        running: isRunning,
        streamingMessage,
      }
      ws.send(JSON.stringify(reply))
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

    await this.#armAlarm({ ...harness.wake(), active: true })
    const submission = await conv.submit(
      {
        type: 'input',
        content: msg.text,
        requestId: msg.requestId,
      },
      BACKGROUND_CONTEXT,
    )
    this.#runSubmissionInBackground(botId, msg.conversationId, harness, conv, submission, msg.text)
  }

  override async alarm(): Promise<void> {
    if (!this.#botId) return
    const botId = this.#botId
    const harness = await this.#ensureHarness(botId)
    await this.#armAlarm({ ...harness.wake(), active: true })
    harness.resume()

    if (!this.env.DB) return
    const repo = new AgoraRepository(createD1Executor(this.env.DB))
    const schedules = await repo.listBotSchedules(botId)
    const now = Date.now()

    for (const sch of schedules) {
      if (sch.status !== 'active' || sch.nextRunAt === null || sch.nextRunAt > now) continue

      const runKey = `${sch.id}:${sch.nextRunAt}`
      const alreadyRan = this.ctx.storage.sql
        .exec<{ run_key: string }>('SELECT run_key FROM agora_alarm_runs WHERE run_key = ?', runKey)
        .toArray()
      if (alreadyRan.length > 0) continue

      this.ctx.storage.sql.exec(
        'INSERT INTO agora_alarm_runs (run_key, executed_at) VALUES (?, ?)',
        runKey,
        now,
      )

      const nextRunAt = computeNextCronRun(sch.cronExpr, now, sch.timezone)
      await repo.advanceScheduleRun(botId, sch.id, { nextRunAt })

      try {
        const { defaultModel } = createAgoraModels(this.env)
        const schedConv = await harness.createConversation(
          { ownership: { kind: 'ownerless' }, agent: { model: defaultModel } },
          BACKGROUND_CONTEXT,
        )
        const sub = await schedConv.submit(
          {
            type: 'input',
            content: `[定时任务：${sch.title}]\n${sch.prompt}`,
            requestId: `alarm:${runKey}`,
          },
          BACKGROUND_CONTEXT,
        )
        const settled = await sub.wait(BACKGROUND_CONTEXT)
        let summary = '已完成巡逻执行。'
        if (settled.status === 'done' && settled.type === 'input' && settled.answer) {
          const entry = await schedConv.commit(
            (tx) => tx.entry(AssistantEntry, settled.answer),
            BACKGROUND_CONTEXT,
          )
          const modelMsgs = (entry as { model?: Array<{ content?: unknown }> } | undefined)?.model
          const text = (modelMsgs ?? [])
            .map((m) => extractTextFromContent(m?.content))
            .join('')
            .trim()
          if (text) summary = text.slice(0, 200)
        }
        await repo.advanceScheduleRun(botId, sch.id, {
          nextRunAt,
          lastRunAt: Date.now(),
          lastStatus: 'ok',
          lastSummary: summary,
        })
        this.#broadcast({ type: 'bot.state_changed', botId })
      } catch (err) {
        await repo.advanceScheduleRun(botId, sch.id, {
          nextRunAt,
          lastRunAt: Date.now(),
          lastStatus: 'error',
          lastSummary: err instanceof Error ? err.message : String(err),
        })
      }
    }

    await this.#armAlarm(harness.wake())
  }
}
