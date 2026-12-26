import {
  dreamAddItemSchema,
  dreamConfirmSchema,
  type DreamDraftOpName,
  DreamError,
  dreamMoveItemToNoteSchema,
  type DreamOperation,
  dreamPromoteNoteSchema,
  dreamRemoveItemSchema,
  dreamRemoveNoteSchema,
  dreamReplaceItemSchema,
  type DreamSnapshot,
  dreamWriteNoteSchema,
  parseDreamInput,
  type ProjectedItem,
  type ProjectedNote,
} from './dream-schema'
import { isBlacklistedContent, parseAlias } from './memory-format'
import type { MemoryForgottenRecord } from './memory-schema'

export interface DreamProjection {
  items: ProjectedItem[]
  notes: ProjectedNote[]
  addedContents: string[]
}

export function validateDreamDraftOp(
  opName: DreamDraftOpName,
  rawInput: unknown,
  forgotten: readonly MemoryForgottenRecord[],
): DreamOperation {
  switch (opName) {
    case 'dream_add_item': {
      const data = parseDreamInput(dreamAddItemSchema, rawInput)
      if (isBlacklistedContent(data.content, forgotten)) {
        throw new DreamError('BLACKLISTED', '内容命中遗忘黑名单')
      }
      return { op: 'dream_add_item', ...data }
    }
    case 'dream_replace_item': {
      const data = parseDreamInput(dreamReplaceItemSchema, rawInput)
      if (parseAlias(data.alias) === null) {
        throw new DreamError('INVALID_INPUT', `无效的编号：${String(data.alias)}`)
      }
      if (isBlacklistedContent(data.content, forgotten)) {
        throw new DreamError('BLACKLISTED', '内容命中遗忘黑名单')
      }
      return { op: 'dream_replace_item', ...data }
    }
    case 'dream_remove_item': {
      const data = parseDreamInput(dreamRemoveItemSchema, rawInput)
      if (parseAlias(data.alias) === null) {
        throw new DreamError('INVALID_INPUT', `无效的编号：${String(data.alias)}`)
      }
      return { op: 'dream_remove_item', ...data }
    }
    case 'dream_move_item_to_note': {
      const data = parseDreamInput(dreamMoveItemToNoteSchema, rawInput)
      if (parseAlias(data.alias) === null) {
        throw new DreamError('INVALID_INPUT', `无效的编号：${String(data.alias)}`)
      }
      if (
        isBlacklistedContent(data.summary, forgotten) ||
        (data.body && isBlacklistedContent(data.body, forgotten))
      ) {
        throw new DreamError('BLACKLISTED', '内容命中遗忘黑名单')
      }
      return { op: 'dream_move_item_to_note', ...data }
    }
    case 'dream_promote_note': {
      const data = parseDreamInput(dreamPromoteNoteSchema, rawInput)
      if (isBlacklistedContent(data.content, forgotten)) {
        throw new DreamError('BLACKLISTED', '内容命中遗忘黑名单')
      }
      return { op: 'dream_promote_note', ...data }
    }
    case 'dream_write_note': {
      const data = parseDreamInput(dreamWriteNoteSchema, rawInput)
      if (
        isBlacklistedContent(data.summary, forgotten) ||
        isBlacklistedContent(data.body, forgotten)
      ) {
        throw new DreamError('BLACKLISTED', '内容命中遗忘黑名单')
      }
      return { op: 'dream_write_note', ...data }
    }
    case 'dream_remove_note': {
      const data = parseDreamInput(dreamRemoveNoteSchema, rawInput)
      return { op: 'dream_remove_note', ...data }
    }
    case 'dream_confirm': {
      const data = parseDreamInput(dreamConfirmSchema, rawInput)
      if (data.targetType === 'item' && parseAlias(data.target) === null) {
        throw new DreamError('INVALID_INPUT', `无效的编号：${String(data.target)}`)
      }
      return { op: 'dream_confirm', ...data }
    }
  }
}

export function projectDreamDraft(
  snapshot: DreamSnapshot,
  draft: readonly DreamOperation[],
  confirmDate: string,
): DreamProjection {
  const items: ProjectedItem[] = snapshot.items.map((item) => ({
    aliasNo: item.aliasNo,
    section: item.section,
    content: item.content,
    noteName: item.noteName,
    confirmations: item.confirmations,
    lastConfirmed: item.lastConfirmed,
  }))
  const notes: ProjectedNote[] = snapshot.notes.map((note) => ({
    name: note.name,
    type: note.type,
    summary: note.summary,
    validFrom: note.validFrom,
    validUntil: note.validUntil,
    body: note.body,
    confirmations: note.confirmations,
    lastConfirmed: note.lastConfirmed,
  }))

  let nextAlias = items.reduce((max, i) => Math.max(max, i.aliasNo), 0) + 1
  const addedContents: string[] = []

  for (const op of draft) {
    switch (op.op) {
      case 'dream_add_item': {
        addedContents.push(op.content)
        items.push({
          aliasNo: nextAlias++,
          section: op.section,
          content: op.content,
          noteName: op.noteName ?? null,
          confirmations: 0,
          lastConfirmed: null,
          isNew: true,
        })
        break
      }
      case 'dream_replace_item': {
        addedContents.push(op.content)
        const aliasNo = parseAlias(op.alias)
        const idx = items.findIndex((i) => i.aliasNo === aliasNo)
        if (idx !== -1 && items[idx]) {
          items[idx] = {
            ...items[idx],
            content: op.content,
            noteName:
              op.noteName === ''
                ? null
                : op.noteName !== undefined
                  ? op.noteName
                  : items[idx].noteName,
          }
        }
        break
      }
      case 'dream_remove_item': {
        const aliasNo = parseAlias(op.alias)
        const idx = items.findIndex((i) => i.aliasNo === aliasNo)
        if (idx !== -1) items.splice(idx, 1)
        break
      }
      case 'dream_move_item_to_note': {
        const aliasNo = parseAlias(op.alias)
        const idx = items.findIndex((i) => i.aliasNo === aliasNo)
        const existingItem = idx !== -1 ? items[idx] : undefined
        const noteBody = op.body ?? existingItem?.content ?? op.summary
        addedContents.push(op.summary, noteBody)
        const noteIdx = notes.findIndex((n) => n.name === op.noteName)
        if (noteIdx !== -1 && notes[noteIdx]) {
          notes[noteIdx] = {
            ...notes[noteIdx],
            summary: op.summary,
            body: noteBody,
          }
        } else {
          notes.push({
            name: op.noteName,
            type: op.type ?? 'general',
            summary: op.summary,
            validFrom: null,
            validUntil: null,
            body: noteBody,
            confirmations: 0,
            lastConfirmed: null,
            isNew: true,
          })
        }
        if (idx !== -1) items.splice(idx, 1)
        break
      }
      case 'dream_promote_note': {
        addedContents.push(op.content)
        items.push({
          aliasNo: nextAlias++,
          section: op.section,
          content: op.content,
          noteName: op.keepNote ? op.noteName : null,
          confirmations: 0,
          lastConfirmed: null,
          isNew: true,
        })
        if (!op.keepNote) {
          const noteIdx = notes.findIndex((n) => n.name === op.noteName)
          if (noteIdx !== -1) notes.splice(noteIdx, 1)
        }
        break
      }
      case 'dream_write_note': {
        addedContents.push(op.summary, op.body)
        const noteIdx = notes.findIndex((n) => n.name === op.name)
        if (noteIdx !== -1 && notes[noteIdx]) {
          notes[noteIdx] = {
            ...notes[noteIdx],
            type: op.type ?? notes[noteIdx].type,
            summary: op.summary,
            validFrom: op.validFrom !== undefined ? op.validFrom : notes[noteIdx].validFrom,
            validUntil: op.validUntil !== undefined ? op.validUntil : notes[noteIdx].validUntil,
            body: op.body,
          }
        } else {
          notes.push({
            name: op.name,
            type: op.type ?? 'general',
            summary: op.summary,
            validFrom: op.validFrom ?? null,
            validUntil: op.validUntil ?? null,
            body: op.body,
            confirmations: 0,
            lastConfirmed: null,
            isNew: true,
          })
        }
        break
      }
      case 'dream_remove_note': {
        const noteIdx = notes.findIndex((n) => n.name === op.name)
        if (noteIdx !== -1) notes.splice(noteIdx, 1)
        for (let i = 0; i < items.length; i++) {
          const item = items[i]
          if (item && item.noteName === op.name) {
            items[i] = { ...item, noteName: null }
          }
        }
        break
      }
      case 'dream_confirm': {
        if (op.targetType === 'item') {
          const aliasNo = parseAlias(op.target)
          const idx = items.findIndex((i) => i.aliasNo === aliasNo)
          if (idx !== -1 && items[idx]) {
            items[idx] = {
              ...items[idx],
              confirmations: items[idx].confirmations + 1,
              lastConfirmed: confirmDate,
            }
          }
        } else {
          const idx = notes.findIndex((n) => n.name === String(op.target))
          if (idx !== -1 && notes[idx]) {
            notes[idx] = {
              ...notes[idx],
              confirmations: notes[idx].confirmations + 1,
              lastConfirmed: confirmDate,
            }
          }
        }
        break
      }
    }
  }

  return { items, notes, addedContents }
}
