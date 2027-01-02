import type { Extension } from '@earendil-works/pi-durable'
import type { ChatImageMimeType } from './protocol'
import type { MediaObjectStore } from '../media/store'
import { defineExtension, defineTool } from '@earendil-works/pi-durable'
import {
  buildChatImageStorageKey,
  CHAT_IMAGE_MIME_TO_EXT,
  mimeFromChatImageId,
  resolveChatImageIdInput,
  toChatImageRef,
} from '../media/chat-resources'

export interface ChatImageExtensionDeps {
  botId: string
  mediaStore?: MediaObjectStore
}

/**
 * Registers the `read_chat_image` tool so a Bot can re-inspect images uploaded
 * earlier in its private conversation by `imageId`.
 *
 * Returns a lightweight `agora-chat-image:<id>` reference rather than raw base64;
 * `withChatImageHydration` expands it right before the LLM call.
 */
export function createChatImageExtension(deps: ChatImageExtensionDeps): Extension {
  const readChatImageTool = defineTool({
    name: 'read_chat_image',
    description:
      'Re-inspect an image previously uploaded in this Bot private conversation by its imageId (or image reference URL). Returns a visual reference hydrated for vision-capable models.',
    parameters: {
      type: 'object',
      required: ['imageId'],
      properties: {
        imageId: {
          type: 'string',
          description:
            'Image ID (e.g. "a1b2c3...png"), "agora-chat-image:<id>", or "/api/bots/<botId>/images/<id>"',
        },
      },
    } as const,
    replay: 'safe',
    execute: async (args) => {
      const argRecord = args && typeof args === 'object' ? (args as Record<string, unknown>) : {}
      const rawId = typeof argRecord.imageId === 'string' ? argRecord.imageId : ''
      const imageId = resolveChatImageIdInput(rawId, deps.botId)
      if (!imageId) {
        return {
          output: [
            {
              type: 'text' as const,
              text: JSON.stringify({
                ok: false,
                error: 'Invalid chat imageId or cross-bot reference rejected.',
              }),
            },
          ],
          isError: true,
        }
      }

      if (!deps.mediaStore) {
        return {
          output: [
            {
              type: 'text' as const,
              text: JSON.stringify({
                ok: false,
                error: 'Media storage is not configured.',
              }),
            },
          ],
          isError: true,
        }
      }

      const storageKey = buildChatImageStorageKey(deps.botId, imageId)
      const meta = await deps.mediaStore.head(storageKey)
      if (!meta) {
        return {
          output: [
            {
              type: 'text' as const,
              text: JSON.stringify({
                ok: false,
                error: `Chat image not found: ${imageId}`,
              }),
            },
          ],
          isError: true,
        }
      }

      const mimeType: ChatImageMimeType =
        (meta.contentType in CHAT_IMAGE_MIME_TO_EXT
          ? (meta.contentType as ChatImageMimeType)
          : mimeFromChatImageId(imageId)) ?? 'image/png'

      return {
        output: [
          {
            type: 'image' as const,
            data: toChatImageRef(imageId),
            mimeType,
          },
        ],
      }
    },
  })

  return defineExtension({
    name: 'agora-chat-images',
    tools: [readChatImageTool],
  })
}
