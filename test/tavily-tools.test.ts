import { describe, expect, it, vi } from 'vite-plus/test'
import { validatePublicUrl } from '../src/core/tools/net-guard'
import { parseFeedDocument } from '../src/core/tools/rss-feed'
import { createTavilyTools } from '../src/core/tools/tavily'

describe('SSRF URL guard & Tavily tools', () => {
  it('blocks private IP and non-http schemes', () => {
    expect(() => validatePublicUrl('http://127.0.0.1/admin')).toThrow()
    expect(() => validatePublicUrl('http://169.254.169.254/latest/meta-data/')).toThrow()
    expect(() => validatePublicUrl('file:///etc/passwd')).toThrow()
    expect(validatePublicUrl('https://example.com/news').hostname).toBe('example.com')
  })

  it('returns structured error when TAVILY_API_KEY is missing', async () => {
    const tools = createTavilyTools({ apiKey: '' })
    const res = await tools.tavily_search.execute({ query: 'AI news' })
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error.code).toBe('TAVILY_NOT_CONFIGURED')
  })

  it('calls Tavily search & extract with clean response mapping', async () => {
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/search')) {
        return new Response(
          JSON.stringify({
            results: [
              {
                title: 'AI Daily',
                url: 'https://news.example.com/ai',
                content: 'Fresh summary',
                published_date: '2026-12-26',
              },
            ],
          }),
          { status: 200 },
        )
      }
      return new Response(
        JSON.stringify({
          results: [{ url: 'https://news.example.com/ai', raw_content: 'Full article markdown' }],
        }),
        { status: 200 },
      )
    })

    const tools = createTavilyTools({ apiKey: 'tvly-test', fetchImpl: mockFetch as typeof fetch })
    const searchRes = await tools.tavily_search.execute({
      query: 'AI news',
      topic: 'news',
      timeRange: 'day',
    })
    expect(searchRes.ok).toBe(true)
    if (searchRes.ok) {
      expect(searchRes.data.results[0]?.domain).toBe('news.example.com')
    }

    const extractRes = await tools.tavily_extract.execute({
      urls: ['https://news.example.com/ai'],
    })
    expect(extractRes.ok).toBe(true)
    if (extractRes.ok) {
      expect(extractRes.data.results[0]?.content).toBe('Full article markdown')
    }

    const blockedExtract = await tools.tavily_extract.execute({
      urls: ['http://127.0.0.1:8080/secret'],
    })
    expect(blockedExtract.ok).toBe(false)
  })

  it('falls back to webxtract when TAVILY_API_KEY is missing', async () => {
    const html = `<!doctype html><html><head><title>AI Daily 2026</title></head><body><article><h1>AI Daily 2026</h1><p>First major release paragraph with enough detail for article extraction.</p><p>Second paragraph covering benchmark improvements and latency reductions.</p></article></body></html>`
    const mockFetch = vi.fn(async () => new Response(html, { status: 200 }))
    const tools = createTavilyTools({ apiKey: '', fetchImpl: mockFetch as typeof fetch })
    const extractRes = await tools.tavily_extract.execute({
      urls: ['https://daily.example.com/issue-1'],
    })
    expect(extractRes.ok).toBe(true)
    if (extractRes.ok) {
      expect(extractRes.data.results[0]?.content).toContain('AI Daily 2026')
    }
  })

  it('parses RSS 2.0 and Atom feeds with time-window filtering', () => {
    const now = Date.parse('2026-12-26T12:00:00Z')
    const rss = `<rss><channel><title>Tech Feed</title>
      <item><title>Fresh</title><link>https://a.dev/1</link><description>New post</description><pubDate>Sat, 26 Dec 2026 10:00:00 GMT</pubDate></item>
      <item><title>Old</title><link>https://a.dev/0</link><description>Old post</description><pubDate>Mon, 21 Dec 2026 10:00:00 GMT</pubDate></item>
    </channel></rss>`
    const parsed = parseFeedDocument(rss, { sinceHours: 24, limit: 10, nowMs: now })
    expect(parsed.feedTitle).toBe('Tech Feed')
    expect(parsed.items).toHaveLength(1)
    expect(parsed.items[0]?.title).toBe('Fresh')
  })
})
