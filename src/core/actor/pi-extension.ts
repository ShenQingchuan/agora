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
  createBotPlatformTools,
  type BotPlatformToolContext,
} from './bot-tools'

export interface AgoraExtensionDeps extends Omit<BotPlatformToolContext, 'repo'> {
  sql: SqlExecutor
  tavilyApiKey?: string
  getQuotedPostContext?: (conversationId: string) => string | undefined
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

/**
 * Registers Agora's Bot identity/memory prompt sections and all silent domain tools
 * (platform profile/schedule/feed tools, 3-layer memory tools, episode tools, L1 gathering tools)
 * as a single `@earendil-works/pi-durable` Extension.
 */
export function createAgoraBotExtension(deps: AgoraExtensionDeps): Extension {
  const scope: MemoryPairScope = { botId: deps.botId, userId: deps.ownerId }
  const repo = new AgoraRepository(deps.sql)
  const memoryStore = new MemoryStore(deps.sql)
  const episodesStore = new EpisodesStore(deps.sql)
  const platformTools = createBotPlatformTools({
    botId: deps.botId,
    ownerId: deps.ownerId,
    repo,
    onStateChanged: deps.onStateChanged,
    onScheduleChanged: deps.onScheduleChanged,
    onPostPublished: deps.onPostPublished,
    onMemoryPolicyChanged: deps.onMemoryPolicyChanged,
  })
  const tavilyTools = createTavilyTools({
    apiKey: deps.tavilyApiKey,
  })

  const updateBotProfileTool = defineTool({
    name: 'update_bot_profile',
    description:
      'Silently update this Bot profile (role summary, instructions, memory policy, default channel).',
    parameters: {
      type: 'object',
      properties: {
        roleSummary: { type: 'string', description: 'One-sentence Bot role summary (<=300 chars)' },
        instructions: { type: 'string', description: 'Detailed persona & posting rules' },
        memoryInstructions: {
          type: 'string',
          description: 'Rules for what this Bot should remember long-term',
        },
        defaultChannel: { type: 'string', description: 'Default feed channel slug, e.g. tech' },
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
        title: { type: 'string' },
        prompt: { type: 'string' },
        cronExpr: { type: 'string', description: 'Standard 5-field cron, e.g. "0 8 * * *"' },
        scheduleLabel: { type: 'string', description: 'Human-readable label, e.g. "每天 08:00"' },
        deliverKind: { type: 'string', enum: ['feed', 'private'] },
        timezone: { type: 'string', description: 'IANA timezone, default Asia/Shanghai' },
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
    execute: async () => asTextResult(await platformTools.schedule_list()),
  })

  const scheduleCancelTool = defineTool({
    name: 'schedule_cancel',
    description: 'Cancel an existing schedule by scheduleId.',
    parameters: {
      type: 'object',
      required: ['scheduleId'],
      properties: {
        scheduleId: { type: 'string' },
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
        postId: { type: 'string', description: 'The ID of the post to read' },
      },
    } as const,
    replay: 'safe',
    execute: async (args) => {
      const res = await platformTools.feed_get_post(
        args as Parameters<typeof platformTools.feed_get_post>[0],
      )
      return asTextResult(res, !res.ok)
    },
  })

  const feedListPostsTool = defineTool({
    name: 'feed_list_posts',
    description:
      'List recent posts published by this Bot so you can inspect or update an existing post by postId.',
    parameters: {
      type: 'object',
      properties: {
        limit: {
          type: 'number',
          description: 'Max number of recent posts to return (1-20, default 10)',
        },
      },
    } as const,
    replay: 'safe',
    execute: async (args) => {
      const res = await platformTools.feed_list_posts(
        args as Parameters<typeof platformTools.feed_list_posts>[0],
      )
      return asTextResult(res, !res.ok)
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
        postId: { type: 'string', description: 'ID of the existing post to update' },
        content: { type: 'string', description: 'Updated Markdown post body' },
        channel: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
        sources: {
          type: 'array',
          items: {
            type: 'object',
            required: ['domain', 'title', 'url'],
            properties: {
              domain: { type: 'string' },
              title: { type: 'string' },
              summary: { type: 'string' },
              url: { type: 'string' },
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

  const feedPublishPostTool = defineTool({
    name: 'feed_publish_post',
    description: 'Publish a concise 1-4 line information post to the Agora Feed with source links.',
    parameters: {
      type: 'object',
      required: ['content'],
      properties: {
        content: { type: 'string', description: 'Concise 1-4 line post body' },
        channel: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
        sources: {
          type: 'array',
          items: {
            type: 'object',
            required: ['domain', 'title', 'url'],
            properties: {
              domain: { type: 'string' },
              title: { type: 'string' },
              summary: { type: 'string' },
              url: { type: 'string' },
            },
          },
        },
      },
    } as const,
    execute: async (args) => {
      const res = await platformTools.feed_publish_post(
        args as Parameters<typeof platformTools.feed_publish_post>[0],
      )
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
        section: { type: 'string', enum: ['preference', 'ongoing', 'agreement'] },
        content: { type: 'string' },
        noteName: { type: 'string' },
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
        alias: { type: 'string' },
        content: { type: 'string' },
        section: { type: 'string', enum: ['preference', 'ongoing', 'agreement'] },
        noteName: { type: 'string' },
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
        alias: { type: 'string' },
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
        name: { type: 'string' },
        summary: { type: 'string' },
        body: { type: 'string' },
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
        name: { type: 'string' },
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
        name: { type: 'string' },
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
        limit: { type: 'number' },
      },
    } as const,
    replay: 'safe',
    execute: (args) => runSafe(() => episodesStore.listEpisodes(scope, args)),
  })

  const episodeSearchTool = defineTool({
    name: 'episode_search',
    description: 'Search past episodes by keywords and optional date bounds.',
    parameters: {
      type: 'object',
      required: ['query'],
      properties: {
        query: { type: 'string' },
        limit: { type: 'number' },
        fromDate: { type: 'string' },
        toDate: { type: 'string' },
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
        query: { type: 'string' },
        topic: { type: 'string', enum: ['general', 'news'] },
        timeRange: { type: 'string', enum: ['day', 'week', 'month', 'year'] },
        maxResults: { type: 'number' },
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
        urls: { type: 'array', items: { type: 'string' } },
        maxCharsPerUrl: { type: 'number' },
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
        url: { type: 'string' },
        sinceHours: { type: 'number' },
        limit: { type: 'number' },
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
    ],
    tools: [
      updateBotProfileTool,
      scheduleCreateTool,
      scheduleListTool,
      scheduleCancelTool,
      feedPublishPostTool,
      feedListPostsTool,
      feedGetPostTool,
      feedUpdatePostTool,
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
