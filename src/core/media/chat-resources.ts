import type { ChatImageMimeType, ChatImageRefDTO } from '../actor/protocol'
import type { MediaObjectStore } from './store'

export const CHAT_IMAGE_REF_PREFIX = 'agora-chat-image:'
export const MAX_CHAT_IMAGES_PER_MESSAGE = 4
export const MAX_CHAT_IMAGE_BYTES = 10 * 1024 * 1024

export const CHAT_IMAGE_MIME_TO_EXT: Record<ChatImageMimeType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
}

const EXT_TO_CHAT_IMAGE_MIME: Record<string, ChatImageMimeType> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
}

const SAFE_BOT_ID_RE = /^[a-zA-Z0-9_-]{1,120}$/
const SAFE_CHAT_IMAGE_ID_RE = /^[a-zA-Z0-9_-]{8,80}\.(jpg|png|webp|gif|avif)$/

export function isSafeBotId(botId: string): boolean {
  if (!botId || botId.includes('..') || botId.includes('/') || botId.includes('\\')) return false
  return SAFE_BOT_ID_RE.test(botId)
}

export function isSafeChatImageId(imageId: string): boolean {
  if (!imageId || imageId.includes('..') || imageId.includes('/') || imageId.includes('\\')) {
    return false
  }
  if (imageId.includes('%') || imageId.includes('\0')) return false
  return SAFE_CHAT_IMAGE_ID_RE.test(imageId)
}

export function mimeFromChatImageId(imageId: string): ChatImageMimeType | null {
  if (!isSafeChatImageId(imageId)) return null
  const ext = imageId.slice(imageId.lastIndexOf('.') + 1).toLowerCase()
  return EXT_TO_CHAT_IMAGE_MIME[ext] ?? null
}

export function sniffChatImageMime(bytes: Uint8Array): ChatImageMimeType | null {
  if (bytes.length < 12) return null
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  // PNG: 89 50 4E 47
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png'
  }
  // GIF: GIF8
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
    return 'image/gif'
  }
  // WebP: RIFF....WEBP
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
  // AVIF: ....ftypavif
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

export function buildChatImageStorageKey(botId: string, imageId: string): string {
  if (!isSafeBotId(botId)) throw new Error('Invalid bot ID')
  if (!isSafeChatImageId(imageId)) throw new Error('Invalid chat image ID')
  return `chat/${botId}/${imageId}`
}

export function buildChatImageUrl(botId: string, imageId: string): string {
  return `/api/bots/${encodeURIComponent(botId)}/images/${encodeURIComponent(imageId)}`
}

export function toChatImageRef(imageId: string): string {
  if (!isSafeChatImageId(imageId)) throw new Error('Invalid chat image ID')
  return `${CHAT_IMAGE_REF_PREFIX}${imageId}`
}

export function imageIdFromChatRef(value: string): string | null {
  if (!value.startsWith(CHAT_IMAGE_REF_PREFIX)) return null
  const imageId = value.slice(CHAT_IMAGE_REF_PREFIX.length)
  return isSafeChatImageId(imageId) ? imageId : null
}

/**
 * Extracts a safe chat image ID from a bare ID, `agora-chat-image:` reference,
 * or `/api/bots/:botId/images/:imageId` URL. Rejects traversal or cross-bot URLs.
 */
export function resolveChatImageIdInput(raw: string, expectedBotId?: string): string | null {
  const value = raw.trim()
  if (!value) return null
  if (value.startsWith(CHAT_IMAGE_REF_PREFIX)) {
    return imageIdFromChatRef(value)
  }
  if (value.startsWith('/api/bots/')) {
    const match = /^\/api\/bots\/([^/]+)\/images\/([^/?#]+)$/.exec(value)
    if (!match) return null
    const urlBotId = decodeURIComponent(match[1] ?? '')
    const urlImageId = decodeURIComponent(match[2] ?? '')
    if (expectedBotId && urlBotId !== expectedBotId) return null
    return isSafeChatImageId(urlImageId) ? urlImageId : null
  }
  return isSafeChatImageId(value) ? value : null
}

async function readStreamToBytes(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = stream.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if (!value) continue
    total += value.byteLength
    chunks.push(value)
  }
  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return merged
}

export function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000
  let binary = ''
  for (let i = 0; i < bytes.byteLength; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.byteLength))
    binary += String.fromCharCode(...slice)
  }
  return btoa(binary)
}

export class ChatImageValidationError extends Error {
  constructor(
    public readonly code:
      | 'INVALID_BOT_ID'
      | 'EMPTY_FILE'
      | 'FILE_TOO_LARGE'
      | 'UNSUPPORTED_IMAGE_TYPE'
      | 'INVALID_IMAGE_ID',
    message: string,
    public readonly status: 400 | 413 | 415 = 400,
  ) {
    super(message)
    this.name = 'ChatImageValidationError'
  }
}

export async function storeChatImage(params: {
  botId: string
  bytes: Uint8Array
  declaredMime?: string
  fileName?: string
  width?: number
  height?: number
  store: MediaObjectStore
}): Promise<ChatImageRefDTO> {
  const { botId, bytes, fileName, width, height, store } = params
  if (!isSafeBotId(botId)) {
    throw new ChatImageValidationError('INVALID_BOT_ID', 'Invalid bot ID.', 400)
  }
  if (bytes.byteLength === 0) {
    throw new ChatImageValidationError('EMPTY_FILE', 'Image file is empty.', 400)
  }
  if (bytes.byteLength > MAX_CHAT_IMAGE_BYTES) {
    throw new ChatImageValidationError(
      'FILE_TOO_LARGE',
      `Image exceeds maximum size (${Math.round(MAX_CHAT_IMAGE_BYTES / (1024 * 1024))}MB).`,
      413,
    )
  }

  const sniffed = sniffChatImageMime(bytes)
  if (!sniffed) {
    throw new ChatImageValidationError(
      'UNSUPPORTED_IMAGE_TYPE',
      'Unsupported image format. Allowed: PNG, JPEG, WebP, GIF, AVIF.',
      415,
    )
  }

  const ext = CHAT_IMAGE_MIME_TO_EXT[sniffed]
  const id = `${crypto.randomUUID().replace(/-/g, '')}.${ext}`
  const storageKey = buildChatImageStorageKey(botId, id)
  await store.put(storageKey, bytes, sniffed)

  const trimmedName = fileName?.trim().slice(0, 180)
  return {
    id,
    url: buildChatImageUrl(botId, id),
    mimeType: sniffed,
    size: bytes.byteLength,
    ...(trimmedName ? { name: trimmedName } : {}),
    ...(typeof width === 'number' && Number.isInteger(width) && width > 0 ? { width } : {}),
    ...(typeof height === 'number' && Number.isInteger(height) && height > 0 ? { height } : {}),
  }
}

export async function readChatImageBytes(params: {
  botId: string
  imageId: string
  store: MediaObjectStore
}): Promise<{
  bytes: Uint8Array
  mimeType: ChatImageMimeType
  size: number
  etag?: string
} | null> {
  const { botId, imageId, store } = params
  if (!isSafeBotId(botId) || !isSafeChatImageId(imageId)) return null
  const storageKey = buildChatImageStorageKey(botId, imageId)
  const obj = await store.get(storageKey)
  if (!obj) return null
  const bytes = obj.body instanceof Uint8Array ? obj.body : await readStreamToBytes(obj.body)
  const mimeType =
    (obj.contentType in CHAT_IMAGE_MIME_TO_EXT
      ? (obj.contentType as ChatImageMimeType)
      : mimeFromChatImageId(imageId)) ?? 'image/png'
  return {
    bytes,
    mimeType,
    size: bytes.byteLength,
    etag: obj.etag,
  }
}

export async function readChatImageAsBase64(params: {
  botId: string
  imageId: string
  store: MediaObjectStore
}): Promise<{ data: string; mimeType: ChatImageMimeType; size: number } | null> {
  const loaded = await readChatImageBytes(params)
  if (!loaded) return null
  return {
    data: uint8ToBase64(loaded.bytes),
    mimeType: loaded.mimeType,
    size: loaded.size,
  }
}

export type ChatUserInputPart =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: ChatImageMimeType }

/**
 * Builds model-ready user input content keeping only lightweight `agora-chat-image:`
 * references (never raw base64) inside pi-durable entries.
 */
export function buildChatUserInputContent(
  text: string,
  images?: readonly ChatImageRefDTO[],
): string | ChatUserInputPart[] {
  const cleanText = text.trim()
  const validImages = (images ?? [])
    .filter((img) => isSafeChatImageId(img.id))
    .slice(0, MAX_CHAT_IMAGES_PER_MESSAGE)
  if (validImages.length === 0) return cleanText

  const parts: ChatUserInputPart[] = []
  if (cleanText) {
    parts.push({ type: 'text', text: cleanText })
  }
  for (const img of validImages) {
    parts.push({
      type: 'image',
      data: toChatImageRef(img.id),
      mimeType: img.mimeType,
    })
  }
  return parts
}
