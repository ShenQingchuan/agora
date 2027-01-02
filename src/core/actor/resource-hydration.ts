import type { Api, Context, Message, Model, MutableModels } from '@earendil-works/pi-ai'
import type { ChatImageMimeType } from './protocol'
import type { MediaObjectStore } from '../media/store'
import { lazyStream } from '@earendil-works/pi-ai/api/lazy'
import {
  CHAT_IMAGE_REF_PREFIX,
  imageIdFromChatRef,
  readChatImageAsBase64,
} from '../media/chat-resources'

export interface ChatImageHydrationReader {
  readImage: (imageId: string) => Promise<{ data: string; mimeType: ChatImageMimeType } | null>
}

export function createStoreChatImageReader(
  botId: string,
  mediaStore: MediaObjectStore,
): ChatImageHydrationReader {
  return {
    async readImage(imageId) {
      const loaded = await readChatImageAsBase64({ botId, imageId, store: mediaStore })
      if (!loaded) return null
      return { data: loaded.data, mimeType: loaded.mimeType }
    },
  }
}

/**
 * Wraps a pi-ai `MutableModels` instance so lightweight `agora-chat-image:<id>` references
 * stored in durable entries and tool results are hydrated into base64 image parts ONLY
 * immediately before sending a request to the model provider.
 *
 * Never mutates persisted entries, and gracefully substitutes text placeholders when the
 * target model does not support image input or the underlying R2 object is unavailable.
 */
export function withChatImageHydration(
  models: MutableModels,
  reader: ChatImageHydrationReader,
): MutableModels {
  return new Proxy(models, {
    get(target, property) {
      if (property === 'stream') {
        return (
          model: Model<Api>,
          context: Context,
          options?: Parameters<MutableModels['stream']>[2],
        ) =>
          lazyStream(
            model,
            async () =>
              target.stream(model, await hydrateChatImageContext(context, model, reader), options),
            undefined,
            options?.signal,
          )
      }
      if (property === 'streamSimple') {
        return (
          model: Model<Api>,
          context: Context,
          options?: Parameters<MutableModels['streamSimple']>[2],
        ) =>
          lazyStream(
            model,
            async () =>
              target.streamSimple(
                model,
                await hydrateChatImageContext(context, model, reader),
                options,
              ),
            undefined,
            options?.signal,
          )
      }
      if (property === 'complete') {
        return async (
          model: Model<Api>,
          context: Context,
          options?: Parameters<MutableModels['complete']>[2],
        ) => target.complete(model, await hydrateChatImageContext(context, model, reader), options)
      }
      if (property === 'completeSimple') {
        return async (
          model: Model<Api>,
          context: Context,
          options?: Parameters<MutableModels['completeSimple']>[2],
        ) =>
          target.completeSimple(
            model,
            await hydrateChatImageContext(context, model, reader),
            options,
          )
      }
      const value = Reflect.get(target, property, target) as unknown
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
}

export async function hydrateChatImageContext(
  context: Context,
  model: Model<Api>,
  reader: ChatImageHydrationReader,
): Promise<Context> {
  const messages = await Promise.all(
    context.messages.map((message) => hydrateMessage(message, model, reader)),
  )
  return {
    ...context,
    messages,
  }
}

async function hydrateMessage(
  message: Message,
  model: Model<Api>,
  reader: ChatImageHydrationReader,
): Promise<Message> {
  if (
    (message.role !== 'user' && message.role !== 'toolResult') ||
    typeof message.content === 'string'
  ) {
    return message
  }

  const supportsImage = Array.isArray(model.input) && model.input.includes('image')
  let changed = false

  const content = await Promise.all(
    message.content.map(async (part) => {
      if (part.type !== 'image' || !part.data.startsWith(CHAT_IMAGE_REF_PREFIX)) {
        return part
      }

      changed = true
      const imageId = imageIdFromChatRef(part.data)
      if (!imageId) {
        return {
          type: 'text' as const,
          text: '[图片引用无效，无法加载。]',
        }
      }

      if (!supportsImage) {
        return {
          type: 'text' as const,
          text: `[图片 ${imageId}：当前模型不支持图片输入，无法查看图片内容。]`,
        }
      }

      try {
        const loaded = await reader.readImage(imageId)
        if (!loaded) {
          return {
            type: 'text' as const,
            text: `[图片 ${imageId}：图片文件不存在或已过期，无法读取。]`,
          }
        }
        return {
          type: 'image' as const,
          data: loaded.data,
          mimeType: loaded.mimeType,
        }
      } catch {
        return {
          type: 'text' as const,
          text: `[图片 ${imageId}：图片读取失败，请稍后重试。]`,
        }
      }
    }),
  )

  return changed ? { ...message, content } : message
}
