/**
 * Zero-dependency 5-field Cron parser & next-run calculator (minute hour dom month dow).
 * Platform-agnostic (runs identically in Node.js and Cloudflare Workers).
 */

interface CronField {
  values: Set<number>
  wildcard: boolean
}

export interface ParsedCron {
  minute: CronField
  hour: CronField
  dom: CronField
  month: CronField
  dow: CronField
}

function parseField(raw: string, min: number, max: number, normalizeDow = false): CronField {
  const trimmed = raw.trim()
  if (!trimmed) throw new Error(`Empty cron field`)

  const wildcard = trimmed === '*'
  const values = new Set<number>()
  const parts = trimmed.split(',')

  for (const part of parts) {
    const slashParts = part.split('/')
    if (slashParts.length > 2) {
      throw new Error(`Invalid cron step syntax: "${part}"`)
    }
    const rangePart = slashParts[0] ?? ''
    const stepPart = slashParts[1]
    const step = stepPart !== undefined ? Number(stepPart) : 1
    if (!Number.isInteger(step) || step <= 0) {
      throw new Error(`Invalid cron step: "${part}"`)
    }

    let start: number
    let end: number
    if (rangePart === '*' || rangePart === '') {
      start = min
      end = max
    } else if (rangePart.includes('-')) {
      const [sRaw, eRaw] = rangePart.split('-')
      if (rangePart.split('-').length !== 2) {
        throw new Error(`Invalid cron range: "${part}"`)
      }
      start = Number(sRaw)
      end = Number(eRaw)
    } else {
      start = Number(rangePart)
      end = stepPart !== undefined ? max : start
    }

    if (!Number.isInteger(start) || !Number.isInteger(end) || start > end) {
      throw new Error(`Invalid cron bounds: "${part}"`)
    }
    const maxBound = normalizeDow ? 7 : max
    if (start < min || end > maxBound) {
      throw new Error(`Cron value out of range [${min}, ${maxBound}]: "${part}"`)
    }

    for (let v = start; v <= end; v += step) {
      values.add(normalizeDow && v === 7 ? 0 : v)
    }
  }

  if (values.size === 0) {
    throw new Error(`Cron field matched no values: "${raw}"`)
  }
  return { values, wildcard }
}

export function parseCronExpr(expr: string): ParsedCron {
  const fields = expr.trim().split(/\s+/)
  if (fields.length !== 5) {
    throw new Error(`Cron expression must have exactly 5 fields, got ${fields.length}: "${expr}"`)
  }
  return {
    minute: parseField(fields[0]!, 0, 59),
    hour: parseField(fields[1]!, 0, 23),
    dom: parseField(fields[2]!, 1, 31),
    month: parseField(fields[3]!, 1, 12),
    dow: parseField(fields[4]!, 0, 6, true),
  }
}

export function validateCronExpr(expr: string): { ok: true } | { ok: false; error: string } {
  try {
    parseCronExpr(expr)
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

interface ZonedParts {
  minute: number
  hour: number
  dom: number
  month: number
  dow: number
}

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
}

function getZonedParts(date: Date, formatter: Intl.DateTimeFormat): ZonedParts {
  const parts = formatter.formatToParts(date)
  let minute = 0
  let hour = 0
  let dom = 1
  let month = 1
  let dow = 0
  for (const p of parts) {
    if (p.type === 'minute') minute = Number(p.value)
    else if (p.type === 'hour') hour = Number(p.value) % 24
    else if (p.type === 'day') dom = Number(p.value)
    else if (p.type === 'month') month = Number(p.value)
    else if (p.type === 'weekday') dow = WEEKDAY_MAP[p.value] ?? 0
  }
  return { minute, hour, dom, month, dow }
}

function matchesCron(parsed: ParsedCron, parts: ZonedParts): boolean {
  if (!parsed.minute.values.has(parts.minute)) return false
  if (!parsed.hour.values.has(parts.hour)) return false
  if (!parsed.month.values.has(parts.month)) return false

  const domMatch = parsed.dom.values.has(parts.dom)
  const dowMatch = parsed.dow.values.has(parts.dow)
  if (!parsed.dom.wildcard && !parsed.dow.wildcard) {
    return domMatch || dowMatch
  }
  return domMatch && dowMatch
}

/**
 * Computes the next timestamp (UTC ms) strictly after `fromMs` matching `cronExpr` in `timezone`.
 * Searches up to 366 days ahead with hour/day fast-forwarding for minimal CPU cost.
 */
export function computeNextCronRun(
  cronExpr: string,
  fromMs: number,
  timezone = 'Asia/Shanghai',
): number {
  const parsed = parseCronExpr(cronExpr)
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hour12: false,
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    weekday: 'short',
  })

  // Start at the next whole minute strictly after fromMs
  let cursor = Math.floor(fromMs / 60_000) * 60_000 + 60_000
  const maxCursor = cursor + 366 * 24 * 60 * 60_000

  while (cursor <= maxCursor) {
    const parts = getZonedParts(new Date(cursor), formatter)

    if (!parsed.month.values.has(parts.month)) {
      cursor += 24 * 60 * 60_000
      cursor = Math.floor(cursor / 3_600_000) * 3_600_000
      continue
    }

    const domOk = parsed.dom.wildcard || parsed.dom.values.has(parts.dom)
    const dowOk = parsed.dow.wildcard || parsed.dow.values.has(parts.dow)
    const dayOk = !parsed.dom.wildcard && !parsed.dow.wildcard ? domOk || dowOk : domOk && dowOk
    if (!dayOk) {
      cursor += 60 * 60_000
      continue
    }

    if (!parsed.hour.values.has(parts.hour)) {
      cursor += (60 - parts.minute) * 60_000
      continue
    }

    if (matchesCron(parsed, parts)) {
      return cursor
    }

    cursor += 60_000
  }

  throw new Error(`No matching cron occurrence found within 366 days for "${cronExpr}"`)
}
