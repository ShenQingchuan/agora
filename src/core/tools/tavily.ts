import { z } from 'zod'
import { safeFetch, validatePublicUrl } from './net-guard'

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

export const TavilySearchInputSchema = z.object({
  query: z.string().trim().min(1).max(300),
  topic: z.enum(['general', 'news']).default('general'),
  timeRange: z.enum(['day', 'week', 'month', 'year']).optional(),
  maxResults: clampedInt(1, 10, 5),
})

export const TavilyExtractInputSchema = z.object({
  urls: z.array(z.string().url()).min(1).max(5),
  maxCharsPerUrl: clampedInt(500, 16_000, 6000),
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

async function extractViaWebxtract(
  rawUrl: string,
  maxChars: number,
  fetchImpl: typeof fetch,
  signal?: AbortSignal,
): Promise<TavilyExtractItem | null> {
  try {
    const res = await safeFetch(rawUrl, {
      fetchImpl,
      signal,
      headers: {
        'User-Agent': 'AgoraBot/0.1 (+https://agora.dokduk.cc)',
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8',
      },
    })
    if (res.status < 200 || res.status >= 400) return null
    const html = res.text()
    if (!html.trim()) return null

    const { extract: webxtract } = await import('webxtract')
    const extracted = await webxtract(html, {
      url: res.url,
      formats: ['markdown', 'text'],
    })
    const title = extracted.title?.trim()
    const body = (extracted.markdown || extracted.bodyText || '').trim()
    const combined =
      title && body && !body.startsWith('#') ? `# ${title}\n\n${body}` : body || title || ''
    if (!combined) return null

    const truncated = combined.length > maxChars
    return {
      url: res.url,
      domain: getDomain(res.url),
      content: truncated ? combined.slice(0, maxChars) : combined,
      truncated,
    }
  } catch {
    return null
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

        const resultsByUrl = new Map<string, TavilyExtractItem>()

        // 1. Primary: Tavily Extract when TAVILY_API_KEY is configured
        if (options.apiKey?.trim()) {
          try {
            const res = await fetchImpl('https://api.tavily.com/extract', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                api_key: options.apiKey.trim(),
                urls: parsed.data.urls,
              }),
              signal,
            })

            if (res.ok) {
              const json = (await res.json()) as {
                results?: Array<{ url?: string; raw_content?: string }>
              }
              for (const r of json.results ?? []) {
                if (!r?.url) continue
                const raw = (r.raw_content || '').trim()
                if (!raw) continue
                const truncated = raw.length > parsed.data.maxCharsPerUrl
                resultsByUrl.set(r.url, {
                  url: r.url,
                  domain: getDomain(r.url),
                  content: truncated ? raw.slice(0, parsed.data.maxCharsPerUrl) : raw,
                  truncated,
                })
              }
            }
          } catch {
            // Fall through to webxtract fallback
          }
        }

        // 2. Fallback: local webxtract extraction for any URL missing from Tavily
        const missingUrls = parsed.data.urls.filter((u) => !resultsByUrl.has(u))
        if (missingUrls.length > 0) {
          const fallbackItems = await Promise.all(
            missingUrls.map((u) =>
              extractViaWebxtract(u, parsed.data.maxCharsPerUrl, fetchImpl, signal),
            ),
          )
          missingUrls.forEach((u, idx) => {
            const item = fallbackItems[idx]
            if (item) resultsByUrl.set(u, item)
          })
        }

        const results = parsed.data.urls
          .map((u) => resultsByUrl.get(u))
          .filter((item): item is TavilyExtractItem => Boolean(item))

        if (results.length === 0) {
          return {
            ok: false,
            error: {
              code: 'EXTRACT_FAILED',
              message: 'Unable to extract readable content from the requested URL(s).',
            },
          }
        }

        return { ok: true, data: { results } }
      },
    },
  }
}
