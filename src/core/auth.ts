export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

export function extractBearerToken(authorization: string | undefined): string | undefined {
  if (!authorization) return undefined
  const match = /^Bearer\s+(.+)$/i.exec(authorization.trim())
  return match?.[1]?.trim() || undefined
}

export function extractCookieValue(
  cookieHeader: string | undefined,
  name: string,
): string | undefined {
  if (!cookieHeader) return undefined
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=')
    if (idx === -1) continue
    const key = part.slice(0, idx).trim()
    if (key === name) return decodeURIComponent(part.slice(idx + 1).trim())
  }
  return undefined
}

export function verifyAccessToken(
  expectedToken: string | undefined,
  authorization: string | undefined,
  cookieHeader: string | undefined,
): boolean {
  if (!expectedToken) return false
  const candidate =
    extractBearerToken(authorization) ?? extractCookieValue(cookieHeader, 'agora_session')
  if (!candidate) return false
  return constantTimeEqual(candidate, expectedToken)
}
