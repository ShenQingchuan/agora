import { z } from 'zod'
import {
  DEFAULT_MAX_BYTES,
  DEFAULT_MAX_REDIRECTS,
  DEFAULT_TIMEOUT_MS,
  safeFetchOutcome,
} from './net-guard'

export const WebSearchInputSchema = z.object({
  query: z.string().trim().min(1).max(200),
  recency: z.enum(['day', 'week', 'month']).optional(),
  limit: z.number().int().min(1).max(10).default(5),
})

export const FetchReadableInputSchema = z.object({
  url: z.string().url(),
  maxChars: z.number().int().min(500).max(12000).default(6000),
})

export const FetchFeedInputSchema = z.object({
  url: z.string().url(),
  sinceHours: z.number().int().min(1).max(168).default(24),
  limit: z.number().int().min(1).max(30).default(15),
})

export type WebSearchInput = z.infer<typeof WebSearchInputSchema>
export type FetchReadableInput = z.infer<typeof FetchReadableInputSchema>
export type FetchFeedInput = z.infer<typeof FetchFeedInputSchema>

export interface WebSearchResultItem {
  title: string
  url: string
  domain: string
  snippet: string
  publishedAt?: string
}

export interface WebSearchOutput {
  results: WebSearchResultItem[]
}

export interface FetchReadableOutput {
  url: string
  domain: string
  title: string
  markdown: string
  truncated: boolean
}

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

export type ToolResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string } }

export interface SearchProvider {
  search(input: WebSearchInput, options?: { signal?: AbortSignal }): Promise<WebSearchResultItem[]>
}

export interface NetworkToolDeps {
  fetchImpl?: typeof fetch
  timeoutMs?: number
  maxRedirects?: number
  maxBytes?: number
  signal?: AbortSignal
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  copy: '©',
  reg: '®',
  trade: '™',
}

function decodeEntities(input: string): string {
  return input.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (match, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16)
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10)
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? match
  })
}

function unwrapCdata(value: string): string {
  return value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
}

function stripTags(html: string): string {
  return decodeEntities(unwrapCdata(html).replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
}

function getDomain(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.toLowerCase()
  } catch {
    return ''
  }
}

export function extractReadableContent(
  html: string,
  maxChars: number,
): { title: string; markdown: string; truncated: boolean } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
  const title = titleMatch?.[1] ? stripTags(titleMatch[1]) : ''

  // Remove HTML comments and non-content elements first.
  let cleaned = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(
      /<(script|style|noscript|svg|iframe|template|form|nav|footer|aside)\b[^>]*>[\s\S]*?<\/\1>/gi,
      '',
    )

  // Prefer <article> or <main> container if present.
  const articleMatch = cleaned.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)
  const mainMatch = cleaned.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)
  if (articleMatch?.[1]) {
    cleaned = articleMatch[1]
  } else if (mainMatch?.[1]) {
    cleaned = mainMatch[1]
  } else {
    const bodyMatch = cleaned.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i)
    if (bodyMatch?.[1]) {
      cleaned = bodyMatch[1]
    }
    // Outside <article>/<main>, drop <header> chrome too.
    cleaned = cleaned.replace(/<header\b[^>]*>[\s\S]*?<\/header>/gi, '')
  }

  // Convert structural tags to lightweight markdown.
  let md = cleaned
    .replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_, level: string, inner: string) => {
      const hashes = '#'.repeat(Number(level))
      const text = stripTags(inner)
      return text ? `\n\n${hashes} ${text}\n\n` : ''
    })
    .replace(
      /<a\b[^>]*href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi,
      (_, d: string, s: string, u: string, inner: string) => {
        const href = (d ?? s ?? u ?? '').trim()
        const text = stripTags(inner)
        if (!text) return ''
        if (href.startsWith('http://') || href.startsWith('https://')) {
          return `[${text}](${href})`
        }
        return text
      },
    )
    .replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi, (_, inner: string) => {
      const text = stripTags(inner)
      return text ? `\n\n> ${text}\n\n` : ''
    })
    .replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_, inner: string) => {
      const text = stripTags(inner)
      return text ? `\n- ${text}` : ''
    })
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|tr|pre|ul|ol)>/gi, '\n\n')
    .replace(/<(p|div|section|tr|pre|ul|ol)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')

  md = decodeEntities(md)
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

  if (md.length > maxChars) {
    return {
      title,
      markdown: md.slice(0, maxChars).trimEnd(),
      truncated: true,
    }
  }

  return {
    title,
    markdown: md,
    truncated: false,
  }
}

function getFirstTagValue(block: string, tagNames: string[]): string {
  for (const tag of tagNames) {
    const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const re = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)</${escaped}>`, 'i')
    const match = block.match(re)
    if (match?.[1] !== undefined) {
      return unwrapCdata(match[1]).trim()
    }
  }
  return ''
}

function getAtomLink(entry: string): string {
  const linkTags = entry.match(/<link\b[^>]*\/?>/gi) ?? []
  let fallback = ''
  for (const tag of linkTags) {
    const hrefMatch = tag.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i)
    const href = (hrefMatch?.[1] ?? hrefMatch?.[2] ?? '').trim()
    if (!href) continue
    const relMatch = tag.match(/\brel\s*=\s*(?:"([^"]*)"|'([^']*)')/i)
    const rel = (relMatch?.[1] ?? relMatch?.[2] ?? 'alternate').toLowerCase()
    if (rel === 'alternate') return decodeEntities(href)
    if (!fallback) fallback = decodeEntities(href)
  }
  return fallback
}

function parseTimestamp(raw: string): number | null {
  if (!raw) return null
  const ms = Date.parse(raw)
  return Number.isNaN(ms) ? null : ms
}

function normalizePublishedAt(raw: string): string {
  const ms = parseTimestamp(raw)
  if (ms === null) return raw
  return new Date(ms).toISOString()
}

function parseJsonFeed(raw: string): { feedTitle: string; items: FeedItem[] } | null {
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return null
  }
  if (!data || typeof data !== 'object' || !Array.isArray((data as { items?: unknown }).items)) {
    return null
  }
  const feed = data as { title?: unknown; items: Array<Record<string, unknown>> }
  const feedTitle = typeof feed.title === 'string' ? feed.title.trim() : ''
  const items: FeedItem[] = []

  for (const entry of feed.items) {
    if (!entry || typeof entry !== 'object') continue
    const title = typeof entry.title === 'string' ? entry.title.trim() : ''
    const urlCandidate =
      typeof entry.url === 'string'
        ? entry.url
        : typeof entry.external_url === 'string'
          ? entry.external_url
          : typeof entry.id === 'string'
            ? entry.id
            : ''
    const summaryCandidate =
      typeof entry.summary === 'string'
        ? entry.summary
        : typeof entry.content_text === 'string'
          ? entry.content_text
          : typeof entry.content_html === 'string'
            ? stripTags(entry.content_html)
            : ''
    const dateCandidate =
      typeof entry.date_published === 'string'
        ? entry.date_published
        : typeof entry.date_modified === 'string'
          ? entry.date_modified
          : ''
    items.push({
      title,
      url: urlCandidate.trim(),
      summary: summaryCandidate.replace(/\s+/g, ' ').trim(),
      publishedAt: normalizePublishedAt(dateCandidate.trim()),
    })
  }

  return { feedTitle, items }
}

function parseAtomFeed(raw: string): { feedTitle: string; items: FeedItem[] } {
  const beforeEntry = raw.split(/<entry\b/i)[0] ?? raw
  const feedTitle = stripTags(getFirstTagValue(beforeEntry, ['title']))
  const entryMatches = raw.match(/<entry\b[^>]*>[\s\S]*?<\/entry>/gi) ?? []
  const items: FeedItem[] = entryMatches.map((entry) => {
    const title = stripTags(getFirstTagValue(entry, ['title']))
    const url = getAtomLink(entry) || stripTags(getFirstTagValue(entry, ['id']))
    const summary = stripTags(getFirstTagValue(entry, ['summary', 'content']))
    const dateRaw = stripTags(getFirstTagValue(entry, ['published', 'updated']))
    return {
      title,
      url,
      summary,
      publishedAt: normalizePublishedAt(dateRaw),
    }
  })
  return { feedTitle, items }
}

function parseRssFeed(raw: string): { feedTitle: string; items: FeedItem[] } {
  const beforeItem = raw.split(/<item\b/i)[0] ?? raw
  const feedTitle = stripTags(getFirstTagValue(beforeItem, ['title']))
  const itemMatches = raw.match(/<item\b[^>]*>[\s\S]*?<\/item>/gi) ?? []
  const items: FeedItem[] = itemMatches.map((item) => {
    const title = stripTags(getFirstTagValue(item, ['title']))
    const url = stripTags(getFirstTagValue(item, ['link', 'guid']))
    const summary = stripTags(getFirstTagValue(item, ['description', 'content:encoded']))
    const dateRaw = stripTags(getFirstTagValue(item, ['pubDate', 'dc:date', 'published']))
    return {
      title,
      url,
      summary,
      publishedAt: normalizePublishedAt(dateRaw),
    }
  })
  return { feedTitle, items }
}

export function parseFeed(
  raw: string,
  options: { sinceHours?: number; limit?: number; nowMs?: number } = {},
): { feedTitle: string; items: FeedItem[] } {
  const trimmed = raw.trim()
  let parsed: { feedTitle: string; items: FeedItem[] }

  if (trimmed.startsWith('{')) {
    const jsonFeed = parseJsonFeed(trimmed)
    if (!jsonFeed) {
      throw new Error('Invalid JSON Feed payload.')
    }
    parsed = jsonFeed
  } else if (/<feed\b/i.test(trimmed) && !/<channel\b/i.test(trimmed)) {
    parsed = parseAtomFeed(trimmed)
  } else if (/<rss\b/i.test(trimmed) || /<channel\b/i.test(trimmed) || /<item\b/i.test(trimmed)) {
    parsed = parseRssFeed(trimmed)
  } else {
    throw new Error('Unrecognized feed format. Expected RSS 2.0, Atom, or JSON Feed.')
  }

  const nowMs = options.nowMs ?? Date.now()
  const cutoffMs = options.sinceHours !== undefined ? nowMs - options.sinceHours * 3_600_000 : null

  const filtered = parsed.items.filter((item) => {
    if (cutoffMs === null) return true
    const ts = parseTimestamp(item.publishedAt)
    // Keep undated items, filter out items with dates older than cutoff.
    return ts === null || ts >= cutoffMs
  })

  filtered.sort((a, b) => {
    const ta = parseTimestamp(a.publishedAt) ?? 0
    const tb = parseTimestamp(b.publishedAt) ?? 0
    return tb - ta
  })

  const limit = options.limit ?? filtered.length
  return {
    feedTitle: parsed.feedTitle,
    items: filtered.slice(0, limit),
  }
}

export async function webSearch(
  rawInput: unknown,
  deps: { provider: SearchProvider; signal?: AbortSignal },
): Promise<ToolResult<WebSearchOutput>> {
  const parsed = WebSearchInputSchema.safeParse(rawInput)
  if (!parsed.success) {
    return {
      ok: false,
      error: {
        code: 'INVALID_INPUT',
        message: parsed.error.issues
          .map((i) => `${i.path.join('.') || 'input'}: ${i.message}`)
          .join('; '),
      },
    }
  }

  try {
    const results = await deps.provider.search(parsed.data, { signal: deps.signal })
    return {
      ok: true,
      data: {
        results: results.slice(0, parsed.data.limit).map((item) => ({
          title: item.title,
          url: item.url,
          domain: item.domain || getDomain(item.url),
          snippet: item.snippet,
          ...(item.publishedAt ? { publishedAt: item.publishedAt } : {}),
        })),
      },
    }
  } catch (err) {
    return {
      ok: false,
      error: {
        code: 'SEARCH_ERROR',
        message: err instanceof Error ? err.message : String(err),
      },
    }
  }
}

export async function fetchReadable(
  rawInput: unknown,
  deps: NetworkToolDeps = {},
): Promise<ToolResult<FetchReadableOutput>> {
  const parsed = FetchReadableInputSchema.safeParse(rawInput)
  if (!parsed.success) {
    return {
      ok: false,
      error: {
        code: 'INVALID_INPUT',
        message: parsed.error.issues
          .map((i) => `${i.path.join('.') || 'input'}: ${i.message}`)
          .join('; '),
      },
    }
  }

  const outcome = await safeFetchOutcome(parsed.data.url, {
    fetchImpl: deps.fetchImpl,
    timeoutMs: deps.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    maxRedirects: deps.maxRedirects ?? DEFAULT_MAX_REDIRECTS,
    maxBytes: deps.maxBytes ?? DEFAULT_MAX_BYTES,
    signal: deps.signal,
    headers: { Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5' },
  })

  if (!outcome.ok) {
    return { ok: false, error: outcome.error }
  }

  if (outcome.status < 200 || outcome.status >= 300) {
    return {
      ok: false,
      error: {
        code: 'HTTP_ERROR',
        message: `HTTP ${outcome.status} when fetching ${outcome.url}`,
      },
    }
  }

  const bodyText = outcome.text()
  const contentType = (outcome.headers.get('content-type') ?? '').toLowerCase()
  const isPlainText = contentType.includes('text/plain') || contentType.includes('text/markdown')

  const extracted = isPlainText
    ? {
        title: '',
        markdown: bodyText.trim().slice(0, parsed.data.maxChars),
        truncated: bodyText.trim().length > parsed.data.maxChars,
      }
    : extractReadableContent(bodyText, parsed.data.maxChars)

  return {
    ok: true,
    data: {
      url: outcome.url,
      domain: getDomain(outcome.url),
      title: extracted.title,
      markdown: extracted.markdown,
      truncated: extracted.truncated,
    },
  }
}

export async function fetchFeed(
  rawInput: unknown,
  deps: NetworkToolDeps & { nowMs?: number } = {},
): Promise<ToolResult<FetchFeedOutput>> {
  const parsed = FetchFeedInputSchema.safeParse(rawInput)
  if (!parsed.success) {
    return {
      ok: false,
      error: {
        code: 'INVALID_INPUT',
        message: parsed.error.issues
          .map((i) => `${i.path.join('.') || 'input'}: ${i.message}`)
          .join('; '),
      },
    }
  }

  const outcome = await safeFetchOutcome(parsed.data.url, {
    fetchImpl: deps.fetchImpl,
    timeoutMs: deps.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    maxRedirects: deps.maxRedirects ?? DEFAULT_MAX_REDIRECTS,
    maxBytes: deps.maxBytes ?? DEFAULT_MAX_BYTES,
    signal: deps.signal,
    headers: {
      Accept:
        'application/rss+xml,application/atom+xml,application/feed+json,application/json,application/xml,text/xml;q=0.9,*/*;q=0.5',
    },
  })

  if (!outcome.ok) {
    return { ok: false, error: outcome.error }
  }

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
    const feed = parseFeed(outcome.text(), {
      sinceHours: parsed.data.sinceHours,
      limit: parsed.data.limit,
      nowMs: deps.nowMs,
    })
    return { ok: true, data: feed }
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

export function createTavilySearchProvider(
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
): SearchProvider {
  return {
    async search(input, options) {
      const payload: Record<string, unknown> = {
        api_key: apiKey,
        query: input.query,
        max_results: input.limit,
        search_depth: 'basic',
        include_answer: false,
      }
      if (input.recency) {
        payload.time_range = input.recency
      }

      const res = await fetchImpl('https://api.tavily.com/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: options?.signal,
      })

      if (!res.ok) {
        throw new Error(`Tavily search failed with HTTP ${res.status}`)
      }

      const json = (await res.json()) as {
        results?: Array<{
          title?: string
          url?: string
          content?: string
          published_date?: string
        }>
      }

      return (json.results ?? [])
        .filter(
          (
            item,
          ): item is { title?: string; url: string; content?: string; published_date?: string } =>
            Boolean(item?.url),
        )
        .slice(0, input.limit)
        .map((item) => ({
          title: (item.title || item.url).trim(),
          url: item.url,
          domain: getDomain(item.url),
          snippet: (item.content || '').trim().slice(0, 400),
          publishedAt: item.published_date || undefined,
        }))
    },
  }
}

export function createGatheringTools(config: {
  searchProvider: SearchProvider
  fetchImpl?: typeof fetch
  timeoutMs?: number
  maxRedirects?: number
  maxBytes?: number
}) {
  const netDeps: NetworkToolDeps = {
    fetchImpl: config.fetchImpl,
    timeoutMs: config.timeoutMs,
    maxRedirects: config.maxRedirects,
    maxBytes: config.maxBytes,
  }

  return {
    web_search: {
      name: 'web_search' as const,
      schema: WebSearchInputSchema,
      execute: (input: unknown, signal?: AbortSignal) =>
        webSearch(input, { provider: config.searchProvider, signal }),
    },
    fetch_readable: {
      name: 'fetch_readable' as const,
      schema: FetchReadableInputSchema,
      execute: (input: unknown, signal?: AbortSignal) =>
        fetchReadable(input, { ...netDeps, signal }),
    },
    fetch_feed: {
      name: 'fetch_feed' as const,
      schema: FetchFeedInputSchema,
      execute: (input: unknown, signal?: AbortSignal) => fetchFeed(input, { ...netDeps, signal }),
    },
  }
}
