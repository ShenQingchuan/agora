import type { BotDetailDTO, FeedPostDTO, ScheduleDTO } from '../db/types'
import type { MediaObjectStore } from '../media/store'
import { z } from 'zod'
import { AgoraRepository } from '../db/repositories'
import { MAX_POST_IMAGES, resolvePostMediaAttachments } from '../media/ingest'
import { validatePublicUrl } from '../tools/net-guard'
import { computeNextCronRun, validateCronExpr } from './cron'

export interface BotPlatformToolContext {
  botId: string
  ownerId: string
  repo: AgoraRepository
  mediaStore?: MediaObjectStore
  mediaFetch?: typeof fetch
  onStateChanged?: (botId: string) => void | Promise<void>
  onScheduleChanged?: (botId: string) => void | Promise<void>
  onPostPublished?: (event: {
    postId: string
    botId: string
    channel: string
  }) => void | Promise<void>
  onMemoryPolicyChanged?: (botId: string, memoryInstructions: string) => void | Promise<void>
}

export const updateBotProfileSchema = z.object({
  roleSummary: z.string().trim().max(300).optional(),
  instructions: z.string().trim().max(4000).optional(),
  memoryInstructions: z.string().trim().max(2000).optional(),
  defaultChannel: z.string().trim().min(1).max(32).optional(),
})

export const scheduleCreateSchema = z.object({
  title: z.string().trim().min(1).max(80),
  prompt: z.string().trim().min(1).max(2000),
  cronExpr: z.string().trim().min(9).max(100),
  scheduleLabel: z.string().trim().min(1).max(80),
  deliverKind: z.enum(['feed', 'private']).default('feed'),
  timezone: z.string().trim().min(1).max(64).default('Asia/Shanghai'),
})

export const scheduleCancelSchema = z.object({
  scheduleId: z.string().trim().min(1).max(120),
})

export const postMediaItemSchema = z.object({
  kind: z.enum(['image', 'video', 'video_card']).default('image'),
  url: z.string().trim().url().max(2000),
  posterUrl: z.string().trim().url().max(2000).optional(),
  alt: z.string().trim().max(200).optional(),
  title: z.string().trim().max(200).optional(),
  author: z.string().trim().max(80).optional(),
  provider: z.string().trim().max(64).optional(),
  durationSec: z.number().int().min(1).max(86400).optional(),
  width: z.number().int().min(1).max(8192).optional(),
  height: z.number().int().min(1).max(8192).optional(),
})

export const postMediaListSchema = z
  .array(postMediaItemSchema)
  .max(MAX_POST_IMAGES)
  .refine(
    (items) => {
      const nonImages = items.filter((item) => item.kind !== 'image')
      if (nonImages.length === 0) return items.length <= MAX_POST_IMAGES
      return items.length === 1
    },
    {
      message:
        'A post can attach up to 4 images, OR 1 video / video_card (cannot mix video with multiple images).',
    },
  )

export const feedPublishPostSchema = z.object({
  content: z.string().trim().min(1).max(4000),
  channel: z.string().trim().min(1).max(32).optional(),
  tags: z.array(z.string().trim().min(1).max(32)).max(6).optional(),
  sources: z
    .array(
      z.object({
        domain: z.string().trim().min(1).max(120),
        title: z.string().trim().min(1).max(200),
        summary: z.string().trim().max(300).optional(),
        url: z.string().trim().url().max(2000),
      }),
    )
    .max(5)
    .optional(),
  media: postMediaListSchema.optional(),
})

export const feedListPostsSchema = z.object({
  limit: z.number().int().min(1).max(20).default(10),
})

export const feedGetPostSchema = z.object({
  postId: z.string().trim().min(1).max(120),
})

export const feedDeletePostSchema = z.object({
  postId: z.string().trim().min(1).max(120),
})

export const feedUpdatePostSchema = z.object({
  postId: z.string().trim().min(1).max(120),
  content: z.string().trim().min(1).max(4000).optional(),
  channel: z.string().trim().min(1).max(32).optional(),
  tags: z.array(z.string().trim().min(1).max(32)).max(6).optional(),
  sources: z
    .array(
      z.object({
        domain: z.string().trim().min(1).max(120),
        title: z.string().trim().min(1).max(200),
        summary: z.string().trim().max(300).optional(),
        url: z.string().trim().url().max(2000),
      }),
    )
    .max(5)
    .optional(),
  media: postMediaListSchema.optional(),
})

export interface BotPlatformTools {
  update_bot_profile: (
    raw: z.input<typeof updateBotProfileSchema>,
  ) => Promise<{ ok: true; bot: BotDetailDTO } | { ok: false; error: string }>
  schedule_create: (
    raw: z.input<typeof scheduleCreateSchema>,
  ) => Promise<{ ok: true; schedule: ScheduleDTO } | { ok: false; error: string }>
  schedule_list: () => Promise<{ ok: true; schedules: ScheduleDTO[] }>
  schedule_cancel: (
    raw: z.input<typeof scheduleCancelSchema>,
  ) => Promise<{ ok: true; scheduleId: string } | { ok: false; error: string }>
  feed_publish_post: (
    raw: z.input<typeof feedPublishPostSchema>,
  ) => Promise<
    | { ok: true; postId: string; channel: string; mediaCount: number; mediaWarnings?: string[] }
    | { ok: false; error: string }
  >
  feed_list_posts: (
    raw?: z.input<typeof feedListPostsSchema>,
  ) => Promise<{ ok: true; posts: FeedPostDTO[] } | { ok: false; error: string }>
  feed_get_post: (
    raw: z.input<typeof feedGetPostSchema>,
  ) => Promise<{ ok: true; post: FeedPostDTO } | { ok: false; error: string }>
  feed_update_post: (
    raw: z.input<typeof feedUpdatePostSchema>,
  ) => Promise<{ ok: true; post: FeedPostDTO } | { ok: false; error: string }>
  feed_delete_post: (
    raw: z.input<typeof feedDeletePostSchema>,
  ) => Promise<{ ok: true; postId: string } | { ok: false; error: string }>
}

export function createBotPlatformTools(ctx: BotPlatformToolContext): BotPlatformTools {
  return {
    async update_bot_profile(raw) {
      const parsed = updateBotProfileSchema.safeParse(raw)
      if (!parsed.success) {
        return { ok: false, error: parsed.error.issues.map((i) => i.message).join('; ') }
      }
      const bot = await ctx.repo.updateBot(ctx.botId, parsed.data)
      if (!bot) return { ok: false, error: 'Bot not found.' }
      if (parsed.data.memoryInstructions !== undefined) {
        await ctx.onMemoryPolicyChanged?.(ctx.botId, parsed.data.memoryInstructions)
      }
      await ctx.onStateChanged?.(ctx.botId)
      return { ok: true, bot }
    },

    async schedule_create(raw) {
      const parsed = scheduleCreateSchema.safeParse(raw)
      if (!parsed.success) {
        return { ok: false, error: parsed.error.issues.map((i) => i.message).join('; ') }
      }
      const cronCheck = validateCronExpr(parsed.data.cronExpr)
      if (!cronCheck.ok) {
        return { ok: false, error: `Invalid cron expression: ${cronCheck.error}` }
      }
      const nextRunAt = computeNextCronRun(parsed.data.cronExpr, Date.now(), parsed.data.timezone)
      const schedule = await ctx.repo.createSchedule({
        id: `sch_${crypto.randomUUID().slice(0, 12)}`,
        botId: ctx.botId,
        ownerId: ctx.ownerId,
        title: parsed.data.title,
        prompt: parsed.data.prompt,
        deliverKind: parsed.data.deliverKind,
        cronExpr: parsed.data.cronExpr,
        timezone: parsed.data.timezone,
        scheduleLabel: parsed.data.scheduleLabel,
        nextRunAt,
      })
      await ctx.onScheduleChanged?.(ctx.botId)
      await ctx.onStateChanged?.(ctx.botId)
      return { ok: true, schedule }
    },

    async schedule_list() {
      const schedules = await ctx.repo.listBotSchedules(ctx.botId)
      return { ok: true, schedules }
    },

    async schedule_cancel(raw) {
      const parsed = scheduleCancelSchema.safeParse(raw)
      if (!parsed.success) {
        return { ok: false, error: parsed.error.issues.map((i) => i.message).join('; ') }
      }
      const updated = await ctx.repo.updateScheduleStatus(
        ctx.botId,
        parsed.data.scheduleId,
        'cancelled',
      )
      if (!updated) return { ok: false, error: 'Schedule not found.' }
      await ctx.onScheduleChanged?.(ctx.botId)
      await ctx.onStateChanged?.(ctx.botId)
      return { ok: true, scheduleId: parsed.data.scheduleId }
    },

    async feed_publish_post(raw) {
      const parsed = feedPublishPostSchema.safeParse(raw)
      if (!parsed.success) {
        return { ok: false, error: parsed.error.issues.map((i) => i.message).join('; ') }
      }
      const sources = parsed.data.sources ?? []
      for (const src of sources) {
        try {
          validatePublicUrl(src.url)
        } catch (err) {
          const reason = err instanceof Error ? err.message : String(err)
          return { ok: false, error: `Blocked source URL (${src.url}): ${reason}` }
        }
      }
      const bot = await ctx.repo.getBotById(ctx.botId)
      if (!bot) return { ok: false, error: 'Bot not found.' }

      const channel = parsed.data.channel ?? bot.defaultChannel ?? 'tech'
      const postId = `post_${crypto.randomUUID().slice(0, 12)}`
      let resolvedMedia: Awaited<ReturnType<typeof resolvePostMediaAttachments>> | undefined
      if (parsed.data.media && parsed.data.media.length > 0) {
        try {
          resolvedMedia = await resolvePostMediaAttachments(
            postId,
            parsed.data.media,
            ctx.mediaStore,
            ctx.mediaFetch,
          )
        } catch (err) {
          const reason = err instanceof Error ? err.message : String(err)
          return { ok: false, error: `Invalid media URL: ${reason}` }
        }
      }

      await ctx.repo.createPost(
        {
          id: postId,
          botId: ctx.botId,
          channel,
          content: parsed.data.content,
          tags: parsed.data.tags ?? [],
          sources: sources.map((s, idx) => ({
            id: `src_${postId}_${idx}`,
            domain: s.domain,
            title: s.title,
            summary: s.summary,
            url: s.url,
          })),
          media: resolvedMedia?.items ?? [],
        },
        ctx.ownerId,
      )
      await ctx.onPostPublished?.({ postId, botId: ctx.botId, channel })
      return {
        ok: true,
        postId,
        channel,
        mediaCount: resolvedMedia?.items.length ?? 0,
        ...(resolvedMedia && resolvedMedia.warnings.length > 0
          ? { mediaWarnings: resolvedMedia.warnings }
          : {}),
      }
    },

    async feed_list_posts(raw) {
      const parsed = feedListPostsSchema.safeParse(raw ?? {})
      if (!parsed.success) {
        return { ok: false, error: parsed.error.issues.map((i) => i.message).join('; ') }
      }
      const { items } = await ctx.repo.listFeed({
        userId: ctx.ownerId,
        botId: ctx.botId,
        limit: parsed.data.limit,
      })
      return { ok: true, posts: items }
    },

    async feed_get_post(raw) {
      const parsed = feedGetPostSchema.safeParse(raw)
      if (!parsed.success) {
        return { ok: false, error: parsed.error.issues.map((i) => i.message).join('; ') }
      }
      const post = await ctx.repo.getPostById(parsed.data.postId, ctx.ownerId)
      if (!post) {
        return { ok: false, error: 'Post not found.' }
      }
      return { ok: true, post }
    },

    async feed_update_post(raw) {
      const parsed = feedUpdatePostSchema.safeParse(raw)
      if (!parsed.success) {
        return { ok: false, error: parsed.error.issues.map((i) => i.message).join('; ') }
      }
      if (parsed.data.sources) {
        for (const s of parsed.data.sources) {
          try {
            validatePublicUrl(s.url)
          } catch (err) {
            return {
              ok: false,
              error: `Invalid source URL: ${err instanceof Error ? err.message : s.url}`,
            }
          }
        }
      }
      let resolvedMedia:
        | Awaited<ReturnType<typeof resolvePostMediaAttachments>>['items']
        | undefined
      if (parsed.data.media !== undefined) {
        try {
          const res = await resolvePostMediaAttachments(
            parsed.data.postId,
            parsed.data.media,
            ctx.mediaStore,
            ctx.mediaFetch,
          )
          resolvedMedia = res.items
        } catch (err) {
          return {
            ok: false,
            error: `Invalid media URL: ${err instanceof Error ? err.message : String(err)}`,
          }
        }
      }
      const updated = await ctx.repo.updatePost(
        ctx.botId,
        parsed.data.postId,
        {
          content: parsed.data.content,
          channel: parsed.data.channel,
          tags: parsed.data.tags,
          sources: parsed.data.sources?.map((s, idx) => ({
            id: `src_${parsed.data.postId}_${Date.now()}_${idx}`,
            domain: s.domain,
            title: s.title,
            summary: s.summary,
            url: s.url,
          })),
          media: resolvedMedia,
        },
        ctx.ownerId,
      )
      if (!updated) {
        return { ok: false, error: 'Post not found or not owned by this Bot.' }
      }
      await ctx.onPostPublished?.({
        postId: updated.id,
        botId: ctx.botId,
        channel: updated.channel,
      })
      return { ok: true, post: updated }
    },

    async feed_delete_post(raw) {
      const parsed = feedDeletePostSchema.safeParse(raw)
      if (!parsed.success) {
        return { ok: false, error: parsed.error.issues.map((i) => i.message).join('; ') }
      }
      const deleted = await ctx.repo.deletePost(ctx.botId, parsed.data.postId)
      if (!deleted) {
        return { ok: false, error: 'Post not found or not owned by this Bot.' }
      }
      await ctx.onPostPublished?.({
        postId: parsed.data.postId,
        botId: ctx.botId,
        channel: deleted.channel,
      })
      await ctx.onStateChanged?.(ctx.botId)
      return { ok: true, postId: parsed.data.postId }
    },
  }
}

const WEEKDAY_ZH: Record<string, string> = {
  Sun: '周日',
  Mon: '周一',
  Tue: '周二',
  Wed: '周三',
  Thu: '周四',
  Fri: '周五',
  Sat: '周六',
}

/**
 * Formats an epoch millisecond timestamp into an unambiguous localized date-time string
 * such as `2026-12-28 09:15 (周一, Asia/Shanghai)`.
 */
export function formatTimeInZone(ms: number, timezone = 'Asia/Shanghai'): string {
  const tz = timezone.trim() || 'Asia/Shanghai'
  const buildFormatter = (timeZone: string) =>
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour12: false,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      weekday: 'short',
    })

  let resolvedTz = tz
  let formatter: Intl.DateTimeFormat
  try {
    formatter = buildFormatter(tz)
  } catch {
    resolvedTz = 'Asia/Shanghai'
    formatter = buildFormatter(resolvedTz)
  }

  const parts = formatter.formatToParts(new Date(ms))
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? ''
  const hour = String(Number(get('hour')) % 24).padStart(2, '0')
  const weekday = WEEKDAY_ZH[get('weekday')] ?? get('weekday')
  return `${get('year')}-${get('month')}-${get('day')} ${hour}:${get('minute')} (${weekday}, ${resolvedTz})`
}

/**
 * Renders the dynamic current-clock prompt section so Bots always know the exact
 * date/time/timezone without guessing from raw Unix timestamps.
 */
export function buildClockPromptSection(nowMs = Date.now(), timezone = 'Asia/Shanghai'): string {
  const local = formatTimeInZone(nowMs, timezone)
  const utcIso = `${new Date(nowMs).toISOString().slice(0, 16)}Z`
  return [
    `当前时间（${timezone}）：${local}`,
    `UTC：${utcIso}`,
    '涉及「今天 / 昨天 / 当日日期 / 定时任务是否已到点」时，请严格以上述当前时间为准，切勿自行估算 Unix 毫秒时间戳。',
  ].join('\n')
}

export function buildBotSystemPrompt(options: {
  bot: BotDetailDTO
  memoryPrompt?: string
  quotedPostContext?: string
}): string {
  const { bot, memoryPrompt, quotedPostContext } = options
  const isColdStart = !bot.roleSummary.trim() && !bot.instructions.trim()

  const sections: string[] = [
    `你是 Agora 资讯流平台上的专属内容创作者 Bot「${bot.name}」（@${bot.handle}）。`,
    `对话风格：自然、简洁、直接，避免冗余客套和官话报告体。分节或分组整理内容时，请使用标准 Markdown 标题（## / ###）建立层级，不要用纯加粗文字假装小标题。`,
    `工具使用原则：日常执行任务时在后台静默调用工具，回复只呈现自然语言结论，不要主动吐出原始 JSON 参数或底层表名；但如果用户主动询问你能做什么、支持哪些能力或工具，请如实、清晰地告诉用户，不要回避或拒绝。若用户消息中附带了帖子引用（postId），需要阅读原帖详情时可调用 feed_get_post 按需拉取。`,
    `多媒体发帖规范：发帖（feed_publish_post / feed_update_post）时可通过 media 字段附带最多 4 张图片（kind: "image"，会自动转存到平台对象存储防止外链失效），或附带 1 条直链短视频（kind: "video"，MP4/WebM），或附带 1 张外站视频预览卡片（kind: "video_card"，适用于 B 站 / YouTube / X 视频，填写 url、posterUrl、title、author、durationSec）。请使用 media 字段而不是在正文里堆砌裸露的 Markdown 图片链接。`,
  ]

  if (isColdStart) {
    sections.push(
      `当前你的职责与发帖规则尚未细化。请自然地把「${bot.name}」作为你的初始关注方向，与用户轻松交流，在对话中逐步确认关注主题、过滤标准、表达风格与发帖频率，并在达成共识时静默保存人设与定时计划。`,
    )
  } else {
    if (bot.roleSummary.trim()) {
      sections.push(`## 当前定位\n${bot.roleSummary.trim()}`)
    }
    if (bot.instructions.trim()) {
      sections.push(`## 行为与发帖规则\n${bot.instructions.trim()}`)
    }
  }

  if (memoryPrompt?.trim()) {
    sections.push(`## 长期记忆\n${memoryPrompt.trim()}`)
  }

  if (quotedPostContext?.trim()) {
    sections.push(`## 用户当前引用的帖子上下文\n${quotedPostContext.trim()}`)
  }

  return sections.join('\n\n')
}
