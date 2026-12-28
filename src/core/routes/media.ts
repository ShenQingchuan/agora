import type { AgoraAppDeps, AgoraHonoEnv } from './context'
import { Hono } from 'hono'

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

  return routes
}
