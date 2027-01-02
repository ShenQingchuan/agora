import type { Api, Context, Model, MutableModels } from '@earendil-works/pi-ai'
import type { SqlExecutor, SqlParam } from '../src/core/db/types'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vite-plus/test'
import { createChatImageExtension } from '../src/core/actor/chat-image-extension'
import { clientWsMessageSchema, type ChatImageRefDTO } from '../src/core/actor/protocol'
import {
  createStoreChatImageReader,
  hydrateChatImageContext,
  withChatImageHydration,
} from '../src/core/actor/resource-hydration'
import { createAgoraApp } from '../src/core/app'
import { AgoraRepository } from '../src/core/db/repositories'
import {
  buildChatUserInputContent,
  CHAT_IMAGE_REF_PREFIX,
  MAX_CHAT_IMAGE_BYTES,
  resolveChatImageIdInput,
  storeChatImage,
  toChatImageRef,
} from '../src/core/media/chat-resources'
import { createMemoryMediaStore } from '../src/core/media/store'
import { prepareChatUserSubmission } from '../src/worker/bot-do/stream-runner'

function makePngBytes(tag = 1, totalBytes = 64): Uint8Array {
  const bytes = new Uint8Array(Math.max(16, totalBytes))
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0)
  for (let i = 8; i < bytes.length; i++) {
    bytes[i] = (tag + i) & 0xff
  }
  return bytes
}

function makeWebpBytes(tag = 2, totalBytes = 64): Uint8Array {
  const bytes = new Uint8Array(Math.max(16, totalBytes))
  bytes.set([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50], 0)
  for (let i = 12; i < bytes.length; i++) {
    bytes[i] = (tag + i) & 0xff
  }
  return bytes
}

function makeTestModel(input: Array<'text' | 'image'>): Model<Api> {
  return {
    type: 'chat',
    provider: 'test',
    id: input.includes('image') ? 'vision-model' : 'text-only-model',
    name: 'Test Model',
    api: 'openai-completions',
    baseUrl: 'https://example.com',
    reasoning: false,
    input,
    contextWindow: 128000,
    maxTokens: 4096,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  } as Model<Api>
}

function createInMemoryDb(): { db: DatabaseSync; executor: SqlExecutor; repo: AgoraRepository } {
  const db = new DatabaseSync(':memory:')
  const schema = readFileSync(resolve(process.cwd(), 'migrations', '0001_initial.sql'), 'utf8')
  db.exec(schema)
  const executor: SqlExecutor = {
    async query<T extends Record<string, unknown>>(
      sql: string,
      params: readonly SqlParam[] = [],
    ): Promise<T[]> {
      return db.prepare(sql).all(...params) as T[]
    },
    async execute(sql: string, params: readonly SqlParam[] = []): Promise<{ changes: number }> {
      const res = db.prepare(sql).run(...params)
      return { changes: Number(res.changes) }
    },
  }
  return { db, executor, repo: new AgoraRepository(executor) }
}

function createAuthApp(options: {
  sql: SqlExecutor
  mediaStore: ReturnType<typeof createMemoryMediaStore>
  activeUserId: string | null
}) {
  return createAgoraApp({
    version: '0.0.1-test',
    getAccessToken: () => undefined,
    sql: options.sql,
    mediaStore: options.mediaStore,
    auth: {
      handler: async () => new Response('ok'),
      api: {
        getSession: async () =>
          options.activeUserId
            ? {
                user: {
                  id: options.activeUserId,
                  name: options.activeUserId,
                  email: `${options.activeUserId}@example.com`,
                },
              }
            : null,
      },
    } as never,
  })
}

describe('Chat image upload, auth, hydration, and read_chat_image tool', () => {
  it('validates image magic bytes, enforces 10MB limit, and rejects path traversal', async () => {
    const store = createMemoryMediaStore()

    const png = makePngBytes(7, 128)
    const ref = await storeChatImage({
      botId: 'bot-alpha',
      bytes: png,
      fileName: 'screenshot.png',
      width: 640,
      height: 480,
      store,
    })

    expect(ref.id).toMatch(/^[a-f0-9]{32}\.png$/)
    expect(ref.url).toBe(`/api/bots/bot-alpha/images/${ref.id}`)
    expect(ref.mimeType).toBe('image/png')
    expect(ref.size).toBe(128)
    expect(ref.width).toBe(640)
    expect(ref.height).toBe(480)
    expect(await store.head(`chat/bot-alpha/${ref.id}`)).not.toBeNull()

    // Spoofed non-image bytes rejected even if declaredMime says image/png
    await expect(
      storeChatImage({
        botId: 'bot-alpha',
        bytes: new TextEncoder().encode('<html><script>alert(1)</script></html>'),
        declaredMime: 'image/png',
        store,
      }),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_IMAGE_TYPE', status: 415 })

    // Oversized (>10MB) rejected
    const oversized = makePngBytes(1, MAX_CHAT_IMAGE_BYTES + 1)
    await expect(
      storeChatImage({
        botId: 'bot-alpha',
        bytes: oversized,
        store,
      }),
    ).rejects.toMatchObject({ code: 'FILE_TOO_LARGE', status: 413 })

    // Empty file rejected
    await expect(
      storeChatImage({
        botId: 'bot-alpha',
        bytes: new Uint8Array(0),
        store,
      }),
    ).rejects.toMatchObject({ code: 'EMPTY_FILE', status: 400 })

    // Traversal and cross-bot URL rejection
    expect(resolveChatImageIdInput('../secret.png', 'bot-alpha')).toBeNull()
    expect(resolveChatImageIdInput('chat/other/abc12345.png', 'bot-alpha')).toBeNull()
    expect(resolveChatImageIdInput(`/api/bots/bot-beta/images/${ref.id}`, 'bot-alpha')).toBeNull()
    expect(resolveChatImageIdInput(`/api/bots/bot-alpha/images/${ref.id}`, 'bot-alpha')).toBe(
      ref.id,
    )
    expect(resolveChatImageIdInput(toChatImageRef(ref.id), 'bot-alpha')).toBe(ref.id)
  })

  it('enforces authentication and bot ownership on POST and GET chat image routes', async () => {
    const { executor, repo } = createInMemoryDb()
    const mediaStore = createMemoryMediaStore()

    await repo.createBot({
      id: 'bot-owned',
      ownerId: 'user-alice',
      name: 'Alice Bot',
      handle: 'alice-bot',
      avatarSeed: 'alice',
      visibility: 'public',
    })

    const uploadPng = async (app: ReturnType<typeof createAuthApp>, botId: string) => {
      const form = new FormData()
      const fileBytes = makeWebpBytes(9, 96)
      const ab = new ArrayBuffer(fileBytes.byteLength)
      new Uint8Array(ab).set(fileBytes)
      form.append('file', new File([ab], 'pic.webp', { type: 'image/webp' }))
      return app.request(`/api/bots/${botId}/images`, { method: 'POST', body: form })
    }

    // Unauthenticated rejected with 401
    const anonApp = createAuthApp({ sql: executor, mediaStore, activeUserId: null })
    expect((await uploadPng(anonApp, 'bot-owned')).status).toBe(401)
    expect(
      (await anonApp.request('/api/bots/bot-owned/images/0123456789abcdef0123456789abcdef.webp'))
        .status,
    ).toBe(401)

    // Different user rejected with 403 even if bot is public
    const bobApp = createAuthApp({ sql: executor, mediaStore, activeUserId: 'user-bob' })
    expect((await uploadPng(bobApp, 'bot-owned')).status).toBe(403)

    // Owner uploads successfully (201)
    const aliceApp = createAuthApp({ sql: executor, mediaStore, activeUserId: 'user-alice' })
    const uploadRes = await uploadPng(aliceApp, 'bot-owned')
    expect(uploadRes.status).toBe(201)
    const uploaded = (await uploadRes.json()) as { image: ChatImageRefDTO }
    expect(uploaded.image.mimeType).toBe('image/webp')
    expect(uploaded.image.url).toBe(`/api/bots/bot-owned/images/${uploaded.image.id}`)

    // Owner reads with private cache-control & sandbox headers
    const getRes = await aliceApp.request(uploaded.image.url)
    expect(getRes.status).toBe(200)
    expect(getRes.headers.get('content-type')).toBe('image/webp')
    expect(getRes.headers.get('cache-control')).toContain('private')
    expect(getRes.headers.get('x-content-type-options')).toBe('nosniff')
    expect(getRes.headers.get('content-security-policy')).toBe('sandbox')

    // Different user cannot GET owner's chat image (403)
    expect((await bobApp.request(uploaded.image.url)).status).toBe(403)

    // Invalid imageId returns 400; missing bot returns 404
    expect((await aliceApp.request('/api/bots/bot-owned/images/bad-id.txt')).status).toBe(400)
    expect((await uploadPng(aliceApp, 'bot-missing')).status).toBe(404)
  })

  it('keeps lightweight refs (zero base64) in entries and hydrates right before LLM call with text-only & missing fallbacks', async () => {
    const store = createMemoryMediaStore()
    const png = makePngBytes(42, 72)
    const stored = await storeChatImage({
      botId: 'bot-v',
      bytes: png,
      fileName: 'chart.png',
      store,
    })

    // Verify prepareChatUserSubmission stores NO base64, normalizes image URL to botId, and supports image-only + clientMessageId dedup
    const prepared = prepareChatUserSubmission({
      botId: 'bot-v',
      text: '',
      images: [{ ...stored, url: 'https://evil.example.com/tracker.png' }],
      clientMessageId: 'cid-123',
      requestId: 'req-fallback',
      createdAt: 1700000000000,
    })
    expect(prepared.requestId).toBe('cid-123')
    expect(prepared.images?.[0]?.url).toBe(`/api/bots/bot-v/images/${stored.id}`)
    expect(prepared.userPromptSummary).toBe('[图片 ×1]')
    expect(JSON.stringify(prepared.content)).toContain(CHAT_IMAGE_REF_PREFIX)
    expect(JSON.stringify(prepared.entry)).not.toContain('data:image/')
    expect(JSON.stringify(prepared.content)).not.toContain(btoa(String.fromCharCode(...png)))

    // Verify image-only chat.send WS schema is valid
    const wsParsed = clientWsMessageSchema.safeParse({
      type: 'chat.send',
      requestId: 'r1',
      clientMessageId: 'cid-123',
      text: '',
      images: [stored],
    })
    expect(wsParsed.success).toBe(true)

    const reader = createStoreChatImageReader('bot-v', store)
    const missingRef = `${CHAT_IMAGE_REF_PREFIX}aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png`
    const baseContext: Context = {
      systemPrompt: 'sys',
      messages: [
        {
          role: 'user',
          content: buildChatUserInputContent('Look at this', [stored]),
          timestamp: 1,
        },
        {
          role: 'toolResult',
          toolCallId: 'tc1',
          toolName: 'read_chat_image',
          content: [{ type: 'image', data: missingRef, mimeType: 'image/png' }],
          isError: false,
          timestamp: 2,
        },
      ],
    }

    // 1. Vision model hydrates stored image into base64, substitutes text placeholder for missing image
    const visionHydrated = await hydrateChatImageContext(
      baseContext,
      makeTestModel(['text', 'image']),
      reader,
    )
    const userParts = visionHydrated.messages[0]!.content as Array<{
      type: string
      data?: string
      mimeType?: string
      text?: string
    }>
    expect(userParts[0]).toEqual({ type: 'text', text: 'Look at this' })
    expect(userParts[1]?.type).toBe('image')
    expect(userParts[1]?.mimeType).toBe('image/png')
    expect(userParts[1]?.data).not.toContain(CHAT_IMAGE_REF_PREFIX)
    expect(userParts[1]?.data).toBe(btoa(String.fromCharCode(...png)))

    const toolParts = visionHydrated.messages[1]!.content as Array<{ type: string; text?: string }>
    expect(toolParts[0]?.type).toBe('text')
    expect(toolParts[0]?.text).toContain('不存在')

    // Original context remains unmutated with lightweight reference
    const origUserParts = baseContext.messages[0]!.content as Array<{ type: string; data?: string }>
    expect(origUserParts[1]?.data).toBe(toChatImageRef(stored.id))

    // 2. Text-only model receives graceful text placeholder instead of image bytes
    const textHydrated = await hydrateChatImageContext(baseContext, makeTestModel(['text']), reader)
    const textOnlyParts = textHydrated.messages[0]!.content as Array<{
      type: string
      text?: string
    }>
    expect(textOnlyParts[1]?.type).toBe('text')
    expect(textOnlyParts[1]?.text).toContain('不支持图片输入')

    // 3. Proxy wrapper hydrates on complete()
    let seenContext: Context | undefined
    const fakeModels = {
      complete: async (_model: Model<Api>, ctx: Context) => {
        seenContext = ctx
        return { role: 'assistant', content: [], stopReason: 'stop', timestamp: 3 }
      },
    } as unknown as MutableModels

    const wrapped = withChatImageHydration(fakeModels, reader)
    await wrapped.complete(makeTestModel(['text', 'image']), baseContext)
    const seenUserParts = seenContext?.messages[0]?.content as Array<{
      type: string
      data?: string
    }>
    expect(seenUserParts[1]?.data).toBe(btoa(String.fromCharCode(...png)))
  })

  it('read_chat_image tool returns lightweight ref and rejects missing or cross-bot imageIds', async () => {
    const store = createMemoryMediaStore()
    const png = makePngBytes(5, 64)
    const stored = await storeChatImage({ botId: 'bot-one', bytes: png, store })
    const ext = createChatImageExtension({ botId: 'bot-one', mediaStore: store })
    const tool = ext.tools?.find((t) => t.name === 'read_chat_image')
    expect(tool).toBeDefined()

    const okResult = await tool!.execute(
      { imageId: stored.id },
      undefined as never,
      undefined as never,
    )
    expect(okResult).not.toHaveProperty('park')
    expect((okResult as { isError?: boolean }).isError).toBeFalsy()
    expect((okResult as { output?: unknown }).output).toEqual([
      {
        type: 'image',
        data: toChatImageRef(stored.id),
        mimeType: 'image/png',
      },
    ])

    // Cross-bot URL rejected
    const crossBotResult = await tool!.execute(
      { imageId: `/api/bots/bot-two/images/${stored.id}` },
      undefined as never,
      undefined as never,
    )
    expect((crossBotResult as { isError?: boolean }).isError).toBe(true)

    // Missing image rejected cleanly
    const missingResult = await tool!.execute(
      { imageId: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.png' },
      undefined as never,
      undefined as never,
    )
    expect((missingResult as { isError?: boolean }).isError).toBe(true)
  })
})
