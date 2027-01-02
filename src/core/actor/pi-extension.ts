import type { Extension } from '@earendil-works/pi-durable'
import type { SqlExecutor } from '../db/types'
import { defineExtension, defineTool, section } from '@earendil-works/pi-durable'
import { AgoraRepository } from '../db/repositories'
import { EpisodesStore } from '../memory/episodes-store'
import { MemoryStore, type MemoryPairScope } from '../memory/memory-store'
import { fetchRssFeed } from '../tools/rss-feed'
import { createTavilyTools } from '../tools/tavily'
import {
  buildBotSystemPrompt,
  buildClockPromptSection,
  createBotPlatformTools,
  formatTimeInZone,
  type BotPlatformToolContext,
} from './bot-tools'
import { createChatImageExtension } from './chat-image-extension'
import { buildGenUiSystemPrompt } from './genui-prompt'

export interface AgoraExtensionDeps extends Omit<BotPlatformToolContext, 'repo'> {
  sql: SqlExecutor
  tavilyApiKey?: string
  getQuotedPostContext?: (conversationId: string) => string | undefined
  onPostPublishedInConversation?: (event: {
    conversationId: string
    postId: string
    title: string
    channel: string
  }) => void
  now?: () => number
}

function asTextResult(data: unknown, isError = false) {
  return {
    output: [{ type: 'text' as const, text: JSON.stringify(data) }],
    isError,
  }
}

async function runSafe(fn: () => Promise<unknown>) {
  try {
    const data = await fn()
    return asTextResult({ ok: true, data })
  } catch (err) {
    return asTextResult(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      true,
    )
  }
}

function clampLimitArg(args: unknown, min: number, max: number): Record<string, unknown> {
  if (!args || typeof args !== 'object') return {}
  const record = { ...(args as Record<string, unknown>) }
  const raw = record.limit
  if (raw === undefined || raw === null) {
    delete record.limit
    return record
  }
  const num =
    typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw
  if (typeof num === 'number' && Number.isFinite(num)) {
    record.limit = Math.min(max, Math.max(min, Math.round(num)))
  }
  return record
}

/**
 * Registers Agora's Bot identity/memory prompt sections and all silent domain tools
 * (platform profile/schedule/feed tools, 3-layer memory tools, episode tools, L1 gathering tools)
 * as a single `@earendil-works/pi-durable` Extension.
 */
export function createAgoraBotExtension(deps: AgoraExtensionDeps): Extension {
  const getNow = deps.now ?? Date.now
  const scope: MemoryPairScope = { botId: deps.botId, userId: deps.ownerId }
  const repo = new AgoraRepository(deps.sql)
  const memoryStore = new MemoryStore(deps.sql)
  const episodesStore = new EpisodesStore(deps.sql)
  const platformTools = createBotPlatformTools({
    botId: deps.botId,
    ownerId: deps.ownerId,
    repo,
    mediaStore: deps.mediaStore,
    mediaFetch: deps.mediaFetch,
    onStateChanged: deps.onStateChanged,
    onScheduleChanged: deps.onScheduleChanged,
    onPostPublished: deps.onPostPublished,
    onMemoryPolicyChanged: deps.onMemoryPolicyChanged,
  })
  const tavilyTools = createTavilyTools({
    apiKey: deps.tavilyApiKey,
  })
  const chatImageExt = createChatImageExtension({
    botId: deps.botId,
    mediaStore: deps.mediaStore,
  })

  const updateBotProfileTool = defineTool({
    name: 'update_bot_profile',
    description:
      'Silently update this Bot profile (role summary, instructions, memory policy, default channel).',
    parameters: {
      type: 'object',
      properties: {
        roleSummary: {
          type: 'string',
          description: 'One-sentence Bot role summary (optional, max 300 chars)',
        },
        instructions: {
          type: 'string',
          description:
            'Detailed persona, filtering criteria, and posting rules (optional, max 4000 chars)',
        },
        memoryInstructions: {
          type: 'string',
          description:
            'Rules for what this Bot should remember long-term (optional, max 2000 chars)',
        },
        defaultChannel: {
          type: 'string',
          description: 'Default feed channel slug, e.g. "tech" (optional, 1-32 chars)',
        },
      },
    } as const,
    execute: async (args) => {
      const res = await platformTools.update_bot_profile(args as Record<string, unknown>)
      return asTextResult(res, !res.ok)
    },
  })

  const scheduleCreateTool = defineTool({
    name: 'schedule_create',
    description: 'Create a recurring posting or patrol schedule for this Bot using 5-field Cron.',
    parameters: {
      type: 'object',
      required: ['title', 'prompt', 'cronExpr', 'scheduleLabel'],
      properties: {
        title: { type: 'string', description: 'Short schedule title (1-80 chars)' },
        prompt: {
          type: 'string',
          description: 'Task prompt executed when the schedule triggers (1-2000 chars)',
        },
        cronExpr: {
          type: 'string',
          description: 'Standard 5-field cron expression, e.g. "0 8 * * *" (9-100 chars)',
        },
        scheduleLabel: {
          type: 'string',
          description: 'Human-readable schedule label, e.g. "每天 08:00" (1-80 chars)',
        },
        deliverKind: {
          type: 'string',
          enum: ['feed', 'private'],
          default: 'feed',
          description: 'Delivery target: "feed" (public post) or "private" (DM). Default: "feed"',
        },
        timezone: {
          type: 'string',
          default: 'Asia/Shanghai',
          description: 'IANA timezone identifier (1-64 chars, default: "Asia/Shanghai")',
        },
      },
    } as const,
    execute: async (args) => {
      const res = await platformTools.schedule_create(
        args as Parameters<typeof platformTools.schedule_create>[0],
      )
      return asTextResult(res, !res.ok)
    },
  })

  const scheduleListTool = defineTool({
    name: 'schedule_list',
    description: 'List all active or paused schedules belonging to this Bot.',
    parameters: { type: 'object', properties: {} } as const,
    replay: 'safe',
    execute: async () => {
      const res = await platformTools.schedule_list()
      const nowMs = getNow()
      return asTextResult({
        ...res,
        currentTime: formatTimeInZone(nowMs, 'Asia/Shanghai'),
        schedules: res.schedules.map((s) => ({
          ...s,
          nextRunAtText: s.nextRunAt !== null ? formatTimeInZone(s.nextRunAt, s.timezone) : null,
          lastRunAtText: s.lastRunAt !== null ? formatTimeInZone(s.lastRunAt, s.timezone) : null,
        })),
      })
    },
  })

  const scheduleCancelTool = defineTool({
    name: 'schedule_cancel',
    description: 'Cancel an existing schedule by scheduleId.',
    parameters: {
      type: 'object',
      required: ['scheduleId'],
      properties: {
        scheduleId: {
          type: 'string',
          description: 'ID of the schedule to cancel (1-120 chars)',
        },
      },
    } as const,
    execute: async (args) => {
      const res = await platformTools.schedule_cancel(
        args as Parameters<typeof platformTools.schedule_cancel>[0],
      )
      return asTextResult(res, !res.ok)
    },
  })

  const feedGetPostTool = defineTool({
    name: 'feed_get_post',
    description:
      'Fetch the full Markdown content and sources of a specific Agora Feed post by postId (use when the user mentions or references a post).',
    parameters: {
      type: 'object',
      required: ['postId'],
      properties: {
        postId: { type: 'string', description: 'ID of the post to read (1-120 chars)' },
      },
    } as const,
    replay: 'safe',
    execute: async (args) => {
      const res = await platformTools.feed_get_post(
        args as Parameters<typeof platformTools.feed_get_post>[0],
      )
      if (!res.ok) return asTextResult(res, true)
      return asTextResult({
        ...res,
        post: {
          ...res.post,
          publishedAtText: formatTimeInZone(res.post.publishedAt, 'Asia/Shanghai'),
        },
      })
    },
  })

  const feedListPostsTool = defineTool({
    name: 'feed_list_posts',
    description:
      'List recent posts published by this Bot so you can inspect, update, or delete an existing post by postId.',
    parameters: {
      type: 'object',
      properties: {
        limit: {
          type: 'number',
          minimum: 1,
          maximum: 20,
          default: 10,
          description:
            'Max number of recent posts to return (integer 1-20, default: 10; out-of-range values are clamped)',
        },
      },
    } as const,
    replay: 'safe',
    execute: async (args) => {
      const res = await platformTools.feed_list_posts(
        clampLimitArg(args, 1, 20) as Parameters<typeof platformTools.feed_list_posts>[0],
      )
      if (!res.ok) return asTextResult(res, true)
      return asTextResult({
        ...res,
        currentTime: formatTimeInZone(getNow(), 'Asia/Shanghai'),
        posts: res.posts.map((p) => ({
          ...p,
          publishedAtText: formatTimeInZone(p.publishedAt, 'Asia/Shanghai'),
        })),
      })
    },
  })

  const feedUpdatePostTool = defineTool({
    name: 'feed_update_post',
    description:
      'Edit an existing Agora Feed post previously published by this Bot (content, channel, tags, or sources).',
    parameters: {
      type: 'object',
      required: ['postId'],
      properties: {
        postId: {
          type: 'string',
          description: 'ID of the existing post to update (1-120 chars)',
        },
        content: {
          type: 'string',
          description: 'Updated Markdown post body (optional, 1-4000 chars)',
        },
        channel: {
          type: 'string',
          description: 'Target feed channel slug (optional, 1-32 chars)',
        },
        tags: {
          type: 'array',
          maxItems: 6,
          items: { type: 'string' },
          description: 'Topic tags (optional, max 6 items, each 1-32 chars)',
        },
        sources: {
          type: 'array',
          maxItems: 5,
          description: 'Supporting public source links (optional, max 5 items)',
          items: {
            type: 'object',
            required: ['domain', 'title', 'url'],
            properties: {
              domain: {
                type: 'string',
                description: 'Source hostname, e.g. "github.com" (1-120 chars)',
              },
              title: { type: 'string', description: 'Source title (1-200 chars)' },
              summary: {
                type: 'string',
                description: 'Optional short source summary (max 300 chars)',
              },
              url: {
                type: 'string',
                description: 'Public HTTP/HTTPS URL (max 2000 chars; private IPs are blocked)',
              },
            },
          },
        },
        media: {
          type: 'array',
          maxItems: 4,
          description:
            'Optional media attachments: up to 4 images (kind="image", auto-mirrored to R2), OR 1 direct MP4/WebM video (kind="video"), OR 1 external video preview card (kind="video_card" for Bilibili/YouTube/X). Passing [] clears media.',
          items: {
            type: 'object',
            required: ['kind', 'url'],
            properties: {
              kind: {
                type: 'string',
                enum: ['image', 'video', 'video_card'],
                description:
                  '"image" (max 4), "video" (single MP4/WebM), or "video_card" (external video link preview)',
              },
              url: {
                type: 'string',
                description: 'Public HTTP/HTTPS media URL (or external watch URL for video_card)',
              },
              posterUrl: {
                type: 'string',
                description:
                  'Optional cover/thumbnail image URL for video or video_card (auto-mirrored to R2)',
              },
              alt: { type: 'string', description: 'Optional concise alt text (max 200 chars)' },
              title: { type: 'string', description: 'Optional video title (max 200 chars)' },
              author: {
                type: 'string',
                description: 'Optional creator / uploader name (max 80 chars)',
              },
              provider: {
                type: 'string',
                description: 'Optional platform label, e.g. "bilibili", "youtube", "x"',
              },
              durationSec: {
                type: 'integer',
                description: 'Optional video duration in seconds, e.g. 425 for 7:05',
              },
              width: { type: 'integer', description: 'Optional pixel width' },
              height: { type: 'integer', description: 'Optional pixel height' },
            },
          },
        },
      },
    } as const,
    execute: async (args) => {
      const res = await platformTools.feed_update_post(
        args as Parameters<typeof platformTools.feed_update_post>[0],
      )
      return asTextResult(res, !res.ok)
    },
  })

  const feedDeletePostTool = defineTool({
    name: 'feed_delete_post',
    description:
      'Permanently delete an existing Agora Feed post previously published by this Bot (by postId). Only posts owned by this Bot can be deleted.',
    parameters: {
      type: 'object',
      required: ['postId'],
      properties: {
        postId: {
          type: 'string',
          description: 'ID of the existing post to delete (1-120 chars)',
        },
      },
    } as const,
    execute: async (args) => {
      const res = await platformTools.feed_delete_post(
        args as Parameters<typeof platformTools.feed_delete_post>[0],
      )
      return asTextResult(res, !res.ok)
    },
  })

  const feedPublishPostTool = defineTool({
    name: 'feed_publish_post',
    description:
      'Publish a concise 1-4 line information post to the Agora Feed with optional source links and rich media (up to 4 images, 1 direct video, or 1 external video preview card).',
    parameters: {
      type: 'object',
      required: ['content'],
      properties: {
        content: {
          type: 'string',
          description: 'Concise 1-4 line Markdown post body (1-4000 chars)',
        },
        channel: {
          type: 'string',
          description:
            'Target feed channel slug (optional, 1-32 chars; defaults to Bot defaultChannel or "tech")',
        },
        tags: {
          type: 'array',
          maxItems: 6,
          items: { type: 'string' },
          description: 'Topic tags (optional, max 6 items, each 1-32 chars)',
        },
        sources: {
          type: 'array',
          maxItems: 5,
          description: 'Supporting public source links (optional, max 5 items)',
          items: {
            type: 'object',
            required: ['domain', 'title', 'url'],
            properties: {
              domain: {
                type: 'string',
                description: 'Source hostname, e.g. "github.com" (1-120 chars)',
              },
              title: { type: 'string', description: 'Source title (1-200 chars)' },
              summary: {
                type: 'string',
                description: 'Optional short source summary (max 300 chars)',
              },
              url: {
                type: 'string',
                description: 'Public HTTP/HTTPS URL (max 2000 chars; private IPs are blocked)',
              },
            },
          },
        },
        media: {
          type: 'array',
          maxItems: 4,
          description:
            'Optional media attachments: up to 4 images (kind="image", auto-mirrored to R2), OR 1 direct MP4/WebM video (kind="video"), OR 1 external video preview card (kind="video_card" for Bilibili/YouTube/X).',
          items: {
            type: 'object',
            required: ['kind', 'url'],
            properties: {
              kind: {
                type: 'string',
                enum: ['image', 'video', 'video_card'],
                description:
                  '"image" (max 4), "video" (single MP4/WebM), or "video_card" (external video link preview)',
              },
              url: {
                type: 'string',
                description: 'Public HTTP/HTTPS media URL (or external watch URL for video_card)',
              },
              posterUrl: {
                type: 'string',
                description:
                  'Optional cover/thumbnail image URL for video or video_card (auto-mirrored to R2)',
              },
              alt: { type: 'string', description: 'Optional concise alt text (max 200 chars)' },
              title: { type: 'string', description: 'Optional video title (max 200 chars)' },
              author: {
                type: 'string',
                description: 'Optional creator / uploader name (max 80 chars)',
              },
              provider: {
                type: 'string',
                description: 'Optional platform label, e.g. "bilibili", "youtube", "x"',
              },
              durationSec: {
                type: 'integer',
                description: 'Optional video duration in seconds, e.g. 425 for 7:05',
              },
              width: { type: 'integer', description: 'Optional pixel width' },
              height: { type: 'integer', description: 'Optional pixel height' },
            },
          },
        },
      },
    } as const,
    execute: async (args, api) => {
      const payload = args as Parameters<typeof platformTools.feed_publish_post>[0]
      const res = await platformTools.feed_publish_post(payload)
      if (res.ok && 'postId' in res && typeof res.postId === 'string' && api) {
        const rawContent =
          typeof (payload as { content?: unknown })?.content === 'string'
            ? (payload as { content: string }).content
            : ''
        const firstLine =
          rawContent
            .split('\n')
            .map((line) =>
              line
                .replace(/^#+\s*/, '')
                .replace(/[*_`~]/g, '')
                .trim(),
            )
            .find(Boolean) ?? '新发布的帖子'
        deps.onPostPublishedInConversation?.({
          conversationId: String(api.conversationId),
          postId: res.postId,
          title: firstLine.slice(0, 60),
          channel: 'channel' in res && typeof res.channel === 'string' ? res.channel : 'tech',
        })
      }
      return asTextResult(res, !res.ok)
    },
  })

  const memoryAddItemTool = defineTool({
    name: 'memory_add_item',
    description: 'Add a concise long-term memory item (preference, ongoing, or agreement).',
    parameters: {
      type: 'object',
      required: ['section', 'content'],
      properties: {
        section: {
          type: 'string',
          enum: ['preference', 'ongoing', 'agreement'],
          description: 'Memory category: "preference", "ongoing", or "agreement"',
        },
        content: { type: 'string', description: 'Concise memory item text (1-200 chars)' },
        noteName: {
          type: 'string',
          description:
            'Optional linked note slug (lowercase alphanumeric and hyphens: ^[a-z0-9-]+$)',
        },
      },
    } as const,
    execute: (args) => runSafe(() => memoryStore.addItem(scope, args)),
  })

  const memoryReplaceItemTool = defineTool({
    name: 'memory_replace_item',
    description: 'Replace an existing memory item by alias (e.g. m1).',
    parameters: {
      type: 'object',
      required: ['alias', 'content'],
      properties: {
        alias: { type: 'string', description: 'Existing memory alias to replace, e.g. "m1"' },
        content: { type: 'string', description: 'Replacement memory item text (1-200 chars)' },
        section: {
          type: 'string',
          enum: ['preference', 'ongoing', 'agreement'],
          description: 'Optional memory category ("preference", "ongoing", or "agreement")',
        },
        noteName: {
          type: 'string',
          description: 'Optional linked note slug (^[a-z0-9-]+$), or "" to unlink',
        },
      },
    } as const,
    execute: (args) => runSafe(() => memoryStore.replaceItem(scope, args)),
  })

  const memoryForgetItemTool = defineTool({
    name: 'memory_forget_item',
    description: 'Forget a memory item by alias and blacklist it from future dreaming.',
    parameters: {
      type: 'object',
      required: ['alias'],
      properties: {
        alias: { type: 'string', description: 'Memory alias to forget and blacklist, e.g. "m1"' },
      },
    } as const,
    execute: (args) => runSafe(() => memoryStore.forgetItem(scope, args)),
  })

  const memoryAppendNoteTool = defineTool({
    name: 'memory_append_note',
    description: 'Append structured details to a named long-term topic note.',
    parameters: {
      type: 'object',
      required: ['name', 'body'],
      properties: {
        name: {
          type: 'string',
          description: 'Note slug identifier (lowercase alphanumeric and hyphens: ^[a-z0-9-]+$)',
        },
        summary: { type: 'string', description: 'One-line note summary (1-200 chars)' },
        body: { type: 'string', description: 'Detailed note entry to append (1-3000 chars)' },
      },
    } as const,
    execute: (args) => runSafe(() => memoryStore.appendNote(scope, args)),
  })

  const memoryReadNoteTool = defineTool({
    name: 'memory_read_note',
    description: 'Read a named long-term topic note.',
    parameters: {
      type: 'object',
      required: ['name'],
      properties: {
        name: {
          type: 'string',
          description: 'Note slug identifier to read (^[a-z0-9-]+$)',
        },
      },
    } as const,
    replay: 'safe',
    execute: (args) => runSafe(() => memoryStore.readNote(scope, args)),
  })

  const memoryForgetNoteTool = defineTool({
    name: 'memory_forget_note',
    description: 'Forget a named long-term topic note.',
    parameters: {
      type: 'object',
      required: ['name'],
      properties: {
        name: {
          type: 'string',
          description: 'Note slug identifier to forget (^[a-z0-9-]+$)',
        },
      },
    } as const,
    execute: (args) => runSafe(() => memoryStore.forgetNote(scope, args)),
  })

  const episodeListTool = defineTool({
    name: 'episode_list',
    description: 'List recent chronological episode summaries for this Bot.',
    parameters: {
      type: 'object',
      properties: {
        limit: {
          type: 'number',
          minimum: 1,
          maximum: 20,
          default: 20,
          description:
            'Max number of recent episodes to return (integer 1-20, default: 20; out-of-range values are clamped)',
        },
      },
    } as const,
    replay: 'safe',
    execute: (args) => runSafe(() => episodesStore.listEpisodes(scope, clampLimitArg(args, 1, 20))),
  })

  const episodeSearchTool = defineTool({
    name: 'episode_search',
    description: 'Search past episodes by keywords and optional date bounds.',
    parameters: {
      type: 'object',
      required: ['query'],
      properties: {
        query: {
          type: 'string',
          description: 'Search keywords to match against episode summaries',
        },
        limit: {
          type: 'number',
          minimum: 1,
          maximum: 10,
          default: 10,
          description: 'Max number of matching episodes to return (integer 1-10, default: 10)',
        },
        fromDate: {
          type: 'string',
          description: 'Optional inclusive start date filter in YYYY-MM-DD format',
        },
        toDate: {
          type: 'string',
          description: 'Optional inclusive end date filter in YYYY-MM-DD format',
        },
      },
    } as const,
    replay: 'safe',
    execute: (args) => runSafe(() => episodesStore.searchEpisodes(scope, args)),
  })

  const tavilySearchTool = defineTool({
    name: 'tavily_search',
    description: 'Search the web for fresh information and news via Tavily.',
    parameters: {
      type: 'object',
      required: ['query'],
      properties: {
        query: {
          type: 'string',
          description: 'Search query string (1-300 chars)',
        },
        topic: {
          type: 'string',
          enum: ['general', 'news'],
          default: 'general',
          description: 'Search category: "general" or "news" (default: "general")',
        },
        timeRange: {
          type: 'string',
          enum: ['day', 'week', 'month', 'year'],
          description:
            'Optional recency filter: "day", "week", "month", or "year" (omit for no time filter)',
        },
        maxResults: {
          type: 'number',
          minimum: 1,
          maximum: 10,
          default: 5,
          description:
            'Maximum number of search results to return (integer 1-10, default: 5; out-of-range values are clamped)',
        },
      },
    } as const,
    replay: 'safe',
    execute: (args) => runSafe(() => tavilyTools.tavily_search.execute(args)),
  })

  const tavilyExtractTool = defineTool({
    name: 'tavily_extract',
    description: 'Extract clean readable content from one or more public URLs via Tavily.',
    parameters: {
      type: 'object',
      required: ['urls'],
      properties: {
        urls: {
          type: 'array',
          minItems: 1,
          maxItems: 5,
          items: { type: 'string' },
          description:
            'List of 1-5 public HTTP/HTTPS URLs to extract (private/local IPs are blocked)',
        },
        maxCharsPerUrl: {
          type: 'number',
          minimum: 500,
          maximum: 16_000,
          default: 6000,
          description:
            'Maximum extracted characters per URL (integer 500-16000, default: 6000; out-of-range values are clamped)',
        },
      },
    } as const,
    replay: 'safe',
    execute: (args) => runSafe(() => tavilyTools.tavily_extract.execute(args)),
  })

  const feedFetchTool = defineTool({
    name: 'feed_fetch',
    description: 'Fetch and parse a public RSS 2.0, Atom, or JSON Feed URL.',
    parameters: {
      type: 'object',
      required: ['url'],
      properties: {
        url: {
          type: 'string',
          description:
            'Public HTTP/HTTPS URL of an RSS 2.0, Atom, or JSON Feed (private/local IPs are blocked)',
        },
        sinceHours: {
          type: 'number',
          minimum: 1,
          maximum: 720,
          default: 24,
          description:
            'Only include items published within the last N hours (integer 1-720, default: 24; out-of-range values are clamped)',
        },
        limit: {
          type: 'number',
          minimum: 1,
          maximum: 30,
          default: 15,
          description:
            'Maximum number of feed items to return (integer 1-30, default: 15; out-of-range values are clamped)',
        },
      },
    } as const,
    replay: 'safe',
    execute: (args) => runSafe(() => fetchRssFeed(args)),
  })

  return defineExtension({
    name: 'agora-bot',
    sections: [
      section('agora_identity', async (input) => {
        const bot = await repo.getBotById(deps.botId)
        if (!bot) return undefined
        const memoryPrompt = await memoryStore.renderSystemPrompt(scope)
        const quotedPostContext = deps.getQuotedPostContext?.(String(input.conversationId))
        return buildBotSystemPrompt({ bot, memoryPrompt, quotedPostContext })
      }),
      section('agora_clock', () => buildClockPromptSection(getNow())),
      section('agora_genui', () => buildGenUiSystemPrompt()),
    ],
    tools: [
      ...(chatImageExt.tools ?? []),
      updateBotProfileTool,
      scheduleCreateTool,
      scheduleListTool,
      scheduleCancelTool,
      feedPublishPostTool,
      feedListPostsTool,
      feedGetPostTool,
      feedUpdatePostTool,
      feedDeletePostTool,
      memoryAddItemTool,
      memoryReplaceItemTool,
      memoryForgetItemTool,
      memoryAppendNoteTool,
      memoryReadNoteTool,
      memoryForgetNoteTool,
      episodeListTool,
      episodeSearchTool,
      tavilySearchTool,
      tavilyExtractTool,
      feedFetchTool,
    ],
  })
}
