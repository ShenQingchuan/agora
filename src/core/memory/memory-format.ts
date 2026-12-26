import {
  MEMORY_SECTIONS,
  type MemoryForgottenRecord,
  type MemoryItemRecord,
  type MemorySection,
  SECTION_LABELS,
} from './memory-schema'

export function formatAlias(aliasNo: number): string {
  return `m${aliasNo}`
}

export function parseAlias(input: string | number): number | null {
  if (typeof input === 'number') {
    if (!Number.isInteger(input) || input <= 0) return null
    return input
  }
  const trimmed = input.trim()
  const match = /^\[?\s*m?(\d+)\s*\]?$/i.exec(trimmed)
  if (!match?.[1]) return null
  const num = Number.parseInt(match[1], 10)
  return Number.isInteger(num) && num > 0 ? num : null
}

export function toHalfWidth(str: string): string {
  let out = ''
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i)
    if (code === 0x3000) {
      out += ' '
    } else if (code >= 0xff01 && code <= 0xff5e) {
      out += String.fromCharCode(code - 0xfee0)
    } else {
      out += str.charAt(i)
    }
  }
  return out
}

export function normalizeMemoryText(text: string): string {
  return toHalfWidth(text).toLowerCase().replace(/\s+/g, '')
}

export function isBlacklistedContent(
  content: string,
  forgotten: readonly Pick<MemoryForgottenRecord, 'content'>[],
): boolean {
  const normalized = normalizeMemoryText(content)
  if (!normalized) return false
  for (const entry of forgotten) {
    const entryNorm = normalizeMemoryText(entry.content)
    if (!entryNorm) continue
    if (normalized === entryNorm) return true
    if (entryNorm.length >= 4 && normalized.includes(entryNorm)) return true
  }
  return false
}

export function formatIsoDateBeijing(timestampMs: number): string {
  const beijingMs = timestampMs + 8 * 60 * 60 * 1000
  const d = new Date(beijingMs)
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function renderMemoryPrompt(
  items: readonly Pick<MemoryItemRecord, 'aliasNo' | 'section' | 'content' | 'noteName'>[],
): string {
  const grouped: Record<
    MemorySection,
    Pick<MemoryItemRecord, 'aliasNo' | 'content' | 'noteName'>[]
  > = {
    preference: [],
    ongoing: [],
    agreement: [],
  }

  const sorted = [...items].sort((a, b) => a.aliasNo - b.aliasNo)
  for (const item of sorted) {
    grouped[item.section].push(item)
  }

  const lines: string[] = []
  for (const section of MEMORY_SECTIONS) {
    const sectionItems = grouped[section]
    if (sectionItems.length === 0) continue
    lines.push(`## ${SECTION_LABELS[section]}`)
    for (const item of sectionItems) {
      const noteSuffix = item.noteName ? ` → 笔记：${item.noteName}` : ''
      lines.push(`- [${formatAlias(item.aliasNo)}] ${item.content}${noteSuffix}`)
    }
  }
  return lines.join('\n')
}
