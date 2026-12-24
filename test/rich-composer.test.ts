import { describe, expect, it } from 'vite-plus/test'
import {
  createPastedSnippet,
  filterTriggerOptions,
  insertTriggerToken,
  isTriggerNavBlocked,
  parseActiveTrigger,
  shouldCollapsePaste,
  shouldSubmitOnKeydown,
  type TriggerOption,
} from '../src/web/composables/rich-composer'

const options: TriggerOption[] = [
  { id: 'ai-infra', label: 'AI Infra 雷达', description: '推理与算力', kind: 'mention' },
  { id: 'paper-digest', label: '论文精读官', description: 'arXiv 新稿', kind: 'mention' },
  { id: 'schedule', label: 'schedule', description: '调整定时频率', kind: 'slash' },
  { id: 'pause', label: 'pause', description: '暂停定时任务', kind: 'slash' },
]

describe('rich-composer trigger logic', () => {
  it('detects @ mention trigger at start and after whitespace', () => {
    expect(parseActiveTrigger('@', 1)).toEqual({
      kind: 'mention',
      start: 0,
      end: 1,
      query: '',
    })
    expect(parseActiveTrigger('请教 @pap', 7)).toEqual({
      kind: 'mention',
      start: 3,
      end: 7,
      query: 'pap',
    })
    expect(parseActiveTrigger('mail@example.com', 16)).toBeNull()
  })

  it('detects / slash command trigger at line start or after whitespace', () => {
    expect(parseActiveTrigger('/sch', 4)).toEqual({
      kind: 'slash',
      start: 0,
      end: 4,
      query: 'sch',
    })
    expect(parseActiveTrigger('你好\n/pau', 7)).toEqual({
      kind: 'slash',
      start: 3,
      end: 7,
      query: 'pau',
    })
    expect(parseActiveTrigger('https://example.com/path', 24)).toBeNull()
  })

  it('filters options by kind and query across label, id, and description', () => {
    expect(filterTriggerOptions(options, 'mention', 'arxiv').map((o) => o.id)).toEqual([
      'paper-digest',
    ])
    expect(filterTriggerOptions(options, 'slash', 'sch').map((o) => o.id)).toEqual(['schedule'])
    expect(filterTriggerOptions(options, 'slash', '')).toHaveLength(2)
  })

  it('inserts mention and slash tokens cleanly and returns serialized token', () => {
    const trigger = parseActiveTrigger('请问 @pap 怎么看', 7)!
    const target = options[1]!
    const result = insertTriggerToken('请问 @pap 怎么看', trigger, target)
    expect(result.nextText).toBe('请问 @论文精读官  怎么看')
    expect(result.nextCaret).toBe('请问 @论文精读官 '.length)
    expect(result.token).toEqual({
      type: 'mention',
      id: 'paper-digest',
      label: '论文精读官',
    })
  })
})

describe('rich-composer keyboard and Chinese IME guard', () => {
  it('submits on plain Enter only when IME is not composing', () => {
    expect(shouldSubmitOnKeydown({ key: 'Enter' }, false)).toBe(true)
    expect(shouldSubmitOnKeydown({ key: 'Enter', shiftKey: true }, false)).toBe(false)
    expect(shouldSubmitOnKeydown({ key: 'Enter', ctrlKey: true }, false)).toBe(false)
    expect(shouldSubmitOnKeydown({ key: 'Enter', metaKey: true }, false)).toBe(false)
    expect(shouldSubmitOnKeydown({ key: 'a' }, false)).toBe(false)
  })

  it('blocks Enter submit and popover navigation during Chinese IME composition', () => {
    expect(shouldSubmitOnKeydown({ key: 'Enter' }, true)).toBe(false)
    expect(shouldSubmitOnKeydown({ key: 'Enter', isComposing: true }, false)).toBe(false)
    expect(shouldSubmitOnKeydown({ key: 'Enter', keyCode: 229 }, false)).toBe(false)

    expect(isTriggerNavBlocked(true, {})).toBe(true)
    expect(isTriggerNavBlocked(false, { isComposing: true })).toBe(true)
    expect(isTriggerNavBlocked(false, { keyCode: 229 })).toBe(true)
    expect(isTriggerNavBlocked(false, {})).toBe(false)
  })

  it('collapses long pasted text over threshold into a snippet', () => {
    expect(shouldCollapsePaste('a'.repeat(1500))).toBe(false)
    expect(shouldCollapsePaste('a'.repeat(1501))).toBe(true)

    const snippet = createPastedSnippet('长文本'.repeat(600), 'paste-test')
    expect(snippet.id).toBe('paste-test')
    expect(snippet.charCount).toBe(1800)
    expect(snippet.preview.endsWith('…')).toBe(true)
  })
})
