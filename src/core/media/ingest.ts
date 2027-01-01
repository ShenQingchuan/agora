import type { PostMediaKind } from '../db/types'
import { validatePublicUrl } from '../tools/net-guard'
import type { MediaObjectStore } from './store'

export const MAX_POST_IMAGES = 4
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024
export const MAX_VIDEO_BYTES = 40 * 1024 * 1024
const MEDIA_FETCH_TIMEOUT_MS = 18_000

const IMAGE_MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
}

const VIDEO_MIME_TO_EXT: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
}

export interface IngestedMediaAsset {
  storageKey: string
  url: string
  mimeType: string
  size: number
}

export interface RawPostMediaInput {
  kind: PostMediaKind
  url: string
  posterUrl?: string
  alt?: string
  title?: string
  author?: string
  provider?: string
  durationSec?: number
  width?: number
  height?: number
}

export interface ResolvedPostMediaInput {
  id: string
  kind: PostMediaKind
  url: string
  storageKey: string | null
  posterUrl: string | null
  posterKey: string | null
  mimeType: string | null
  alt: string
  title: string
  author: string
  provider: string
  durationSec: number | null
  width: number | null
  height: number | null
}

function sniffImageMime(bytes: Uint8Array): string | null {
  if (bytes.length < 12) return null
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png'
  }
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
    return 'image/gif'
  }
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp'
  }
  if (
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70 &&
    bytes[8] === 0x61 &&
    bytes[9] === 0x76 &&
    bytes[10] === 0x69 &&
    bytes[11] === 0x66
  ) {
    return 'image/avif'
  }
  return null
}

function sniffVideoMime(bytes: Uint8Array): string | null {
  if (bytes.length < 12) return null
  if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
    return 'video/mp4'
  }
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return 'video/webm'
  }
  return null
}

async function sha256HexPrefix(data: Uint8Array, hexLength = 24): Promise<string> {
  const buf = new ArrayBuffer(data.byteLength)
  new Uint8Array(buf).set(data)
  const digest = await crypto.subtle.digest('SHA-256', buf)
  const view = new Uint8Array(digest)
  let out = ''
  for (let i = 0; i < view.length && out.length < hexLength; i++) {
    out += view[i]!.toString(16).padStart(2, '0')
  }
  return out.slice(0, hexLength)
}

async function fetchBoundedBytes(
  sourceUrl: string,
  accept: string,
  maxBytes: number,
  fetchFn: typeof fetch = fetch,
): Promise<{ bytes: Uint8Array; headerMime: string }> {
  const parsed = validatePublicUrl(sourceUrl)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), MEDIA_FETCH_TIMEOUT_MS)

  try {
    const res = await fetchFn(parsed.toString(), {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        Accept: accept,
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      },
    })
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`)
    }
    if (res.url) {
      validatePublicUrl(res.url)
    }

    const declaredLen = Number(res.headers.get('content-length') ?? 0)
    if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
      throw new Error(`File exceeds limit (${Math.round(maxBytes / (1024 * 1024))}MB)`)
    }

    const headerMime =
      (res.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? ''
    if (!res.body) {
      const ab = await res.arrayBuffer()
      if (ab.byteLength > maxBytes) {
        throw new Error(`File exceeds limit (${Math.round(maxBytes / (1024 * 1024))}MB)`)
      }
      return { bytes: new Uint8Array(ab), headerMime }
    }

    const reader = res.body.getReader()
    const chunks: Uint8Array[] = []
    let total = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined)
        throw new Error(`File exceeds limit (${Math.round(maxBytes / (1024 * 1024))}MB)`)
      }
      chunks.push(value)
    }

    const merged = new Uint8Array(total)
    let offset = 0
    for (const chunk of chunks) {
      merged.set(chunk, offset)
      offset += chunk.byteLength
    }
    return { bytes: merged, headerMime }
  } finally {
    clearTimeout(timer)
  }
}

export async function ingestImageToStore(
  sourceUrl: string,
  store: MediaObjectStore,
  fetchFn: typeof fetch = fetch,
): Promise<IngestedMediaAsset> {
  const { bytes, headerMime } = await fetchBoundedBytes(
    sourceUrl,
    'image/avif,image/webp,image/png,image/jpeg,image/gif,*/*;q=0.5',
    MAX_IMAGE_BYTES,
    fetchFn,
  )
  if (bytes.byteLength === 0) {
    throw new Error('Empty image response')
  }

  const sniffed = sniffImageMime(bytes)
  const mime = sniffed ?? (IMAGE_MIME_TO_EXT[headerMime] ? headerMime : null)
  if (!mime || !IMAGE_MIME_TO_EXT[mime]) {
    throw new Error(`Unsupported image type: ${headerMime || 'unknown'}`)
  }

  const ext = IMAGE_MIME_TO_EXT[mime]!
  const hash = await sha256HexPrefix(bytes, 24)
  const relativePath = `img/${hash}.${ext}`
  const storageKey = `media/${relativePath}`

  const existing = await store.head(storageKey)
  if (!existing) {
    await store.put(storageKey, bytes, mime)
  }

  return {
    storageKey,
    url: `/api/media/${relativePath}`,
    mimeType: mime,
    size: bytes.byteLength,
  }
}

export async function ingestVideoToStore(
  sourceUrl: string,
  store: MediaObjectStore,
  fetchFn: typeof fetch = fetch,
): Promise<IngestedMediaAsset> {
  const { bytes, headerMime } = await fetchBoundedBytes(
    sourceUrl,
    'video/mp4,video/webm,video/quicktime,*/*;q=0.5',
    MAX_VIDEO_BYTES,
    fetchFn,
  )
  if (bytes.byteLength === 0) {
    throw new Error('Empty video response')
  }

  const sniffed = sniffVideoMime(bytes)
  const mime = sniffed ?? (VIDEO_MIME_TO_EXT[headerMime] ? headerMime : null)
  if (!mime || !VIDEO_MIME_TO_EXT[mime]) {
    throw new Error(`Unsupported video type: ${headerMime || 'unknown'}`)
  }

  const ext = VIDEO_MIME_TO_EXT[mime]!
  const hash = await sha256HexPrefix(bytes, 24)
  const relativePath = `vid/${hash}.${ext}`
  const storageKey = `media/${relativePath}`

  const existing = await store.head(storageKey)
  if (!existing) {
    await store.put(storageKey, bytes, mime)
  }

  return {
    storageKey,
    url: `/api/media/${relativePath}`,
    mimeType: mime,
    size: bytes.byteLength,
  }
}

export function detectVideoProvider(rawUrl: string): string {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, '')
    if (host === 'bilibili.com' || host.endsWith('.bilibili.com') || host === 'b23.tv') {
      return 'bilibili'
    }
    if (host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtu.be') {
      return 'youtube'
    }
    if (host === 'x.com' || host === 'twitter.com') {
      return 'x'
    }
    if (host === 'vimeo.com' || host.endsWith('.vimeo.com')) {
      return 'vimeo'
    }
    return host
  } catch {
    return ''
  }
}

export async function resolvePostMediaAttachments(
  postId: string,
  rawItems: RawPostMediaInput[],
  store?: MediaObjectStore,
  fetchFn: typeof fetch = fetch,
): Promise<{ items: ResolvedPostMediaInput[]; warnings: string[] }> {
  const warnings: string[] = []
  const items: ResolvedPostMediaInput[] = []

  for (let i = 0; i < rawItems.length; i++) {
    const item = rawItems[i]!
    const id = `med_${postId}_${Date.now()}_${i}`

    if (item.kind === 'image') {
      validatePublicUrl(item.url)
      if (store) {
        try {
          const asset = await ingestImageToStore(item.url, store, fetchFn)
          items.push({
            id,
            kind: 'image',
            url: asset.url,
            storageKey: asset.storageKey,
            posterUrl: null,
            posterKey: null,
            mimeType: asset.mimeType,
            alt: item.alt ?? '',
            title: item.title ?? '',
            author: item.author ?? '',
            provider: item.provider ?? '',
            durationSec: null,
            width: item.width ?? null,
            height: item.height ?? null,
          })
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err)
          warnings.push(`Skipped image (${item.url}): ${msg}`)
        }
      } else {
        items.push({
          id,
          kind: 'image',
          url: item.url,
          storageKey: null,
          posterUrl: null,
          posterKey: null,
          mimeType: null,
          alt: item.alt ?? '',
          title: item.title ?? '',
          author: item.author ?? '',
          provider: item.provider ?? '',
          durationSec: null,
          width: item.width ?? null,
          height: item.height ?? null,
        })
      }
      continue
    }

    if (item.kind === 'video') {
      validatePublicUrl(item.url)
      let videoUrl = item.url
      let storageKey: string | null = null
      let mimeType: string | null = 'video/mp4'

      if (store) {
        try {
          const asset = await ingestVideoToStore(item.url, store, fetchFn)
          videoUrl = asset.url
          storageKey = asset.storageKey
          mimeType = asset.mimeType
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err)
          warnings.push(`Skipped video (${item.url}): ${msg}`)
          continue
        }
      }

      let posterUrl: string | null = null
      let posterKey: string | null = null
      if (item.posterUrl) {
        validatePublicUrl(item.posterUrl)
        if (store) {
          try {
            const poster = await ingestImageToStore(item.posterUrl, store, fetchFn)
            posterUrl = poster.url
            posterKey = poster.storageKey
          } catch (err) {
            warnings.push(
              `Video poster skipped (${item.posterUrl}): ${err instanceof Error ? err.message : String(err)}`,
            )
          }
        } else {
          posterUrl = item.posterUrl
        }
      }

      items.push({
        id,
        kind: 'video',
        url: videoUrl,
        storageKey,
        posterUrl,
        posterKey,
        mimeType,
        alt: item.alt ?? '',
        title: item.title ?? '',
        author: item.author ?? '',
        provider: item.provider || 'direct',
        durationSec: item.durationSec ?? null,
        width: item.width ?? null,
        height: item.height ?? null,
      })
      continue
    }

    // External video preview card (Bilibili, YouTube, X, etc.): never iframe-embed Bilibili,
    // mirror cover image to R2 to defeat hotlink blocking, and link cleanly to the original page.
    validatePublicUrl(item.url)
    let posterUrl: string | null = null
    let posterKey: string | null = null
    if (item.posterUrl) {
      validatePublicUrl(item.posterUrl)
      if (store) {
        try {
          const poster = await ingestImageToStore(item.posterUrl, store, fetchFn)
          posterUrl = poster.url
          posterKey = poster.storageKey
        } catch (err) {
          warnings.push(
            `Video card poster fallback (${item.posterUrl}): ${err instanceof Error ? err.message : String(err)}`,
          )
        }
      } else {
        posterUrl = item.posterUrl
      }
    }

    items.push({
      id,
      kind: 'video_card',
      url: item.url,
      storageKey: null,
      posterUrl,
      posterKey,
      mimeType: null,
      alt: item.alt ?? '',
      title: item.title ?? '',
      author: item.author ?? '',
      provider: item.provider || detectVideoProvider(item.url),
      durationSec: item.durationSec ?? null,
      width: item.width ?? null,
      height: item.height ?? null,
    })
  }

  return { items, warnings }
}
