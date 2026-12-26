import { z } from 'zod'
import { validatePublicUrl } from './net-guard'

export const TavilySearchInputSchema = z.object({
  query: z.string().trim().min(1).max(300),
  topic: z.enum(['general', 'news']).default('general'),
  timeRange: z.enum(['day', 'week', 'month', 'year']).optional(),
  maxResults: z.number().int().min(1).max(10).default(5),
})

export const TavilyExtractInputSchema = z.object({
  urls: z.array(z.string().url()).min(1).max(5),
  maxCharsPerUrl: z.number().int().min(500).max(16_000).default(6000),
})

export interface TavilySearchItem {
  title: string
  url: string
  domain: string
  content: string
  publishedDate?: string
}

export interface TavilyExtractItem {
  url: string
  domain: string
  content: string
  truncated: boolean
}

export type TavilyToolResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string } }

function getDomain(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.toLowerCase()
  } catch {
    return ''
  }
}

export function createTavilyTools(options: { apiKey?: string; fetchImpl?: typeof fetch }) {
  const fetchImpl = options.fetchImpl ?? fetch

  return {
    tavily_search: {
      name: 'tavily_search' as const,
      schema: TavilySearchInputSchema,
      async execute(
        rawInput: unknown,
        signal?: AbortSignal,
      ): Promise<TavilyToolResult<{ results: TavilySearchItem[] }>> {
        const parsed = TavilySearchInputSchema.safeParse(rawInput)
        if (!parsed.success) {
          return {
            ok: false,
            error: {
              code: 'INVALID_INPUT',
              message: parsed.error.issues.map((i) => i.message).join('; '),
            },
          }
        }
        if (!options.apiKey?.trim()) {
          return {
            ok: false,
            error: {
              code: 'TAVILY_NOT_CONFIGURED',
              message: 'TAVILY_API_KEY is not configured.',
            },
          }
        }

        const body: Record<string, unknown> = {
          api_key: options.apiKey.trim(),
          query: parsed.data.query,
          topic: parsed.data.topic,
          max_results: parsed.data.maxResults,
          search_depth: 'basic',
          include_answer: false,
        }
        if (parsed.data.timeRange) {
          body.time_range = parsed.data.timeRange
        }

        const res = await fetchImpl('https://api.tavily.com/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal,
        })

        if (!res.ok) {
          return {
            ok: false,
            error: {
              code: 'TAVILY_HTTP_ERROR',
              message: `Tavily search failed with HTTP ${res.status}`,
            },
          }
        }

        const json = (await res.json()) as {
          results?: Array<{
            title?: string
            url?: string
            content?: string
            published_date?: string
          }>
        }

        const results: TavilySearchItem[] = (json.results ?? [])
          .filter(
            (r): r is { title?: string; url: string; content?: string; published_date?: string } =>
              Boolean(r?.url),
          )
          .slice(0, parsed.data.maxResults)
          .map((r) => ({
            title: (r.title || r.url).trim(),
            url: r.url,
            domain: getDomain(r.url),
            content: (r.content || '').trim(),
            publishedDate: r.published_date || undefined,
          }))

        return { ok: true, data: { results } }
      },
    },

    tavily_extract: {
      name: 'tavily_extract' as const,
      schema: TavilyExtractInputSchema,
      async execute(
        rawInput: unknown,
        signal?: AbortSignal,
      ): Promise<TavilyToolResult<{ results: TavilyExtractItem[] }>> {
        const parsed = TavilyExtractInputSchema.safeParse(rawInput)
        if (!parsed.success) {
          return {
            ok: false,
            error: {
              code: 'INVALID_INPUT',
              message: parsed.error.issues.map((i) => i.message).join('; '),
            },
          }
        }
        if (!options.apiKey?.trim()) {
          return {
            ok: false,
            error: {
              code: 'TAVILY_NOT_CONFIGURED',
              message: 'TAVILY_API_KEY is not configured.',
            },
          }
        }

        for (const rawUrl of parsed.data.urls) {
          try {
            validatePublicUrl(rawUrl)
          } catch (err) {
            return {
              ok: false,
              error: {
                code: 'URL_BLOCKED',
                message: err instanceof Error ? err.message : 'Blocked URL',
              },
            }
          }
        }

        const res = await fetchImpl('https://api.tavily.com/extract', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            api_key: options.apiKey.trim(),
            urls: parsed.data.urls,
          }),
          signal,
        })

        if (!res.ok) {
          return {
            ok: false,
            error: {
              code: 'TAVILY_HTTP_ERROR',
              message: `Tavily extract failed with HTTP ${res.status}`,
            },
          }
        }

        const json = (await res.json()) as {
          results?: Array<{ url?: string; raw_content?: string }>
        }

        const results: TavilyExtractItem[] = (json.results ?? [])
          .filter((r): r is { url: string; raw_content?: string } => Boolean(r?.url))
          .map((r) => {
            const raw = (r.raw_content || '').trim()
            const truncated = raw.length > parsed.data.maxCharsPerUrl
            return {
              url: r.url,
              domain: getDomain(r.url),
              content: truncated ? raw.slice(0, parsed.data.maxCharsPerUrl) : raw,
              truncated,
            }
          })

        return { ok: true, data: { results } }
      },
    },
  }
}
