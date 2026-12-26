export function parseTags(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : []
  } catch {
    return []
  }
}

export function encodeCursor(publishedAt: number, id: string): string {
  return `${publishedAt}_${id}`
}

export function decodeCursor(
  cursor: string | undefined,
): { publishedAt: number; id: string } | undefined {
  if (!cursor) return undefined
  const idx = cursor.indexOf('_')
  if (idx <= 0) return undefined
  const publishedAt = Number(cursor.slice(0, idx))
  const id = cursor.slice(idx + 1)
  if (!Number.isFinite(publishedAt) || !id) return undefined
  return { publishedAt, id }
}
