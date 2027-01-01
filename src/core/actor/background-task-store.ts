import { AssistantEntry, defineEntry } from '@earendil-works/pi-durable'
import type { BackgroundTaskDTO, BackgroundTaskPostRef, BackgroundTaskStatus } from './protocol'

export const BACKGROUND_TASK_EXTENSION_NAME = 'agora-background-tasks'
export const BACKGROUND_TASK_KIND = 'agora.background_task'
export const MAX_ACTIVE_BACKGROUND_TASKS = 3
export const MAX_PROGRESS_ITEMS = 20

export interface BackgroundTaskAnchorData {
  [key: string]: string | number
  taskId: string
  title: string
  createdAt: number
}

export const BackgroundTaskAnchorEntry = defineEntry<BackgroundTaskAnchorData>(
  'agora.background_task_anchor',
)

export interface BackgroundTaskReportData {
  [key: string]: string | number
  taskId: string
  title: string
  status: 'completed' | 'failed'
  text: string
  createdAt: number
}

export const BackgroundTaskReportEntry = defineEntry<BackgroundTaskReportData>(
  'agora.background_task_report',
)

export function isBackgroundTaskActive(status: BackgroundTaskStatus): boolean {
  return status === 'queued' || status === 'running' || status === 'sleeping'
}

export interface BackgroundTaskStore {
  upsert(task: BackgroundTaskDTO): void
  get(taskId: string): BackgroundTaskDTO | undefined
  list(limit?: number): BackgroundTaskDTO[]
  listActive(): BackgroundTaskDTO[]
  appendProgress(taskId: string, text: string, at: number): BackgroundTaskDTO | undefined
  addPublishedPost(taskId: string, post: BackgroundTaskPostRef): BackgroundTaskDTO | undefined
  bindSubConversation(subConversationId: string, taskId: string): void
  resolveTaskBySubConversation(subConversationId: string): string | undefined
}

export class InMemoryBackgroundTaskStore implements BackgroundTaskStore {
  #tasks = new Map<string, BackgroundTaskDTO>()
  #subConvToTask = new Map<string, string>()

  upsert(task: BackgroundTaskDTO): void {
    this.#tasks.set(task.id, {
      ...task,
      progress: [...task.progress],
      publishedPosts: [...task.publishedPosts],
    })
  }

  get(taskId: string): BackgroundTaskDTO | undefined {
    const t = this.#tasks.get(taskId)
    return t
      ? { ...t, progress: [...t.progress], publishedPosts: [...t.publishedPosts] }
      : undefined
  }

  list(limit = 50): BackgroundTaskDTO[] {
    return [...this.#tasks.values()]
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, limit)
      .map((t) => ({ ...t, progress: [...t.progress], publishedPosts: [...t.publishedPosts] }))
  }

  listActive(): BackgroundTaskDTO[] {
    return [...this.#tasks.values()]
      .filter((t) => isBackgroundTaskActive(t.status))
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((t) => ({ ...t, progress: [...t.progress], publishedPosts: [...t.publishedPosts] }))
  }

  appendProgress(taskId: string, text: string, at: number): BackgroundTaskDTO | undefined {
    const existing = this.#tasks.get(taskId)
    const trimmed = text.trim()
    if (!existing || !trimmed) return undefined
    const nextProgress = [...existing.progress, { text: trimmed, at }].slice(-MAX_PROGRESS_ITEMS)
    const updated: BackgroundTaskDTO = {
      ...existing,
      progress: nextProgress,
      updatedAt: at,
    }
    this.#tasks.set(taskId, updated)
    return this.get(taskId)
  }

  addPublishedPost(taskId: string, post: BackgroundTaskPostRef): BackgroundTaskDTO | undefined {
    const existing = this.#tasks.get(taskId)
    if (!existing) return undefined
    if (existing.publishedPosts.some((p) => p.postId === post.postId)) {
      return this.get(taskId)
    }
    const updated: BackgroundTaskDTO = {
      ...existing,
      publishedPosts: [...existing.publishedPosts, post],
      updatedAt: Date.now(),
    }
    this.#tasks.set(taskId, updated)
    return this.get(taskId)
  }

  bindSubConversation(subConversationId: string, taskId: string): void {
    this.#subConvToTask.set(subConversationId, taskId)
  }

  resolveTaskBySubConversation(subConversationId: string): string | undefined {
    return this.#subConvToTask.get(subConversationId)
  }
}

function extractTextFromModelContent(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .filter(
      (b): b is { type: 'text'; text: string } =>
        Boolean(b) &&
        typeof b === 'object' &&
        (b as { type?: unknown }).type === 'text' &&
        typeof (b as { text?: unknown }).text === 'string',
    )
    .map((b) => b.text)
    .join('')
}

export function extractLastAssistantOutput(
  entries: readonly { kind?: string; model?: unknown }[],
): { text: string; errorMessage: string } {
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    const entry = entries[i]
    if (!entry || entry.kind !== AssistantEntry.kind) continue
    const modelMsgs = (entry as { model?: Array<{ content?: unknown; errorMessage?: string }> })
      .model
    const text = (modelMsgs ?? [])
      .map((m) => extractTextFromModelContent(m?.content))
      .join('')
      .trim()
    const errorMessage = (modelMsgs ?? []).find((m) => m?.errorMessage)?.errorMessage ?? ''
    if (text || errorMessage) {
      return { text, errorMessage }
    }
  }
  return { text: '', errorMessage: '' }
}

export function buildCompactCompletionSummary(task: BackgroundTaskDTO): string {
  if (task.status === 'failed') {
    const reason = task.errorMessage?.trim() || '执行未完成'
    return `后台任务「${task.title}」执行失败：${reason}`
  }

  const raw = (task.resultText ?? '').trim()
  const firstParagraph = raw
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .find(Boolean)
  const concise = firstParagraph
    ? firstParagraph.length > 220
      ? `${firstParagraph.slice(0, 220)}…`
      : firstParagraph
    : `后台任务「${task.title}」已完成。`

  if (task.publishedPosts.length > 0) {
    const links = task.publishedPosts.map((p) => `[${p.title}](/posts/${p.postId})`).join('、')
    if (!concise.includes('/posts/')) {
      return `${concise}\n\n已发布帖子：${links}`
    }
  }

  return concise
}
