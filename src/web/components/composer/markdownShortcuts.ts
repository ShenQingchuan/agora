import { Extension, markInputRule, type Editor } from '@tiptap/vue-3'

/**
 * Enhances TipTap StarterKit with CJK-friendly & trailing-space Markdown shortcuts:
 * - Works right after Chinese text without needing a leading space (e.g. `这是**重点** `).
 * - Triggers on both closing delimiter (`**text**`) and trailing space (`**text** `).
 * - Handles macOS Chinese IME compositionend where `- `, `# `, `> `, `1. ` commit as one chunk.
 */
export const MarkdownLiveShortcuts = Extension.create({
  name: 'markdownLiveShortcuts',

  addInputRules() {
    const rules = []
    const { bold, italic, code, strike } = this.editor.schema.marks

    if (bold) {
      // Match `**text**` or `**text** ` (even immediately after CJK characters)
      rules.push(
        markInputRule({
          find: /(\*\*(?!\s)([^*\n]+?)(?<!\s)\*\*)\s$/,
          type: bold,
        }),
        markInputRule({
          find: /(\*\*(?!\s)([^*\n]+?)(?<!\s)\*\*)$/,
          type: bold,
        }),
      )
    }

    if (code) {
      rules.push(
        markInputRule({
          find: /(`([^`\n]+?)`)\s$/,
          type: code,
        }),
      )
    }

    if (strike) {
      rules.push(
        markInputRule({
          find: /(~~(?!\s)([^~\n]+?)(?<!\s)~~)\s$/,
          type: strike,
        }),
      )
    }

    if (italic) {
      rules.push(
        markInputRule({
          find: /(?:^|[^*])(\*(?!\s)([^*\n]+?)(?<!\s)\*)\s$/,
          type: italic,
        }),
      )
    }

    return rules
  },
})

/**
 * Fallback converter for CJK IME `compositionend` where ProseMirror skips `handleTextInput`.
 * Converts block prefixes (`- `, `* `, `1. `, `# `..`#### `, `> `) at the start of a paragraph,
 * and inline `**bold**` / `` `code` `` right before the caret.
 */
export function applyPendingMarkdownAfterIme(editor: Editor): void {
  const { selection } = editor.state
  if (!selection.empty) return
  const { $from } = selection
  if ($from.parent.type.name !== 'paragraph') return

  const blockStart = $from.start()
  const textBefore = $from.parent.textBetween(0, $from.parentOffset, '\0', '\0')

  // Block-level shortcuts at paragraph start
  if (/^[-*+]\s$/.test(textBefore)) {
    editor
      .chain()
      .deleteRange({ from: blockStart, to: blockStart + textBefore.length })
      .toggleBulletList()
      .run()
    return
  }

  if (/^\d+\.\s$/.test(textBefore)) {
    editor
      .chain()
      .deleteRange({ from: blockStart, to: blockStart + textBefore.length })
      .toggleOrderedList()
      .run()
    return
  }

  const headingMatch = /^(#{1,4})\s$/.exec(textBefore)
  if (headingMatch) {
    const level = headingMatch[1]!.length as 1 | 2 | 3 | 4
    editor
      .chain()
      .deleteRange({ from: blockStart, to: blockStart + textBefore.length })
      .setHeading({ level })
      .run()
    return
  }

  if (/^>\s$/.test(textBefore)) {
    editor
      .chain()
      .deleteRange({ from: blockStart, to: blockStart + textBefore.length })
      .toggleBlockquote()
      .run()
    return
  }

  // Inline `**bold**` or `**bold** ` committed via IME
  const boldMatch = /\*\*(?!\s)([^*\n]+?)(?<!\s)\*\*(\s?)$/.exec(textBefore)
  if (boldMatch) {
    const full = boldMatch[0]
    const inner = boldMatch[1]!
    const trailing = boldMatch[2] ?? ''
    const from = blockStart + textBefore.length - full.length
    const to = blockStart + textBefore.length
    editor
      .chain()
      .deleteRange({ from, to })
      .insertContentAt(from, [
        { type: 'text', text: inner, marks: [{ type: 'bold' }] },
        ...(trailing ? [{ type: 'text', text: trailing }] : []),
      ])
      .run()
  }
}
