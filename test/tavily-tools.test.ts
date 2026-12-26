import { describe, expect, it, vi } from 'vite-plus/test'
import { validatePublicUrl } from '../src/core/tools/net-guard'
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
})
