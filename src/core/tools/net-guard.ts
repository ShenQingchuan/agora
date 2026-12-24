export const DEFAULT_TIMEOUT_MS = 8_000
export const DEFAULT_MAX_REDIRECTS = 3
export const DEFAULT_MAX_BYTES = 2 * 1024 * 1024 // 2 MB

export type NetGuardErrorCode =
  | 'INVALID_URL'
  | 'BLOCKED_PROTOCOL'
  | 'BLOCKED_HOST'
  | 'TOO_MANY_REDIRECTS'
  | 'INVALID_REDIRECT'
  | 'BODY_TOO_LARGE'
  | 'TIMEOUT'
  | 'FETCH_ERROR'

export class NetGuardError extends Error {
  readonly code: NetGuardErrorCode

  constructor(code: NetGuardErrorCode, message: string) {
    super(message)
    this.name = 'NetGuardError'
    this.code = code
  }
}

export interface SafeFetchOptions extends Omit<RequestInit, 'redirect'> {
  fetchImpl?: typeof fetch
  timeoutMs?: number
  maxRedirects?: number
  maxBytes?: number
}

export interface SafeFetchResult {
  ok: true
  url: string
  status: number
  headers: Headers
  body: Uint8Array
  text: () => string
}

export type SafeFetchOutcome =
  | SafeFetchResult
  | {
      ok: false
      error: { code: NetGuardErrorCode; message: string }
      url?: string
      status?: number
    }

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])

function parseIpv4(hostname: string): [number, number, number, number] | null {
  const parts = hostname.split('.')
  if (parts.length !== 4) return null
  const octets: number[] = []
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null
    const n = Number(part)
    if (!Number.isInteger(n) || n < 0 || n > 255) return null
    octets.push(n)
  }
  return [octets[0]!, octets[1]!, octets[2]!, octets[3]!]
}

function isBlockedIpv4(octets: [number, number, number, number]): boolean {
  const [a, b] = octets
  // 0.0.0.0/8 (unspecified / current network)
  if (a === 0) return true
  // 10.0.0.0/8 (private RFC1918)
  if (a === 10) return true
  // 100.64.0.0/10 (carrier-grade NAT)
  if (a === 100 && b >= 64 && b <= 127) return true
  // 127.0.0.0/8 (loopback)
  if (a === 127) return true
  // 169.254.0.0/16 (link-local & cloud metadata 169.254.169.254)
  if (a === 169 && b === 254) return true
  // 172.16.0.0/12 (private RFC1918)
  if (a === 172 && b >= 16 && b <= 31) return true
  // 192.168.0.0/16 (private RFC1918)
  if (a === 192 && b === 168) return true
  return false
}

function expandIpv6(rawHost: string): number[] | null {
  const host = rawHost.toLowerCase()
  if (!host.includes(':')) return null

  const zoneIdx = host.indexOf('%')
  const cleaned = zoneIdx >= 0 ? host.slice(0, zoneIdx) : host

  // Handle embedded IPv4 tail (e.g. ::ffff:127.0.0.1)
  let ipv6Part = cleaned
  let tailGroups: number[] = []
  const lastColon = cleaned.lastIndexOf(':')
  if (lastColon >= 0) {
    const tail = cleaned.slice(lastColon + 1)
    if (tail.includes('.')) {
      const v4 = parseIpv4(tail)
      if (!v4) return null
      tailGroups = [(v4[0] << 8) | v4[1], (v4[2] << 8) | v4[3]]
      ipv6Part = cleaned.slice(0, lastColon)
      if (ipv6Part.endsWith(':')) {
        ipv6Part += ''
      }
    }
  }

  const targetLen = 8 - tailGroups.length
  const halves = ipv6Part.split('::')
  if (halves.length > 2) return null

  const parseSide = (side: string): number[] | null => {
    if (!side) return []
    const items = side.split(':').filter((s) => s.length > 0)
    const nums: number[] = []
    for (const item of items) {
      if (!/^[0-9a-f]{1,4}$/.test(item)) return null
      nums.push(Number.parseInt(item, 16))
    }
    return nums
  }

  if (halves.length === 1) {
    const groups = parseSide(halves[0]!)
    if (!groups || groups.length !== targetLen) return null
    return [...groups, ...tailGroups]
  }

  const left = parseSide(halves[0]!)
  const right = parseSide(halves[1]!)
  if (!left || !right) return null
  const missing = targetLen - left.length - right.length
  if (missing < 0) return null
  return [...left, ...Array.from<number>({ length: missing }).fill(0), ...right, ...tailGroups]
}

function isBlockedIpv6(groups: number[]): boolean {
  const isAllZero = groups.every((g) => g === 0)
  // :: (unspecified)
  if (isAllZero) return true

  // ::1 (loopback)
  const isLoopback =
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0 &&
    groups[6] === 0 &&
    groups[7] === 1
  if (isLoopback) return true

  // ::ffff:0:0/96 (IPv4-mapped IPv6)
  const isIpv4Mapped =
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0xffff
  if (isIpv4Mapped) {
    const hi = groups[6]!
    const lo = groups[7]!
    const v4: [number, number, number, number] = [
      (hi >> 8) & 0xff,
      hi & 0xff,
      (lo >> 8) & 0xff,
      lo & 0xff,
    ]
    return isBlockedIpv4(v4)
  }

  const first = groups[0]!
  // fe80::/10 (link-local: fe80..febf)
  if ((first & 0xffc0) === 0xfe80) return true
  // fc00::/7 (unique local: fc00..fdff)
  if ((first & 0xfe00) === 0xfc00) return true

  return false
}

function normalizeHostname(hostname: string): string {
  let normalized = hostname.toLowerCase().trim()
  if (normalized.startsWith('[') && normalized.endsWith(']')) {
    normalized = normalized.slice(1, -1)
  }
  while (normalized.endsWith('.')) {
    normalized = normalized.slice(0, -1)
  }
  return normalized
}

export function validatePublicUrl(rawUrl: string): URL {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new NetGuardError('INVALID_URL', `Invalid URL: ${rawUrl}`)
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new NetGuardError(
      'BLOCKED_PROTOCOL',
      `Blocked URL protocol "${parsed.protocol}". Only http: and https: are allowed.`,
    )
  }

  const hostname = normalizeHostname(parsed.hostname)
  if (!hostname) {
    throw new NetGuardError('INVALID_URL', 'URL hostname is empty.')
  }

  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname === 'metadata.google.internal'
  ) {
    throw new NetGuardError('BLOCKED_HOST', `Blocked hostname: ${hostname}`)
  }

  const ipv4 = parseIpv4(hostname)
  if (ipv4 && isBlockedIpv4(ipv4)) {
    throw new NetGuardError('BLOCKED_HOST', `Blocked private or reserved IPv4 address: ${hostname}`)
  }

  if (hostname.includes(':')) {
    const ipv6 = expandIpv6(hostname)
    if (!ipv6 || isBlockedIpv6(ipv6)) {
      throw new NetGuardError(
        'BLOCKED_HOST',
        `Blocked private, loopback, or invalid IPv6 address: ${hostname}`,
      )
    }
  }

  return parsed
}

async function readBodyWithLimit(response: Response, maxBytes: number): Promise<Uint8Array> {
  const contentLengthHeader = response.headers.get('content-length')
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader)
    if (Number.isFinite(declared) && declared > maxBytes) {
      await response.body?.cancel().catch(() => undefined)
      throw new NetGuardError(
        'BODY_TOO_LARGE',
        `Response Content-Length (${declared} bytes) exceeds limit (${maxBytes} bytes).`,
      )
    }
  }

  if (!response.body) {
    const buf = new Uint8Array(await response.arrayBuffer())
    if (buf.byteLength > maxBytes) {
      throw new NetGuardError(
        'BODY_TOO_LARGE',
        `Response body (${buf.byteLength} bytes) exceeds limit (${maxBytes} bytes).`,
      )
    }
    return buf
  }

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value || value.byteLength === 0) continue
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined)
        throw new NetGuardError(
          'BODY_TOO_LARGE',
          `Response body exceeded limit (${maxBytes} bytes) while streaming.`,
        )
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }

  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return merged
}

export async function safeFetch(
  rawUrl: string,
  options: SafeFetchOptions = {},
): Promise<SafeFetchResult> {
  const {
    fetchImpl = fetch,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    maxRedirects = DEFAULT_MAX_REDIRECTS,
    maxBytes = DEFAULT_MAX_BYTES,
    signal: callerSignal,
    ...requestInit
  } = options

  let currentUrl = validatePublicUrl(rawUrl)
  let currentMethod = (requestInit.method ?? 'GET').toUpperCase()
  let currentBody = requestInit.body
  let redirectsFollowed = 0

  const controller = new AbortController()
  let timedOut = false

  const onCallerAbort = () => {
    controller.abort(callerSignal?.reason)
  }
  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort(callerSignal.reason)
    } else {
      callerSignal.addEventListener('abort', onCallerAbort, { once: true })
    }
  }

  const timer = setTimeout(() => {
    timedOut = true
    controller.abort(new NetGuardError('TIMEOUT', `Request timed out after ${timeoutMs}ms.`))
  }, timeoutMs)

  try {
    while (true) {
      let response: Response
      try {
        response = await fetchImpl(currentUrl.toString(), {
          ...requestInit,
          method: currentMethod,
          body: currentMethod === 'GET' || currentMethod === 'HEAD' ? undefined : currentBody,
          redirect: 'manual',
          signal: controller.signal,
        })
      } catch (err) {
        if (err instanceof NetGuardError) throw err
        if (timedOut || controller.signal.aborted) {
          throw new NetGuardError(
            'TIMEOUT',
            timedOut
              ? `Request timed out after ${timeoutMs}ms.`
              : `Request aborted: ${err instanceof Error ? err.message : String(err)}`,
          )
        }
        throw new NetGuardError(
          'FETCH_ERROR',
          `Fetch failed for ${currentUrl.toString()}: ${err instanceof Error ? err.message : String(err)}`,
        )
      }

      if (REDIRECT_STATUSES.has(response.status)) {
        await response.body?.cancel().catch(() => undefined)
        if (redirectsFollowed >= maxRedirects) {
          throw new NetGuardError(
            'TOO_MANY_REDIRECTS',
            `Exceeded maximum redirect limit (${maxRedirects}).`,
          )
        }
        const location = response.headers.get('location')
        if (!location) {
          throw new NetGuardError(
            'INVALID_REDIRECT',
            `Redirect response (${response.status}) missing Location header.`,
          )
        }
        let resolved: string
        try {
          resolved = new URL(location, currentUrl).toString()
        } catch {
          throw new NetGuardError('INVALID_REDIRECT', `Invalid redirect location: ${location}`)
        }
        currentUrl = validatePublicUrl(resolved)
        redirectsFollowed += 1
        if (
          response.status === 303 ||
          ((response.status === 301 || response.status === 302) && currentMethod === 'POST')
        ) {
          currentMethod = 'GET'
          currentBody = undefined
        }
        continue
      }

      let body: Uint8Array
      try {
        body = await readBodyWithLimit(response, maxBytes)
      } catch (err) {
        if (err instanceof NetGuardError) throw err
        if (timedOut || controller.signal.aborted) {
          throw new NetGuardError(
            'TIMEOUT',
            timedOut
              ? `Request timed out after ${timeoutMs}ms.`
              : `Response read aborted: ${err instanceof Error ? err.message : String(err)}`,
          )
        }
        throw new NetGuardError(
          'FETCH_ERROR',
          `Failed reading response body: ${err instanceof Error ? err.message : String(err)}`,
        )
      }

      let cachedText: string | undefined
      return {
        ok: true,
        url: currentUrl.toString(),
        status: response.status,
        headers: response.headers,
        body,
        text: () => {
          if (cachedText === undefined) {
            cachedText = new TextDecoder('utf-8', { fatal: false }).decode(body)
          }
          return cachedText
        },
      }
    }
  } finally {
    clearTimeout(timer)
    if (callerSignal) {
      callerSignal.removeEventListener('abort', onCallerAbort)
    }
  }
}

export async function safeFetchOutcome(
  rawUrl: string,
  options: SafeFetchOptions = {},
): Promise<SafeFetchOutcome> {
  try {
    return await safeFetch(rawUrl, options)
  } catch (err) {
    if (err instanceof NetGuardError) {
      return {
        ok: false,
        url: rawUrl,
        error: { code: err.code, message: err.message },
      }
    }
    return {
      ok: false,
      url: rawUrl,
      error: {
        code: 'FETCH_ERROR',
        message: err instanceof Error ? err.message : String(err),
      },
    }
  }
}
