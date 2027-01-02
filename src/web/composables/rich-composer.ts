import type { ChatImageRefDTO } from '../../core/actor/protocol'

export type TriggerKind = 'mention' | 'slash'

export interface TriggerOption {
  id: string
  label: string
  description?: string
  kind: TriggerKind
  avatarSeed?: string
}

export interface ActiveTrigger {
  kind: TriggerKind
  start: number
  end: number
  query: string
}

export interface ComposerToken {
  type: 'mention' | 'command'
  id: string
  label: string
}

export interface PastedSnippet {
  id: string
  charCount: number
  preview: string
  content: string
}

export interface ComposerSubmitPayload {
  text: string
  tokens: ComposerToken[]
  pastes: PastedSnippet[]
  images?: ChatImageRefDTO[]
}

export interface KeydownLike {
  key: string
  shiftKey?: boolean
  ctrlKey?: boolean
  metaKey?: boolean
  altKey?: boolean
  isComposing?: boolean
  keyCode?: number
}

export const PASTE_COLLAPSE_THRESHOLD = 1500

export function parseActiveTrigger(text: string, caretIndex: number): ActiveTrigger | null {
  const safeCaret = Math.max(0, Math.min(caretIndex, text.length))
  const before = text.slice(0, safeCaret)

  // Match @mention or /slash at start of text or after whitespace
  const match = /(^|[\s\n])([@/])([^\s@/]*)$/.exec(before)
  if (!match) return null

  const prefixLen = (match[1] ?? '').length
  const symbol = match[2] ?? ''
  const query = match[3] ?? ''
  const start = match.index + prefixLen

  return {
    kind: symbol === '@' ? 'mention' : 'slash',
    start,
    end: safeCaret,
    query,
  }
}

export function filterTriggerOptions(
  options: readonly TriggerOption[],
  kind: TriggerKind,
  query: string,
): TriggerOption[] {
  const normalized = query.trim().toLowerCase()
  return options.filter((opt) => {
    if (opt.kind !== kind) return false
    if (!normalized) return true
    return (
      opt.label.toLowerCase().includes(normalized) ||
      opt.id.toLowerCase().includes(normalized) ||
      (opt.description?.toLowerCase().includes(normalized) ?? false)
    )
  })
}

export function insertTriggerToken(
  text: string,
  trigger: ActiveTrigger,
  option: TriggerOption,
): {
  nextText: string
  nextCaret: number
  token: ComposerToken
} {
  const symbol = option.kind === 'mention' ? '@' : '/'
  const insertion = `${symbol}${option.label} `
  const nextText = text.slice(0, trigger.start) + insertion + text.slice(trigger.end)
  const nextCaret = trigger.start + insertion.length

  return {
    nextText,
    nextCaret,
    token: {
      type: option.kind === 'mention' ? 'mention' : 'command',
      id: option.id,
      label: option.label,
    },
  }
}

export function isImeActive(
  event: Pick<KeydownLike, 'isComposing' | 'keyCode'>,
  imeComposing: boolean,
): boolean {
  return imeComposing || Boolean(event.isComposing) || event.keyCode === 229
}

export function isTriggerNavBlocked(
  imeComposing: boolean,
  event: Pick<KeydownLike, 'isComposing' | 'keyCode'>,
): boolean {
  return isImeActive(event, imeComposing)
}

export function shouldSubmitOnKeydown(event: KeydownLike, imeComposing: boolean): boolean {
  if (event.key !== 'Enter') return false
  if (isImeActive(event, imeComposing)) return false
  if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return false
  return true
}

export function shouldCollapsePaste(text: string, threshold = PASTE_COLLAPSE_THRESHOLD): boolean {
  return text.length > threshold
}

export function createPastedSnippet(content: string, id = `paste-${Date.now()}`): PastedSnippet {
  const compact = content.replace(/\s+/g, ' ').trim()
  return {
    id,
    charCount: content.length,
    preview: compact.slice(0, 64) + (compact.length > 64 ? '…' : ''),
    content,
  }
}
