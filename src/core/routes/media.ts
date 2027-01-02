import type { AgoraAppDeps, AgoraHonoEnv } from './context'
import { Hono } from 'hono'
import {
  buildChatImageStorageKey,
  ChatImageValidationError,
  isSafeBotId,
  isSafeChatImageId,
  readChatImageBytes,
  storeChatImage,
} from '../media/chat-resources'
import { DB_UNAVAILABLE_ERROR, requireRepo } from './context'

const SAFE_MEDIA_PATH = /^(img|vid)\/[a-f0-9]{16,64}\.[a-z0-9]{2,5}$/

function parseByteRange(
  rangeHeader: string | undefined,
  totalSize: number,
): { start: number; end: number } | 'invalid' | null {
  if (!rangeHeader) return null
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim())
  if (!match) return 'invalid'
  const [, rawStart, rawEnd] = match
  if (!rawStart && !rawEnd) return 'invalid'

  let start: number
  let end: number
  if (!rawStart) {
    const suffixLen = Number(rawEnd)
    if (!Number.isFinite(suffixLen) || suffixLen <= 0) return 'invalid'
    start = Math.max(0, totalSize - suffixLen)
    end = totalSize - 1
  } else {
    start = Number(rawStart)
    end = rawEnd ? Number(rawEnd) : totalSize - 1
  }

  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= totalSize) {
    return 'invalid'
  }
  end = Math.min(end, totalSize - 1)
  if (end < start) return 'invalid'
  return { start, end }
}

function buildBaseHeaders(contentType: string, etag?: string): Headers {
  const headers = new Headers()
  headers.set('Content-Type', contentType)
  headers.set('Cache-Control', 'public, max-age=31536000, immutable')
  headers.set('Accept-Ranges', 'bytes')
  headers.set('X-Content-Type-Options', 'nosniff')
  headers.set('Content-Security-Policy', 'sandbox')
  if (etag) headers.set('ETag', etag)
  return headers
}

function toResponseBody(body: ReadableStream<Uint8Array> | Uint8Array): BodyInit {
  if (body instanceof Uint8Array) {
    const buf = new ArrayBuffer(body.byteLength)
    new Uint8Array(buf).set(body)
    return buf
  }
  return body
}

export function createMediaRoutes(deps: AgoraAppDeps): Hono<AgoraHonoEnv> {
  const routes = new Hono<AgoraHonoEnv>()

  const handleRequest = async (
    method: 'GET' | 'HEAD',
    relPath: string,
    rangeHeader: string | undefined,
  ): Promise<Response> => {
    if (!deps.mediaStore) {
      return Response.json(
        { error: { code: 'MEDIA_UNAVAILABLE', message: 'Media storage is not configured.' } },
        { status: 503 },
      )
    }
    if (!SAFE_MEDIA_PATH.test(relPath)) {
      return Response.json(
        { error: { code: 'INVALID_MEDIA_KEY', message: 'Invalid media path.' } },
        { status: 400 },
      )
    }

    const storageKey = `media/${relPath}`
    const meta = await deps.mediaStore.head(storageKey)
    if (!meta) {
      return Response.json(
        { error: { code: 'NOT_FOUND', message: 'Media object not found.' } },
        { status: 404 },
      )
    }

    const parsedRange = parseByteRange(rangeHeader, meta.size)
    if (parsedRange === 'invalid') {
      const headers = new Headers()
      headers.set('Content-Range', `bytes */${meta.size}`)
      return new Response(null, { status: 416, headers })
    }

    if (method === 'HEAD') {
      const headers = buildBaseHeaders(meta.contentType, meta.etag)
      headers.set('Content-Length', String(meta.size))
      return new Response(null, { status: 200, headers })
    }

    if (parsedRange) {
      const length = parsedRange.end - parsedRange.start + 1
      const obj = await deps.mediaStore.get(storageKey, { offset: parsedRange.start, length })
      if (!obj) {
        return Response.json(
          { error: { code: 'NOT_FOUND', message: 'Media object not found.' } },
          { status: 404 },
        )
      }
      const headers = buildBaseHeaders(obj.contentType, obj.etag)
      headers.set('Content-Length', String(length))
      headers.set('Content-Range', `bytes ${parsedRange.start}-${parsedRange.end}/${meta.size}`)
      return new Response(toResponseBody(obj.body), { status: 206, headers })
    }

    const obj = await deps.mediaStore.get(storageKey)
    if (!obj) {
      return Response.json(
        { error: { code: 'NOT_FOUND', message: 'Media object not found.' } },
        { status: 404 },
      )
    }
    const headers = buildBaseHeaders(obj.contentType, obj.etag)
    headers.set('Content-Length', String(obj.size))
    return new Response(toResponseBody(obj.body), { status: 200, headers })
  }

  routes.get('/media/:bucket/:file', (c) => {
    const relPath = `${c.req.param('bucket')}/${c.req.param('file')}`
    return handleRequest('GET', relPath, c.req.header('range'))
  })

  routes.on('HEAD', '/media/:bucket/:file', (c) => {
    const relPath = `${c.req.param('bucket')}/${c.req.param('file')}`
    return handleRequest('HEAD', relPath, c.req.header('range'))
  })

  const verifyBotAccess = async (botId: string, userId: string): Promise<Response | null> => {
    if (!isSafeBotId(botId)) {
      return Response.json(
        { error: { code: 'INVALID_BOT_ID', message: 'Invalid bot ID.' } },
        { status: 400 },
      )
    }
    const repo = requireRepo(deps.sql)
    if (!repo) {
      return Response.json(DB_UNAVAILABLE_ERROR, { status: 503 })
    }
    const bot = await repo.getBotById(botId)
    if (!bot) {
      return Response.json(
        { error: { code: 'NOT_FOUND', message: 'Bot not found.' } },
        { status: 404 },
      )
    }
    if (bot.ownerId !== userId) {
      return Response.json(
        { error: { code: 'FORBIDDEN', message: 'You do not have access to this bot.' } },
        { status: 403 },
      )
    }
    return null
  }

  routes.post('/bots/:botId/images', async (c) => {
    const user = c.get('user')
    const botId = c.req.param('botId')
    const authError = await verifyBotAccess(botId, user.id)
    if (authError) return authError

    if (!deps.mediaStore) {
      return c.json(
        { error: { code: 'MEDIA_UNAVAILABLE', message: 'Media storage is not configured.' } },
        503,
      )
    }

    let formData: FormData
    try {
      formData = await c.req.formData()
    } catch {
      return c.json(
        { error: { code: 'INVALID_MULTIPART', message: 'Expected multipart form-data upload.' } },
        400,
      )
    }

    const fileField = formData.get('file')
    if (!fileField || typeof fileField === 'string') {
      return c.json(
        { error: { code: 'MISSING_FILE', message: 'Multipart field "file" is required.' } },
        400,
      )
    }

    const rawWidth = formData.get('width')
    const rawHeight = formData.get('height')
    const parsedWidth =
      typeof rawWidth === 'string' && rawWidth.trim() ? Number(rawWidth) : undefined
    const parsedHeight =
      typeof rawHeight === 'string' && rawHeight.trim() ? Number(rawHeight) : undefined

    const arrayBuffer = await fileField.arrayBuffer()
    const bytes = new Uint8Array(arrayBuffer)

    try {
      const image = await storeChatImage({
        botId,
        bytes,
        declaredMime: fileField.type,
        fileName: fileField.name,
        width:
          parsedWidth !== undefined && Number.isFinite(parsedWidth)
            ? Math.round(parsedWidth)
            : undefined,
        height:
          parsedHeight !== undefined && Number.isFinite(parsedHeight)
            ? Math.round(parsedHeight)
            : undefined,
        store: deps.mediaStore,
      })
      return c.json({ image }, 201)
    } catch (err) {
      if (err instanceof ChatImageValidationError) {
        return c.json({ error: { code: err.code, message: err.message } }, err.status)
      }
      throw err
    }
  })

  routes.get('/bots/:botId/images/:imageId', async (c) => {
    const user = c.get('user')
    const botId = c.req.param('botId')
    const imageId = c.req.param('imageId')
    const authError = await verifyBotAccess(botId, user.id)
    if (authError) return authError

    if (!deps.mediaStore) {
      return c.json(
        { error: { code: 'MEDIA_UNAVAILABLE', message: 'Media storage is not configured.' } },
        503,
      )
    }

    if (!isSafeChatImageId(imageId)) {
      return c.json({ error: { code: 'INVALID_IMAGE_ID', message: 'Invalid image ID.' } }, 400)
    }

    const storageKey = buildChatImageStorageKey(botId, imageId)
    const meta = await deps.mediaStore.head(storageKey)
    if (!meta) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Image not found.' } }, 404)
    }

    const loaded = await readChatImageBytes({ botId, imageId, store: deps.mediaStore })
    if (!loaded) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Image not found.' } }, 404)
    }

    const headers = new Headers()
    headers.set('Content-Type', loaded.mimeType)
    headers.set('Content-Length', String(loaded.size))
    headers.set('Cache-Control', 'private, max-age=31536000, immutable')
    headers.set('X-Content-Type-Options', 'nosniff')
    headers.set('Content-Security-Policy', 'sandbox')
    if (loaded.etag) headers.set('ETag', loaded.etag)
    return new Response(toResponseBody(loaded.bytes), { status: 200, headers })
  })

  return routes
}
