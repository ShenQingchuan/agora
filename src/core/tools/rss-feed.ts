import { z } from 'zod'
import {
  DEFAULT_MAX_BYTES,
  DEFAULT_MAX_REDIRECTS,
  DEFAULT_TIMEOUT_MS,
  safeFetchOutcome,
} from './net-guard'

function clampedInt(min: number, max: number, defaultValue: number) {
  return z.preprocess((raw) => {
    if (raw === undefined || raw === null) return undefined
    const num =
      typeof raw === 'number'
        ? raw
        : typeof raw === 'string' && raw.trim() !== ''
          ? Number(raw)
          : raw
    if (typeof num === 'number' && Number.isFinite(num)) {
      return Math.min(max, Math.max(min, Math.round(num)))
    }
    return raw
  }, z.number().int().min(min).max(max).default(defaultValue))
}

export const FetchFeedInputSchema = z.object({
  url: z.string().url(),
  sinceHours: clampedInt(1, 720, 24),
  limit: clampedInt(1, 30, 15),
})

export interface FeedItem {
  title: string
  url: string
  summary: string
  publishedAt: string
}

export interface FetchFeedOutput {
  feedTitle: string
  items: FeedItem[]
}

export type FeedToolResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string } }

function decodeEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
}

function stripTags(input: string): string {
  return decodeEntities(input)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function tagText(xml: string, tag: string): string {
  const m = xml.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i'))
  return m?.[1] ? stripTags(m[1]) : ''
}

function parseTimestamp(raw: string): number {
  if (!raw) return 0
  const parsed = Date.parse(raw)
  return Number.isFinite(parsed) ? parsed : 0
}

export function parseFeedDocument(
  rawText: string,
  options: { sinceHours: number; limit: number; nowMs?: number },
): FetchFeedOutput {
  const now = options.nowMs ?? Date.now()
  const cutoff = now - options.sinceHours * 3600_000
  const trimmed = rawText.trim()

  // JSON Feed 1.0 / 1.1
  if (trimmed.startsWith('{')) {
    const json = JSON.parse(trimmed) as {
      title?: string
      items?: Array<{
        title?: string
        url?: string
        external_url?: string
        summary?: string
        content_text?: string
        content_html?: string
        date_published?: string
        date_modified?: string
      }>
    }
    const items: FeedItem[] = []
    for (const entry of json.items ?? []) {
      const url = (entry.url || entry.external_url || '').trim()
      if (!url) continue
      const pubRaw = entry.date_published || entry.date_modified || ''
      const ts = parseTimestamp(pubRaw)
      if (ts > 0 && ts < cutoff) continue
      items.push({
        title: (entry.title || url).trim(),
        url,
        summary: stripTags(entry.summary || entry.content_text || entry.content_html || '').slice(
          0,
          400,
        ),
        publishedAt: ts > 0 ? new Date(ts).toISOString() : '',
      })
      if (items.length >= options.limit) break
    }
    return { feedTitle: (json.title || '').trim(), items }
  }

  // Atom (<feed> / <entry>)
  if (/<feed\b/i.test(trimmed)) {
    const feedTitle = tagText(trimmed.split(/<entry\b/i)[0] ?? trimmed, 'title')
    const entries = trimmed.match(/<entry\b[\s\S]*?<\/entry>/gi) ?? []
    const items: FeedItem[] = []
    for (const block of entries) {
      const linkHref =
        block.match(/<link\b[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["']/i)?.[1] ??
        block.match(/<link\b[^>]*href=["']([^"']+)["']/i)?.[1] ??
        ''
      const url = decodeEntities(linkHref).trim()
      if (!url) continue
      const pubRaw = tagText(block, 'published') || tagText(block, 'updated')
      const ts = parseTimestamp(pubRaw)
      if (ts > 0 && ts < cutoff) continue
      items.push({
        title: tagText(block, 'title') || url,
        url,
        summary: (tagText(block, 'summary') || tagText(block, 'content')).slice(0, 400),
        publishedAt: ts > 0 ? new Date(ts).toISOString() : '',
      })
      if (items.length >= options.limit) break
    }
    return { feedTitle, items }
  }

  // RSS 2.0 (<channel> / <item>)
  const feedTitle = tagText(trimmed.split(/<item\b/i)[0] ?? trimmed, 'title')
  const blocks = trimmed.match(/<item\b[\s\S]*?<\/item>/gi) ?? []
  const items: FeedItem[] = []
  for (const block of blocks) {
    const url = tagText(block, 'link')
    if (!url) continue
    const pubRaw = tagText(block, 'pubDate') || tagText(block, 'dc:date')
    const ts = parseTimestamp(pubRaw)
    if (ts > 0 && ts < cutoff) continue
    items.push({
      title: tagText(block, 'title') || url,
      url,
      summary: (tagText(block, 'description') || tagText(block, 'content:encoded')).slice(0, 400),
      publishedAt: ts > 0 ? new Date(ts).toISOString() : '',
    })
    if (items.length >= options.limit) break
  }
  return { feedTitle, items }
}

export async function fetchRssFeed(
  rawInput: unknown,
  deps: { fetchImpl?: typeof fetch; signal?: AbortSignal; nowMs?: number } = {},
): Promise<FeedToolResult<FetchFeedOutput>> {
  const parsed = FetchFeedInputSchema.safeParse(rawInput)
  if (!parsed.success) {
    return {
      ok: false,
      error: {
        code: 'INVALID_INPUT',
        message: parsed.error.issues.map((i) => i.message).join('; '),
      },
    }
  }

  const outcome = await safeFetchOutcome(parsed.data.url, {
    fetchImpl: deps.fetchImpl,
    timeoutMs: DEFAULT_TIMEOUT_MS,
    maxRedirects: DEFAULT_MAX_REDIRECTS,
    maxBytes: DEFAULT_MAX_BYTES,
    signal: deps.signal,
    headers: {
      Accept:
        'application/rss+xml,application/atom+xml,application/feed+json,application/json,application/xml,text/xml;q=0.9,*/*;q=0.5',
    },
  })

  if (!outcome.ok) return { ok: false, error: outcome.error }
  if (outcome.status < 200 || outcome.status >= 300) {
    return {
      ok: false,
      error: {
        code: 'HTTP_ERROR',
        message: `HTTP ${outcome.status} when fetching feed ${outcome.url}`,
      },
    }
  }

  try {
    return {
      ok: true,
      data: parseFeedDocument(outcome.text(), {
        sinceHours: parsed.data.sinceHours,
        limit: parsed.data.limit,
        nowMs: deps.nowMs,
      }),
    }
  } catch (err) {
    return {
      ok: false,
      error: {
        code: 'FEED_PARSE_ERROR',
        message: err instanceof Error ? err.message : String(err),
      },
    }
  }
}
