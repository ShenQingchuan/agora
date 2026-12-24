import { describe, expect, it, vi } from 'vite-plus/test'
import {
  createGatheringTools,
  extractReadableContent,
  fetchFeed,
  fetchReadable,
  parseFeed,
  webSearch,
  type SearchProvider,
} from '../src/core/tools/gathering'
import {
  DEFAULT_MAX_BYTES,
  NetGuardError,
  safeFetch,
  safeFetchOutcome,
  validatePublicUrl,
} from '../src/core/tools/net-guard'

function makeStreamResponse(
  chunks: Uint8Array[],
  headers: Record<string, string> = {},
  status = 200,
): Response {
  let index = 0
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (index < chunks.length) {
        controller.enqueue(chunks[index++]!)
      } else {
        controller.close()
      }
    },
  })
  return new Response(stream, { status, headers })
}

describe('net-guard: validatePublicUrl', () => {
  it('allows valid public http and https URLs', () => {
    expect(validatePublicUrl('https://example.com/news').hostname).toBe('example.com')
    expect(validatePublicUrl('http://8.8.8.8/dns').hostname).toBe('8.8.8.8')
    expect(validatePublicUrl('https://172.15.255.255/ok').hostname).toBe('172.15.255.255')
    expect(validatePublicUrl('https://172.32.0.1/ok').hostname).toBe('172.32.0.1')
    expect(validatePublicUrl('https://192.167.1.1/ok').hostname).toBe('192.167.1.1')
    expect(validatePublicUrl('https://[2606:4700:4700::1111]/').hostname).toBe(
      '[2606:4700:4700::1111]',
    )
  })

  it('rejects invalid URLs and non-http(s) protocols', () => {
    expect(() => validatePublicUrl('not-a-url')).toThrowError(NetGuardError)
    for (const url of [
      'file:///etc/passwd',
      'ftp://example.com/file',
      'javascript:alert(1)',
      'data:text/html,<h1>hi</h1>',
      'gopher://example.com/1',
    ]) {
      try {
        validatePublicUrl(url)
        expect.unreachable(`Expected protocol block for ${url}`)
      } catch (err) {
        expect(err).toBeInstanceOf(NetGuardError)
        expect((err as NetGuardError).code).toBe('BLOCKED_PROTOCOL')
      }
    }
  })

  it('blocks localhost, *.local, metadata hostnames, and private/reserved IPv4 ranges', () => {
    const blocked = [
      'http://localhost/',
      'http://LOCALHOST./admin',
      'http://api.localhost:3000/',
      'http://printer.local/',
      'http://service.internal.local./',
      'http://metadata.google.internal/computeMetadata/v1/',
      'http://0.0.0.0/',
      'http://0.12.34.56/',
      'http://10.0.0.1/',
      'http://10.255.255.255/',
      'http://100.64.0.1/',
      'http://127.0.0.1/',
      'http://127.0.0.2:8080/',
      'http://169.254.169.254/latest/meta-data/',
      'http://169.254.0.1/',
      'http://172.16.0.1/',
      'http://172.31.255.254/',
      'http://192.168.0.1/',
      'http://192.168.100.200/',
    ]
    for (const url of blocked) {
      try {
        validatePublicUrl(url)
        expect.unreachable(`Expected SSRF block for ${url}`)
      } catch (err) {
        expect(err).toBeInstanceOf(NetGuardError)
        expect((err as NetGuardError).code).toBe('BLOCKED_HOST')
      }
    }
  })

  it('blocks loopback, link-local, unique-local, and IPv4-mapped private IPv6 addresses', () => {
    const blocked = [
      'http://[::]/',
      'http://[::1]/',
      'http://[0:0:0:0:0:0:0:1]/',
      'http://[fe80::1]/',
      'http://[febf::abcd]/',
      'http://[fc00::1]/',
      'http://[fd12:3456:789a::1]/',
      'http://[::ffff:127.0.0.1]/',
      'http://[::ffff:169.254.169.254]/',
      'http://[::ffff:10.0.0.5]/',
      'http://[::ffff:192.168.1.1]/',
    ]
    for (const url of blocked) {
      try {
        validatePublicUrl(url)
        expect.unreachable(`Expected IPv6 SSRF block for ${url}`)
      } catch (err) {
        expect(err).toBeInstanceOf(NetGuardError)
        expect((err as NetGuardError).code).toBe('BLOCKED_HOST')
      }
    }
  })
})

describe('net-guard: safeFetch', () => {
  it('follows up to 3 public redirects including relative Location', async () => {
    const calls: string[] = []
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString()
      calls.push(url)
      expect(init?.redirect).toBe('manual')
      if (url === 'https://example.com/1') {
        return new Response(null, { status: 302, headers: { Location: '/2' } })
      }
      if (url === 'https://example.com/2') {
        return new Response(null, {
          status: 301,
          headers: { Location: 'https://cdn.example.com/3' },
        })
      }
      if (url === 'https://cdn.example.com/3') {
        return new Response(null, {
          status: 307,
          headers: { Location: 'https://cdn.example.com/final' },
        })
      }
      return new Response('final-payload', { status: 200 })
    }

    const res = await safeFetch('https://example.com/1', { fetchImpl: mockFetch })
    expect(res.ok).toBe(true)
    expect(res.url).toBe('https://cdn.example.com/final')
    expect(res.text()).toBe('final-payload')
    expect(calls).toHaveLength(4)
  })

  it('rejects more than 3 redirects with TOO_MANY_REDIRECTS', async () => {
    let hop = 0
    const mockFetch: typeof fetch = async () => {
      hop += 1
      return new Response(null, {
        status: 302,
        headers: { Location: `https://example.com/hop-${hop}` },
      })
    }

    await expect(
      safeFetch('https://example.com/start', { fetchImpl: mockFetch }),
    ).rejects.toMatchObject({
      code: 'TOO_MANY_REDIRECTS',
    })
  })

  it('re-validates every redirect hop and blocks SSRF targets', async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url === 'https://example.com/public') {
        return new Response(null, {
          status: 302,
          headers: { Location: 'http://169.254.169.254/latest/meta-data/' },
        })
      }
      expect.unreachable('Should never fetch private redirect target')
    }

    await expect(
      safeFetch('https://example.com/public', { fetchImpl: mockFetch }),
    ).rejects.toMatchObject({
      code: 'BLOCKED_HOST',
    })
  })

  it('blocks redirect to non-http protocol', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(null, { status: 302, headers: { Location: 'file:///etc/passwd' } })

    await expect(
      safeFetch('https://example.com/public', { fetchImpl: mockFetch }),
    ).rejects.toMatchObject({
      code: 'BLOCKED_PROTOCOL',
    })
  })

  it('rejects redirect without Location header', async () => {
    const mockFetch: typeof fetch = async () => new Response(null, { status: 302 })

    await expect(
      safeFetch('https://example.com/public', { fetchImpl: mockFetch }),
    ).rejects.toMatchObject({
      code: 'INVALID_REDIRECT',
    })
  })

  it('aborts when Content-Length exceeds 2MB', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response('tiny', {
        status: 200,
        headers: { 'Content-Length': String(DEFAULT_MAX_BYTES + 1) },
      })

    await expect(
      safeFetch('https://example.com/huge', { fetchImpl: mockFetch }),
    ).rejects.toMatchObject({
      code: 'BODY_TOO_LARGE',
    })
  })

  it('aborts streaming body exceeding 2MB without Content-Length and cancels reader', async () => {
    let cancelled = false
    const chunkSize = 512 * 1024
    const chunk = new Uint8Array(chunkSize)
    let emitted = 0

    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (emitted < 10) {
          emitted += 1
          controller.enqueue(chunk)
        } else {
          controller.close()
        }
      },
      cancel() {
        cancelled = true
      },
    })

    const mockFetch: typeof fetch = async () => new Response(stream, { status: 200 })

    await expect(
      safeFetch('https://example.com/stream', { fetchImpl: mockFetch }),
    ).rejects.toMatchObject({
      code: 'BODY_TOO_LARGE',
    })
    expect(cancelled).toBe(true)
    expect(emitted).toBeLessThan(10)
  })

  it('times out hanging requests cleanly', async () => {
    const mockFetch: typeof fetch = async (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(init.signal?.reason ?? new DOMException('Aborted', 'AbortError'))
        })
      })

    const outcome = await safeFetchOutcome('https://example.com/slow', {
      fetchImpl: mockFetch,
      timeoutMs: 40,
    })
    expect(outcome.ok).toBe(false)
    if (!outcome.ok) {
      expect(outcome.error.code).toBe('TIMEOUT')
    }
  })

  it('reads normal chunked UTF-8 responses', async () => {
    const enc = new TextEncoder()
    const mockFetch: typeof fetch = async () =>
      makeStreamResponse([enc.encode('Hello '), enc.encode('Agora!')])

    const res = await safeFetch('https://example.com/hi', { fetchImpl: mockFetch })
    expect(res.text()).toBe('Hello Agora!')
  })
})

describe('gathering: extractReadableContent & fetchReadable', () => {
  it('strips script/style/nav/footer/aside and extracts clean markdown', () => {
    const html = `
      <!doctype html>
      <html>
        <head>
          <title>Deep Dive &amp; Notes</title>
          <style>body { color: red; }</style>
          <script>window.__secret = "noise";</script>
        </head>
        <body>
          <nav><a href="/home">Home</a><a href="/pricing">Pricing</a></nav>
          <aside>Sidebar promo noise</aside>
          <article>
            <h1>Main Headline</h1>
            <p>Read the <a href="https://example.com/spec">full spec</a> for details.</p>
            <blockquote>Important quote here.</blockquote>
            <ul>
              <li>First point</li>
              <li>Second point</li>
            </ul>
          </article>
          <footer>Copyright 2026</footer>
        </body>
      </html>
    `
    const result = extractReadableContent(html, 6000)
    expect(result.title).toBe('Deep Dive & Notes')
    expect(result.truncated).toBe(false)
    expect(result.markdown).toContain('# Main Headline')
    expect(result.markdown).toContain('[full spec](https://example.com/spec)')
    expect(result.markdown).toContain('> Important quote here.')
    expect(result.markdown).toContain('- First point')
    expect(result.markdown).not.toContain('window.__secret')
    expect(result.markdown).not.toContain('color: red')
    expect(result.markdown).not.toContain('Sidebar promo noise')
    expect(result.markdown).not.toContain('Copyright 2026')
    expect(result.markdown).not.toContain('Pricing')
  })

  it('truncates long content at maxChars', () => {
    const longBody = `<article><p>${'A'.repeat(1200)}</p></article>`
    const result = extractReadableContent(longBody, 500)
    expect(result.truncated).toBe(true)
    expect(result.markdown.length).toBeLessThanOrEqual(500)
  })

  it('validates input and isolates single-source errors', async () => {
    const badInput = await fetchReadable({ url: 'not-a-url', maxChars: 10 })
    expect(badInput.ok).toBe(false)
    if (!badInput.ok) {
      expect(badInput.error.code).toBe('INVALID_INPUT')
    }

    const blocked = await fetchReadable({ url: 'http://127.0.0.1/secret' })
    expect(blocked.ok).toBe(false)
    if (!blocked.ok) {
      expect(blocked.error.code).toBe('BLOCKED_HOST')
    }

    const mockFetch: typeof fetch = async () => new Response('Server error', { status: 500 })
    const failed = await fetchReadable({ url: 'https://example.com/500' }, { fetchImpl: mockFetch })
    expect(failed.ok).toBe(false)
    if (!failed.ok) {
      expect(failed.error.code).toBe('HTTP_ERROR')
    }

    const plainFetch: typeof fetch = async () =>
      new Response('Plain markdown body', {
        status: 200,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      })
    const plain = await fetchReadable(
      { url: 'https://example.com/readme.txt' },
      { fetchImpl: plainFetch },
    )
    expect(plain.ok).toBe(true)
    if (plain.ok) {
      expect(plain.data.domain).toBe('example.com')
      expect(plain.data.markdown).toBe('Plain markdown body')
    }
  })
})

describe('gathering: parseFeed & fetchFeed', () => {
  const nowMs = Date.parse('2026-12-24T12:00:00Z')

  it('parses RSS 2.0 with CDATA, filters by sinceHours, and sorts newest first', () => {
    const rss = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/">
        <channel>
          <title>Agora Engineering Blog</title>
          <item>
            <title><![CDATA[Older Post]]></title>
            <link>https://example.com/old</link>
            <description>Too old for 24h window</description>
            <pubDate>Tue, 22 Dec 2026 10:00:00 GMT</pubDate>
          </item>
          <item>
            <title><![CDATA[Recent Post &amp; Update]]></title>
            <link>https://example.com/recent</link>
            <content:encoded><![CDATA[<p>Hello <b>world</b></p>]]></content:encoded>
            <pubDate>Thu, 24 Dec 2026 08:00:00 GMT</pubDate>
          </item>
          <item>
            <title>Newest Post</title>
            <link>https://example.com/newest</link>
            <description>Fresh entry</description>
            <pubDate>Thu, 24 Dec 2026 11:30:00 GMT</pubDate>
          </item>
        </channel>
      </rss>`

    const feed = parseFeed(rss, { sinceHours: 24, limit: 10, nowMs })
    expect(feed.feedTitle).toBe('Agora Engineering Blog')
    expect(feed.items).toHaveLength(2)
    expect(feed.items[0]?.title).toBe('Newest Post')
    expect(feed.items[1]?.title).toBe('Recent Post & Update')
    expect(feed.items[1]?.summary).toBe('Hello world')
  })

  it('parses Atom feeds with alternate links and updated dates', () => {
    const atom = `<?xml version="1.0" encoding="utf-8"?>
      <feed xmlns="http://www.w3.org/2005/Atom">
        <title>Systems Weekly</title>
        <entry>
          <title>Zero-copy parsers</title>
          <link rel="self" href="https://example.com/feed/1" />
          <link rel="alternate" href="https://example.com/posts/zero-copy" />
          <summary>Fast parsing patterns.</summary>
          <updated>2026-12-24T09:00:00Z</updated>
        </entry>
      </feed>`

    const feed = parseFeed(atom, { sinceHours: 24, nowMs })
    expect(feed.feedTitle).toBe('Systems Weekly')
    expect(feed.items).toEqual([
      {
        title: 'Zero-copy parsers',
        url: 'https://example.com/posts/zero-copy',
        summary: 'Fast parsing patterns.',
        publishedAt: '2026-12-24T09:00:00.000Z',
      },
    ])
  })

  it('parses JSON Feed 1.1 and strips content_html', () => {
    const jsonFeed = JSON.stringify({
      version: 'https://jsonfeed.org/version/1.1',
      title: 'Edge Digest',
      items: [
        {
          id: '1',
          external_url: 'https://example.com/json-1',
          title: 'JSON Item',
          content_html: '<p>Summary <em>text</em> here.</p>',
          date_published: '2026-12-24T10:15:00Z',
        },
        {
          id: '2',
          url: 'https://example.com/json-old',
          title: 'Old JSON Item',
          summary: 'Should be filtered',
          date_published: '2026-12-20T00:00:00Z',
        },
      ],
    })

    const feed = parseFeed(jsonFeed, { sinceHours: 24, nowMs })
    expect(feed.feedTitle).toBe('Edge Digest')
    expect(feed.items).toHaveLength(1)
    expect(feed.items[0]).toEqual({
      title: 'JSON Item',
      url: 'https://example.com/json-1',
      summary: 'Summary text here.',
      publishedAt: '2026-12-24T10:15:00.000Z',
    })
  })

  it('returns structured FEED_PARSE_ERROR for unrecognized payloads', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response('<html>Not a feed</html>', { status: 200 })
    const res = await fetchFeed(
      { url: 'https://example.com/not-a-feed' },
      { fetchImpl: mockFetch, nowMs },
    )
    expect(res.ok).toBe(false)
    if (!res.ok) {
      expect(res.error.code).toBe('FEED_PARSE_ERROR')
    }
  })

  it('isolates failing feeds during parallel fetching', async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.includes('good')) {
        return new Response(
          `<rss version="2.0"><channel><title>Good Feed</title><item><title>OK</title><link>https://good.example/1</link><description>Hi</description><pubDate>Thu, 24 Dec 2026 11:00:00 GMT</pubDate></item></channel></rss>`,
          { status: 200 },
        )
      }
      return new Promise<Response>((_resolve, reject) => {
        setTimeout(() => reject(new Error('boom')), 10)
      })
    }

    const [good, bad] = await Promise.all([
      fetchFeed({ url: 'https://good.example/rss' }, { fetchImpl: mockFetch, nowMs }),
      fetchFeed({ url: 'https://bad.example/rss' }, { fetchImpl: mockFetch, nowMs }),
    ])
    expect(good.ok).toBe(true)
    expect(bad.ok).toBe(false)
    if (bad.ok === false) {
      expect(bad.error.code).toBe('FETCH_ERROR')
    }
  })
})

describe('gathering: webSearch & createGatheringTools', () => {
  it('validates input with Zod and delegates to pluggable SearchProvider', async () => {
    const searchMock = vi.fn<SearchProvider['search']>(async () => [
      { title: 'Result 1', url: 'https://a.example.com/1', domain: '', snippet: 'Snippet 1' },
      {
        title: 'Result 2',
        url: 'https://b.example.com/2',
        domain: 'b.example.com',
        snippet: 'Snippet 2',
      },
    ])
    const provider: SearchProvider = { search: searchMock }

    const invalid = await webSearch({ query: '   ' }, { provider })
    expect(invalid.ok).toBe(false)
    expect(searchMock).not.toHaveBeenCalled()

    const res = await webSearch({ query: 'edge runtime', recency: 'week', limit: 1 }, { provider })
    expect(res.ok).toBe(true)
    expect(searchMock).toHaveBeenCalledWith(
      { query: 'edge runtime', recency: 'week', limit: 1 },
      { signal: undefined },
    )
    if (res.ok) {
      expect(res.data.results).toEqual([
        {
          title: 'Result 1',
          url: 'https://a.example.com/1',
          domain: 'a.example.com',
          snippet: 'Snippet 1',
        },
      ])
    }
  })

  it('catches provider errors into structured SEARCH_ERROR', async () => {
    const provider: SearchProvider = {
      search: async () => {
        throw new Error('rate limited')
      },
    }
    const tools = createGatheringTools({ searchProvider: provider })
    const res = await tools.web_search.execute({ query: 'news' })
    expect(res.ok).toBe(false)
    if (!res.ok) {
      expect(res.error.code).toBe('SEARCH_ERROR')
      expect(res.error.message).toContain('rate limited')
    }
  })
})
