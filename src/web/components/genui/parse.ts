/** A single node inside a GenUI block. */
export interface GenUiNode {
  type: string
  children?: GenUiNode[]
  [key: string]: unknown
}

export interface ParsedGenUi {
  nodes: GenUiNode[]
  /** Number of complete non-empty lines that failed JSON/node validation. */
  skipped: number
}

export type ChartKind = 'bar' | 'line' | 'area' | 'pie'
export type ChartAspectRatio = '16:9' | '2:1' | '1:1'

export interface NormalizedChartSpec {
  kind: ChartKind
  title?: string
  x: string
  y: string
  series?: string
  aspectRatio: ChartAspectRatio
  data: Record<string, unknown>[]
}

const CLOSERS: Record<string, string> = { '{': '}', '[': ']' }

/** Append missing closing quotes and brackets so an in-flight JSON line can be parsed. */
export function closePartialJson(text: string): string {
  const stack: string[] = []
  let inString = false
  let escaped = false
  for (const char of text) {
    if (inString) {
      if (escaped) {
        escaped = false
      } else if (char === '\\') {
        escaped = true
      } else if (char === '"') {
        inString = false
      }
    } else if (char === '"') {
      inString = true
    } else if (char === '{' || char === '[') {
      stack.push(CLOSERS[char]!)
    } else if (char === '}' || char === ']') {
      stack.pop()
    }
  }
  let body = escaped ? text.slice(0, -1) : text
  if (inString) body += '"'
  body = body.trimEnd()
  if (body.endsWith(':')) body += 'null'
  else if (body.endsWith(',')) body = body.slice(0, -1)
  return body + stack.reverse().join('')
}

/** Last comma outside a string literal, used to trim half-written key/value pairs. */
function lastSeparator(text: string): number {
  let inString = false
  let escaped = false
  let index = -1
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (inString) {
      if (escaped) {
        escaped = false
      } else if (char === '\\') {
        escaped = true
      } else if (char === '"') {
        inString = false
      }
    } else if (char === '"') {
      inString = true
    } else if (char === ',') {
      index = i
    }
  }
  return index
}

function parsePartialJson(text: string): unknown {
  let rest = text
  for (let attempt = 0; attempt < 4 && rest; attempt++) {
    try {
      return JSON.parse(closePartialJson(rest))
    } catch {
      // retry by trimming the trailing incomplete entry
    }
    const cut = lastSeparator(rest)
    if (cut < 0) return undefined
    rest = rest.slice(0, cut)
  }
  return undefined
}

/** Only vertical containers grow strictly downward and can safely reveal finished children while open. */
const GROWS_DOWNWARD = new Set(['vstack', 'box'])

function normalizeNode(value: unknown, open: boolean): GenUiNode | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const raw = value as Record<string, unknown>
  if (typeof raw.type !== 'string' || !raw.type.trim()) return undefined

  const node: GenUiNode = { ...raw, type: raw.type.trim() }
  if (Array.isArray(raw.children)) {
    const last = raw.children.length - 1
    node.children = raw.children
      .map((child, index) => normalizeNode(child, open && index === last))
      .filter((child): child is GenUiNode => Boolean(child))
  } else {
    delete node.children
  }

  if (open && !(GROWS_DOWNWARD.has(node.type) && node.children?.length)) {
    return undefined
  }
  return node
}

/**
 * Line-by-line streaming parser for `genui` blocks.
 * Completed lines are cached by raw line string so object references stay stable and charts avoid redrawing.
 * Also supports a single multi-line JSON object/array fallback when the block is closed.
 */
export function createGenUiParser() {
  const cache = new Map<string, GenUiNode | null>()

  return (source: string, closed: boolean): ParsedGenUi => {
    const trimmed = source.trim()
    if (!trimmed) return { nodes: [], skipped: 0 }

    const lines = source.split('\n')
    const tail = closed ? '' : (lines.pop() ?? '')
    const nodes: GenUiNode[] = []
    let skipped = 0

    for (const line of lines) {
      if (!line.trim()) continue
      if (!cache.has(line)) {
        let value: unknown
        try {
          value = JSON.parse(line)
        } catch {
          // handled as skipped below
        }
        cache.set(line, normalizeNode(value, false) ?? null)
      }
      const node = cache.get(line)
      if (node) nodes.push(node)
      else skipped += 1
    }

    if (tail.trim()) {
      const node = normalizeNode(parsePartialJson(tail), true)
      if (node) nodes.push(node)
    }

    // Fallback: if closed and line-by-line hit parse errors across multiple lines,
    // check whether the whole block is a single valid pretty-printed JSON object or array.
    if (closed && skipped > 0 && lines.length > 1) {
      const firstChar = trimmed[0]
      if (firstChar === '{' || firstChar === '[') {
        try {
          const whole = JSON.parse(trimmed)
          if (Array.isArray(whole)) {
            const parsed = whole
              .map((item) => normalizeNode(item, false))
              .filter((item): item is GenUiNode => Boolean(item))
            if (parsed.length > 0) {
              return { nodes: parsed, skipped: whole.length - parsed.length }
            }
          } else {
            const single = normalizeNode(whole, false)
            if (single) return { nodes: [single], skipped: 0 }
          }
        } catch {
          // leave line-by-line result as-is for graceful partial/source fallback
        }
      }
    }

    return { nodes, skipped }
  }
}

export function asText(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : ''
}

export function asFiniteNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return undefined
}

export function asRecords(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.filter(
        (item): item is Record<string, unknown> =>
          Boolean(item) && typeof item === 'object' && !Array.isArray(item),
      )
    : []
}

export function asEnum(value: unknown, allowed: ReadonlySet<string>): string | undefined {
  const text = asText(value).trim().toLowerCase()
  return allowed.has(text) ? text : undefined
}

export function isSafeImageUrl(value: unknown): boolean {
  const src = asText(value).trim()
  if (!src) return false
  if (src.startsWith('/') && !src.startsWith('//')) return true
  try {
    const parsed = new URL(src)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
  } catch {
    return false
  }
}

function normalizeChartKind(value: unknown): ChartKind {
  const kind = asText(value).trim().toLowerCase()
  if (kind === 'line' || kind === 'area' || kind === 'pie') return kind
  return 'bar'
}

function normalizeAspectRatio(value: unknown): ChartAspectRatio {
  const ratio = asText(value).trim()
  if (ratio === '2:1' || ratio === '1:1') return ratio
  return '16:9'
}

/**
 * Parse and validate a chart specification from either a raw JSON string (` ```chart ` block)
 * or a GenUI `chart` node object.
 */
export function parseChartSpec(
  input: string | Record<string, unknown>,
): NormalizedChartSpec | undefined {
  let raw: Record<string, unknown> | undefined
  if (typeof input === 'string') {
    const trimmed = input.trim()
    if (!trimmed) return undefined
    try {
      const parsed = JSON.parse(trimmed)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
      raw = parsed as Record<string, unknown>
    } catch {
      return undefined
    }
  } else if (input && typeof input === 'object' && !Array.isArray(input)) {
    raw = input
  }

  if (!raw) return undefined

  // Allow wrapping `{ spec: { ... } }` while keeping simple flat format primary.
  const source =
    raw.spec && typeof raw.spec === 'object' && !Array.isArray(raw.spec)
      ? (raw.spec as Record<string, unknown>)
      : raw

  const rawData = Array.isArray(source.data)
    ? source.data
    : Array.isArray((source.data as Record<string, unknown> | undefined)?.values)
      ? (source.data as Record<string, unknown>).values
      : undefined
  const data = asRecords(rawData)
  const x = asText(source.x || source.xField || source.categoryField).trim()
  const y = asText(source.y || source.yField || source.valueField).trim()
  if (!data.length || !x || !y) return undefined

  // Ensure at least one finite numeric datum exists on the y field.
  const hasNumericY = data.some((row) => asFiniteNumber(row[y]) !== undefined)
  if (!hasNumericY) return undefined

  const title = asText(source.title).trim() || undefined
  const series = asText(source.series || source.seriesField).trim() || undefined
  const kind = normalizeChartKind(source.kind ?? source.type)
  const aspectRatio = normalizeAspectRatio(source.aspectRatio)

  return {
    kind,
    title,
    x,
    y,
    series,
    aspectRatio,
    data,
  }
}

/** Validate a GenUI node tree shape (useful for tests and diagnostics). */
export function validateGenUiNode(value: unknown): value is GenUiNode {
  return Boolean(normalizeNode(value, false))
}
