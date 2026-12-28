import type { FeedPostDTO, SqlExecutor, SqlParam } from '../src/core/db/types'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vite-plus/test'
import { createBotPlatformTools } from '../src/core/actor/bot-tools'
import { createAgoraApp } from '../src/core/app'
import { AgoraRepository } from '../src/core/db/repositories'
import { ingestImageToStore, MAX_IMAGE_BYTES } from '../src/core/media/ingest'
import { createMemoryMediaStore } from '../src/core/media/store'

function makePngBytes(tag: number, totalBytes = 64): Uint8Array {
  const bytes = new Uint8Array(Math.max(16, totalBytes))
  // PNG magic header: 89 50 4E 47 0D 0A 1A 0A
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0)
  for (let i = 8; i < bytes.length; i++) {
    bytes[i] = (tag + i) & 0xff
  }
  return bytes
}

function makeJpegBytes(tag: number, totalBytes = 64): Uint8Array {
  const bytes = new Uint8Array(Math.max(16, totalBytes))
  // JPEG magic header: FF D8 FF E0
  bytes.set([0xff, 0xd8, 0xff, 0xe0], 0)
  for (let i = 4; i < bytes.length; i++) {
    bytes[i] = (tag + i) & 0xff
  }
  return bytes
}

function makeWebpBytes(tag: number, totalBytes = 64): Uint8Array {
  const bytes = new Uint8Array(Math.max(16, totalBytes))
  // RIFF....WEBP
  bytes.set([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50], 0)
  for (let i = 12; i < bytes.length; i++) {
    bytes[i] = (tag + i) & 0xff
  }
  return bytes
}

function createResponseWithBytes(
  bytes: Uint8Array,
  headers: Record<string, string> = {},
  status = 200,
): Response {
  const copy = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(copy).set(bytes)
  return new Response(copy, { status, headers })
}

function createInMemorySqliteWithMedia(): { db: DatabaseSync; executor: SqlExecutor } {
  const db = new DatabaseSync(':memory:')
  for (const file of ['0001_initial.sql', '0004_post_comments.sql', '0006_post_media.sql']) {
    const sql = readFileSync(resolve(process.cwd(), 'migrations', file), 'utf8')
    db.exec(sql)
  }

  const executor: SqlExecutor = {
    async query<T extends Record<string, unknown>>(
      sql: string,
      params: readonly SqlParam[] = [],
    ): Promise<T[]> {
      const stmt = db.prepare(sql)
      return stmt.all(...params) as T[]
    },
    async execute(sql: string, params: readonly SqlParam[] = []): Promise<{ changes: number }> {
      const stmt = db.prepare(sql)
      const res = stmt.run(...params)
      return { changes: Number(res.changes) }
    },
  }
  return { db, executor }
}

describe('Rich Media storage, ingestion, HTTP Range routes, and bot publishing', () => {
  it('sniffs image magic bytes, deduplicates by SHA-256, rejects >10MB files, and blocks SSRF private IPs', async () => {
    const baseStore = createMemoryMediaStore()
    let putCount = 0
    const trackedStore = {
      ...baseStore,
      async put(key: string, data: Uint8Array, contentType: string) {
        putCount += 1
        return baseStore.put(key, data, contentType)
      },
    }

    const pngBytes = makePngBytes(1, 96)
    const webpBytes = makeWebpBytes(2, 80)

    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url === 'https://cdn.example.com/a.bin' || url === 'https://cdn.example.com/dup.png') {
        // Deliberately send octet-stream to verify magic-byte sniffing overrides header
        return createResponseWithBytes(pngBytes, { 'content-type': 'application/octet-stream' })
      }
      if (url === 'https://cdn.example.com/photo.webp') {
        return createResponseWithBytes(webpBytes, { 'content-type': 'application/octet-stream' })
      }
      if (url === 'https://cdn.example.com/not-image.html') {
        return new Response('<html><body>not an image</body></html>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        })
      }
      if (url === 'https://cdn.example.com/huge-header.png') {
        return createResponseWithBytes(pngBytes, {
          'content-type': 'image/png',
          'content-length': String(MAX_IMAGE_BYTES + 1),
        })
      }
      if (url === 'https://cdn.example.com/huge-stream.png') {
        // Stream slightly over 10MB without declaring Content-Length
        const chunkSize = 1024 * 1024
        let emitted = 0
        const stream = new ReadableStream<Uint8Array>({
          pull(controller) {
            if (emitted === 0) {
              const first = new Uint8Array(chunkSize)
              first.set(pngBytes.subarray(0, 12), 0)
              controller.enqueue(first)
            } else if (emitted <= 10) {
              controller.enqueue(new Uint8Array(chunkSize))
            } else {
              controller.close()
            }
            emitted += 1
          },
        })
        return new Response(stream, { status: 200, headers: { 'content-type': 'image/png' } })
      }
      return new Response('not found', { status: 404 })
    }

    // 1. Magic-byte sniffing (PNG & WebP)
    const first = await ingestImageToStore('https://cdn.example.com/a.bin', trackedStore, mockFetch)
    expect(first.mimeType).toBe('image/png')
    expect(first.url).toMatch(/^\/api\/media\/img\/[a-f0-9]{24}\.png$/)
    expect(first.storageKey).toMatch(/^media\/img\/[a-f0-9]{24}\.png$/)
    expect(first.size).toBe(pngBytes.byteLength)
    expect(putCount).toBe(1)

    const webp = await ingestImageToStore(
      'https://cdn.example.com/photo.webp',
      trackedStore,
      mockFetch,
    )
    expect(webp.mimeType).toBe('image/webp')
    expect(webp.url).toMatch(/^\/api\/media\/img\/[a-f0-9]{24}\.webp$/)
    expect(putCount).toBe(2)

    // 2. SHA-256 deduplication skips duplicate put
    const dup = await ingestImageToStore('https://cdn.example.com/dup.png', trackedStore, mockFetch)
    expect(dup.storageKey).toBe(first.storageKey)
    expect(dup.url).toBe(first.url)
    expect(putCount).toBe(2)

    // 3. Reject non-image payload
    await expect(
      ingestImageToStore('https://cdn.example.com/not-image.html', trackedStore, mockFetch),
    ).rejects.toThrow(/Unsupported image type/i)

    // 4. Reject >10MB via Content-Length and via streaming body
    await expect(
      ingestImageToStore('https://cdn.example.com/huge-header.png', trackedStore, mockFetch),
    ).rejects.toThrow(/exceeds limit/i)

    await expect(
      ingestImageToStore('https://cdn.example.com/huge-stream.png', trackedStore, mockFetch),
    ).rejects.toThrow(/exceeds limit/i)

    // 5. SSRF private IP / loopback / metadata / non-HTTP blocking
    let ssrfFetchCalled = false
    const guardFetch: typeof fetch = async () => {
      ssrfFetchCalled = true
      return createResponseWithBytes(pngBytes, { 'content-type': 'image/png' })
    }

    for (const blockedUrl of [
      'http://127.0.0.1/secret.png',
      'http://169.254.169.254/latest/meta-data',
      'http://10.0.0.5/internal.png',
      'http://192.168.1.10/lan.png',
      'http://localhost:8080/local.png',
      'file:///etc/passwd',
    ]) {
      await expect(ingestImageToStore(blockedUrl, trackedStore, guardFetch)).rejects.toThrow()
    }
    expect(ssrfFetchCalled).toBe(false)
  })

  it('serves GET, HEAD, 206 Partial Content byte Range, 416 invalid Range, and 400 path traversal rejection', async () => {
    const { executor } = createInMemorySqliteWithMedia()
    const mediaStore = createMemoryMediaStore()

    const payload = new Uint8Array(100)
    for (let i = 0; i < payload.length; i++) {
      payload[i] = i
    }
    const key = 'media/img/0123456789abcdef01234567.png'
    await mediaStore.put(key, payload, 'image/png')

    const app = createAgoraApp({
      version: '0.1.0-test',
      getAccessToken: () => 'secret-token',
      sql: executor,
      mediaStore,
    })

    // GET full object (publicly readable without auth header)
    const getRes = await app.request('/api/media/img/0123456789abcdef01234567.png')
    expect(getRes.status).toBe(200)
    expect(getRes.headers.get('content-type')).toBe('image/png')
    expect(getRes.headers.get('content-length')).toBe('100')
    expect(getRes.headers.get('accept-ranges')).toBe('bytes')
    expect(getRes.headers.get('cache-control')).toContain('immutable')
    expect(getRes.headers.get('x-content-type-options')).toBe('nosniff')
    expect(getRes.headers.get('content-security-policy')).toBe('sandbox')
    const fullBytes = new Uint8Array(await getRes.arrayBuffer())
    expect(fullBytes).toEqual(payload)

    // HEAD returns metadata with empty body
    const headRes = await app.request('/api/media/img/0123456789abcdef01234567.png', {
      method: 'HEAD',
    })
    expect(headRes.status).toBe(200)
    expect(headRes.headers.get('content-length')).toBe('100')
    expect((await headRes.arrayBuffer()).byteLength).toBe(0)

    // HTTP 206 Partial Content (explicit range)
    const rangeRes = await app.request('/api/media/img/0123456789abcdef01234567.png', {
      headers: { Range: 'bytes=10-24' },
    })
    expect(rangeRes.status).toBe(206)
    expect(rangeRes.headers.get('content-range')).toBe('bytes 10-24/100')
    expect(rangeRes.headers.get('content-length')).toBe('15')
    const sliced = new Uint8Array(await rangeRes.arrayBuffer())
    expect(sliced).toEqual(payload.subarray(10, 25))

    // HTTP 206 suffix range
    const suffixRes = await app.request('/api/media/img/0123456789abcdef01234567.png', {
      headers: { Range: 'bytes=-10' },
    })
    expect(suffixRes.status).toBe(206)
    expect(suffixRes.headers.get('content-range')).toBe('bytes 90-99/100')
    expect(new Uint8Array(await suffixRes.arrayBuffer())).toEqual(payload.subarray(90, 100))

    // HTTP 416 invalid / out-of-bounds ranges
    for (const badRange of ['bytes=100-120', 'bytes=50-10', 'bytes=abc-def', 'items=0-5']) {
      const invalidRangeRes = await app.request('/api/media/img/0123456789abcdef01234567.png', {
        headers: { Range: badRange },
      })
      expect(invalidRangeRes.status).toBe(416)
      expect(invalidRangeRes.headers.get('content-range')).toBe('bytes */100')
    }

    // HTTP 400 traversal and invalid key rejection
    for (const badPath of [
      '/api/media/img/..%2F..%2Fetc%2Fpasswd',
      '/api/media/other/0123456789abcdef01234567.png',
      '/api/media/img/not-valid-key.png',
      '/api/media/img/short.png',
      '/api/media/img/0123456789abcdef.png.exe',
    ]) {
      const badRes = await app.request(badPath)
      expect(badRes.status).toBe(400)
    }

    // HTTP 404 for well-formed missing key
    const notFoundRes = await app.request('/api/media/img/fedcba9876543210fedcba98.png')
    expect(notFoundRes.status).toBe(404)
  })

  it('publishes 4 mirrored images, rejects 5 images & mixed video+image, and hydrates Bilibili video_card in GET /api/feed', async () => {
    const { executor } = createInMemorySqliteWithMedia()
    const repo = new AgoraRepository(executor)
    const mediaStore = createMemoryMediaStore()
    const authHeader = { Authorization: 'Bearer secret-token' }

    const app = createAgoraApp({
      version: '0.1.0-test',
      getAccessToken: () => 'secret-token',
      sql: executor,
      mediaStore,
    })

    const bot = await repo.createBot({
      id: 'bot_media_1',
      ownerId: 'owner',
      handle: 'media-radar',
      name: 'Media Radar',
      avatarSeed: 'media-radar',
      visibility: 'public',
      defaultChannel: 'tech',
    })

    const fixtures = new Map<string, { bytes: Uint8Array; contentType: string }>([
      ['https://img.example.com/1.png', { bytes: makePngBytes(10, 72), contentType: 'image/png' }],
      [
        'https://img.example.com/2.jpg',
        { bytes: makeJpegBytes(20, 80), contentType: 'image/jpeg' },
      ],
      [
        'https://img.example.com/3.webp',
        { bytes: makeWebpBytes(30, 88), contentType: 'image/webp' },
      ],
      ['https://img.example.com/4.png', { bytes: makePngBytes(40, 96), contentType: 'image/png' }],
      [
        'https://i0.hdslb.com/bfs/archive/cover.jpg',
        { bytes: makeJpegBytes(50, 104), contentType: 'image/jpeg' },
      ],
    ])

    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const hit = fixtures.get(url)
      if (!hit) return new Response('not found', { status: 404 })
      return createResponseWithBytes(hit.bytes, { 'content-type': hit.contentType })
    }

    const tools = createBotPlatformTools({
      botId: bot.id,
      ownerId: 'owner',
      repo,
      mediaStore,
      mediaFetch: mockFetch,
    })

    // 1. 4 images mirrored to R2
    const fourRes = await tools.feed_publish_post({
      content: 'Four architecture benchmarks from today’s release.',
      channel: 'tech',
      media: [
        {
          kind: 'image',
          url: 'https://img.example.com/1.png',
          alt: 'Chart 1',
          width: 1200,
          height: 800,
        },
        { kind: 'image', url: 'https://img.example.com/2.jpg', alt: 'Chart 2' },
        { kind: 'image', url: 'https://img.example.com/3.webp', alt: 'Chart 3' },
        { kind: 'image', url: 'https://img.example.com/4.png', alt: 'Chart 4' },
      ],
    })
    expect(fourRes.ok).toBe(true)
    if (!fourRes.ok) throw new Error('expected ok')
    expect(fourRes.mediaCount).toBe(4)

    // 2. 5 images rejected by schema
    const fiveRes = await tools.feed_publish_post({
      content: 'Too many images',
      media: [
        { kind: 'image', url: 'https://img.example.com/1.png' },
        { kind: 'image', url: 'https://img.example.com/2.jpg' },
        { kind: 'image', url: 'https://img.example.com/3.webp' },
        { kind: 'image', url: 'https://img.example.com/4.png' },
        { kind: 'image', url: 'https://img.example.com/1.png' },
      ],
    })
    expect(fiveRes.ok).toBe(false)

    // 3. Video + image mix rejected by schema
    const mixedRes = await tools.feed_publish_post({
      content: 'Mixed media should fail',
      media: [
        { kind: 'image', url: 'https://img.example.com/1.png' },
        { kind: 'video', url: 'https://cdn.example.com/demo.mp4' },
      ],
    })
    expect(mixedRes.ok).toBe(false)

    // 4. Bilibili video_card: poster mirrored to R2, provider auto-detected as bilibili
    const biliUrl = 'https://www.bilibili.com/video/BV1xx411c7mD'
    const biliRes = await tools.feed_publish_post({
      content: 'Deep dive into KV cache quantization.',
      channel: 'tech',
      media: [
        {
          kind: 'video_card',
          url: biliUrl,
          posterUrl: 'https://i0.hdslb.com/bfs/archive/cover.jpg',
          title: 'KV Cache Quantization Explained in 12 Minutes',
          author: 'AI Infra Lab',
          durationSec: 754,
        },
      ],
    })
    expect(biliRes.ok).toBe(true)
    if (!biliRes.ok) throw new Error('expected ok')
    expect(biliRes.mediaCount).toBe(1)

    // 5. Hydrated back in GET /api/feed
    const feedRes = await app.request('/api/feed?limit=10', { headers: authHeader })
    expect(feedRes.status).toBe(200)
    const feed = (await feedRes.json()) as { items: FeedPostDTO[] }
    expect(feed.items).toHaveLength(2)

    const biliPost = feed.items.find((p) => p.id === biliRes.postId)
    expect(biliPost).toBeDefined()
    expect(biliPost!.media).toHaveLength(1)
    const card = biliPost!.media[0]!
    expect(card.kind).toBe('video_card')
    expect(card.url).toBe(biliUrl)
    expect(card.provider).toBe('bilibili')
    expect(card.title).toBe('KV Cache Quantization Explained in 12 Minutes')
    expect(card.author).toBe('AI Infra Lab')
    expect(card.durationSec).toBe(754)
    expect(card.posterUrl).toMatch(/^\/api\/media\/img\/[a-f0-9]{24}\.jpg$/)

    // Mirrored poster is actually served by /api/media route
    const posterFetch = await app.request(card.posterUrl!)
    expect(posterFetch.status).toBe(200)
    expect(posterFetch.headers.get('content-type')).toBe('image/jpeg')

    const fourPost = feed.items.find((p) => p.id === fourRes.postId)
    expect(fourPost).toBeDefined()
    expect(fourPost!.media).toHaveLength(4)
    expect(fourPost!.media.map((m) => m.alt)).toEqual(['Chart 1', 'Chart 2', 'Chart 3', 'Chart 4'])
    expect(fourPost!.media[0]!.width).toBe(1200)
    expect(fourPost!.media[0]!.height).toBe(800)
    for (const item of fourPost!.media) {
      expect(item.kind).toBe('image')
      expect(item.url).toMatch(/^\/api\/media\/img\/[a-f0-9]{24}\.(png|jpg|webp)$/)
      const imgRes = await app.request(item.url)
      expect(imgRes.status).toBe(200)
    }
  })
})
