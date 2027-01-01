import type { ConversationId, Extension } from '@earendil-works/pi-durable'
import {
  configure,
  defineExtension,
  defineTask,
  defineTool,
  section,
  SubmissionSettled,
} from '@earendil-works/pi-durable'
import {
  BACKGROUND_TASK_EXTENSION_NAME,
  BACKGROUND_TASK_KIND,
  BackgroundTaskAnchorEntry,
  BackgroundTaskReportEntry,
  buildCompactCompletionSummary,
  extractLastAssistantOutput,
  MAX_ACTIVE_BACKGROUND_TASKS,
  MAX_PROGRESS_ITEMS,
  type BackgroundTaskStore,
} from './background-task-store'
import type { BackgroundTaskDTO, SimpleChatMessage } from './protocol'

export * from './background-task-store'

const TRANSIENT_MODEL_ERROR_RE = /tls|handshake|eof|connection|timeout|network|reset|502|503|429/i

export interface BackgroundTaskInput {
  title: string
  prompt: string
  createdAt: number
}

export type BackgroundTaskCheckpoint =
  | { phase: 'init' }
  | { phase: 'await_result'; subConversationId: number; attempt: number }
  | { phase: 'retry_backoff'; subConversationId: number; attempt: number; until: number }

export interface BackgroundTaskOutcome {
  status: 'completed' | 'failed' | 'cancelled'
}

export interface BackgroundTaskExtensionDeps {
  store: BackgroundTaskStore
  requestCancelTask?: (taskId: string) => Promise<'marked' | 'terminal' | 'not_found'>
  onTaskUpdated?: (task: BackgroundTaskDTO, anchorMessage?: SimpleChatMessage) => void
  onCompletedReport?: (params: {
    task: BackgroundTaskDTO
    reportEntryId: string
    reportText: string
    createdAt: number
  }) => Promise<void> | void
  onTaskScheduled?: () => Promise<void> | void
}

export const BACKGROUND_TASKS_HABIT_SECTION = [
  '【后台任务能力】',
  '你拥有持久后台任务能力（`background_task_start` / `background_task_status` / `background_task_cancel`）。',
  '1. 当用户明确要求「在后台做」「后台调研/整理/蹲守」，或某件事需要多轮检索、批量处理、较长等待时，可调用 `background_task_start` 派发后台任务，然后用 1–2 句简短的话告知用户已开始，不阻塞主私聊继续对话。',
  '2. 简单问答、改人设、单次快速查资料或短回复时，不要启动后台任务，直接当场完成即可。',
  '3. 同时最多运行 3 个后台任务；用户询问进度或要求取消时，分别用 `background_task_status` 和 `background_task_cancel`。',
].join('\n')

function asToolText(data: unknown, isError = false) {
  return {
    output: [{ type: 'text' as const, text: JSON.stringify(data) }],
    isError,
  }
}

export function createAgoraBackgroundTaskExtension(deps: BackgroundTaskExtensionDeps): Extension {
  const { store } = deps

  const backgroundTaskStartTool = defineTool({
    name: 'background_task_start',
    description:
      'Start a durable non-blocking background task in an isolated sub-conversation (survives page refresh and does not block the primary 1v1 chat). Use for multi-step research, batch curation, or waiting/monitoring tasks.',
    parameters: {
      type: 'object',
      required: ['title', 'prompt'],
      properties: {
        title: {
          type: 'string',
          description: 'Concise Chinese/English task title shown in the chat stream (2-60 chars)',
        },
        prompt: {
          type: 'string',
          description:
            'Clear instructions and deliverables for the background worker (10-3000 chars)',
        },
      },
    } as const,
    execute: async (args, api, context) => {
      if (store.resolveTaskBySubConversation(String(api.conversationId))) {
        return asToolText({ ok: false, error: '后台任务内部不能再嵌套启动新的后台任务。' }, true)
      }

      const active = store.listActive()
      if (active.length >= MAX_ACTIVE_BACKGROUND_TASKS) {
        return asToolText(
          {
            ok: false,
            error: `当前已有 ${active.length} 个后台任务正在运行（上限 ${MAX_ACTIVE_BACKGROUND_TASKS} 个），请等现有任务完成或先停止其中一个。`,
          },
          true,
        )
      }

      const raw = args as { title?: unknown; prompt?: unknown }
      const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 80) : ''
      const prompt = typeof raw.prompt === 'string' ? raw.prompt.trim().slice(0, 3000) : ''
      if (!title || !prompt) {
        return asToolText({ ok: false, error: 'title 和 prompt 不能为空。' }, true)
      }

      const now = api.now()
      const taskId = await api.createTask(
        agoraBackgroundTask,
        { title, prompt, createdAt: now },
        { ownership: { kind: 'conversation' }, background: true },
        context,
      )
      const taskIdStr = String(taskId)
      const initialDto: BackgroundTaskDTO = {
        id: taskIdStr,
        title,
        prompt,
        status: 'queued',
        progress: [{ text: '任务已创建，等待启动', at: now }],
        publishedPosts: [],
        createdAt: now,
        updatedAt: now,
      }
      store.upsert(initialDto)
      deps.onTaskUpdated?.(initialDto)
      await deps.onTaskScheduled?.()

      return asToolText({ ok: true, taskId: taskIdStr, title, status: 'queued' })
    },
  })

  const backgroundTaskStatusTool = defineTool({
    name: 'background_task_status',
    description:
      'Inspect the status and recent progress of a background task or list recent background tasks.',
    parameters: {
      type: 'object',
      properties: {
        taskId: {
          type: 'string',
          description: 'Optional taskId to inspect; omit to list recent background tasks',
        },
      },
    } as const,
    replay: 'safe',
    execute: async (args) => {
      const raw = args as { taskId?: unknown }
      const taskId = typeof raw.taskId === 'string' ? raw.taskId.trim() : ''
      if (taskId) {
        const task = store.get(taskId)
        if (!task) return asToolText({ ok: false, error: `未找到后台任务 ${taskId}` }, true)
        return asToolText({ ok: true, task })
      }
      return asToolText({ ok: true, tasks: store.list(10) })
    },
  })

  const backgroundTaskCancelTool = defineTool({
    name: 'background_task_cancel',
    description: 'Cancel a currently running or queued background task by taskId.',
    parameters: {
      type: 'object',
      required: ['taskId'],
      properties: {
        taskId: {
          type: 'string',
          description: 'ID of the background task to stop',
        },
      },
    } as const,
    execute: async (args) => {
      const raw = args as { taskId?: unknown }
      const taskId = typeof raw.taskId === 'string' ? raw.taskId.trim() : ''
      if (!taskId) return asToolText({ ok: false, error: 'taskId 不能为空。' }, true)
      if (!deps.requestCancelTask) {
        return asToolText({ ok: false, error: '当前运行环境不支持取消后台任务。' }, true)
      }
      const result = await deps.requestCancelTask(taskId)
      return asToolText({ ok: result !== 'not_found', taskId, result })
    },
  })

  const agoraBackgroundTask = defineTask<
    BackgroundTaskInput,
    BackgroundTaskCheckpoint,
    BackgroundTaskOutcome
  >({
    name: BACKGROUND_TASK_KIND,
    version: 1,
    initial: () => ({ phase: 'init' }),
    phases: {
      init: async (task, runtime, context) => {
        const taskIdStr = String(runtime.taskId)
        const now = runtime.now()
        const parentAgent = await runtime.agent(context)

        let subConversationId!: ConversationId
        let anchorEntryId!: string

        await runtime.commit(async (tx) => {
          const subConv = await tx.createConversation({
            ownership: { kind: 'task', taskId: runtime.taskId },
          })
          subConversationId = subConv.id
          await configure(tx, subConv.id, {
            ...(parentAgent.model ? { model: parentAgent.model } : {}),
            tools: { remove: [backgroundTaskStartTool] },
          })
          const anchor = await tx.appendEntry(BackgroundTaskAnchorEntry, runtime.conversationId, {
            data: {
              taskId: taskIdStr,
              title: task.input.title,
              createdAt: task.input.createdAt,
            },
          })
          anchorEntryId = String(anchor.id)
          return undefined
        }, context)

        store.bindSubConversation(String(subConversationId), taskIdStr)

        const existing = store.get(taskIdStr)
        const runningDto: BackgroundTaskDTO = {
          id: taskIdStr,
          title: task.input.title,
          prompt: task.input.prompt,
          status: 'running',
          progress: [
            ...(existing?.progress.filter((p) => p.text !== '任务已创建，等待启动') ?? []),
            { text: '已启动后台执行', at: now },
          ].slice(-MAX_PROGRESS_ITEMS),
          publishedPosts: existing?.publishedPosts ?? [],
          createdAt: task.input.createdAt,
          startedAt: existing?.startedAt ?? now,
          updatedAt: now,
        }
        store.upsert(runningDto)

        const anchorMessage: SimpleChatMessage = {
          id: anchorEntryId,
          role: 'bot',
          kind: 'task',
          taskId: taskIdStr,
          content: task.input.title,
          createdAt: task.input.createdAt,
        }
        deps.onTaskUpdated?.(runningDto, anchorMessage)

        const subConvHandle = await runtime.conversation(subConversationId, context)
        if (!subConvHandle) {
          throw new Error('Failed to open background task sub-conversation.')
        }

        const workerPrompt = [
          `[后台任务：${task.input.title}]`,
          '你正在独立后台子会话中执行用户交办的异步任务。请直接执行所需检索、整理或发帖动作：',
          '- 每完成一个阶段性步骤，可顺手用 `murmur` 记录一句简短纯文本进展（10-25 字），它会自动实时展示在该后台任务的执行动态中；',
          '- 完成后请输出清晰、简洁的 Markdown 最终结果摘要（供用户在任务详情弹窗中阅读）。',
          '',
          task.input.prompt,
        ].join('\n')

        await subConvHandle.submit(
          {
            type: 'input',
            content: workerPrompt,
            requestId: `bg:${taskIdStr}:1`,
            notify: { taskId: runtime.taskId, key: 'attempt:1' },
          },
          context,
        )

        await runtime.commit(
          () => ({
            status: 'sleeping',
            checkpoint: {
              phase: 'await_result',
              subConversationId: Number(subConversationId),
              attempt: 1,
            },
            signals: [SubmissionSettled.key('attempt:1')],
          }),
          context,
        )
      },

      await_result: async (task, runtime, context) => {
        const taskIdStr = String(runtime.taskId)
        const { subConversationId, attempt } = task.state.checkpoint
        const signalKey = `attempt:${attempt}`
        const sig = await runtime.readSignal(SubmissionSettled, signalKey, context)
        if (!sig || sig.kind !== 'value') {
          await runtime.commit(
            () => ({
              status: 'sleeping',
              checkpoint: task.state.checkpoint,
              signals: [SubmissionSettled.key(signalKey)],
            }),
            context,
          )
          return
        }

        const settled = sig.value
        const now = runtime.now()

        if (
          settled.status === 'unanswered' &&
          settled.reason === 'model_error' &&
          attempt < 3 &&
          TRANSIENT_MODEL_ERROR_RE.test(String(settled.detail ?? ''))
        ) {
          const until = now + 1500 * attempt
          const prev = store.get(taskIdStr)
          if (prev) {
            const sleepingDto: BackgroundTaskDTO = {
              ...prev,
              status: 'sleeping',
              progress: [
                ...prev.progress,
                { text: '上游请求短暂波动，稍后自动重试', at: now },
              ].slice(-MAX_PROGRESS_ITEMS),
              updatedAt: now,
            }
            store.upsert(sleepingDto)
            deps.onTaskUpdated?.(sleepingDto)
          }
          await runtime.commit(
            () => ({
              status: 'sleeping',
              checkpoint: { phase: 'retry_backoff', subConversationId, attempt, until },
              until,
            }),
            context,
          )
          return
        }

        let resultText = ''
        let errorMessage = ''

        if (settled.status === 'done') {
          const view = await runtime.context(subConversationId as ConversationId, context)
          const extracted = extractLastAssistantOutput(view.entries)
          resultText = extracted.text
          errorMessage = extracted.errorMessage
        } else {
          const reason = settled.reason ? String(settled.reason) : settled.status
          const detail = settled.detail ? `：${String(settled.detail)}` : ''
          errorMessage = `执行未完成（${reason}${detail}）`
        }

        const succeeded = settled.status === 'done' && (Boolean(resultText) || !errorMessage)
        const finalStatus: 'completed' | 'failed' = succeeded ? 'completed' : 'failed'
        const finalText = resultText || (succeeded ? `后台任务「${task.input.title}」已完成。` : '')

        const prev = store.get(taskIdStr)
        const finalDto: BackgroundTaskDTO = {
          id: taskIdStr,
          title: prev?.title ?? task.input.title,
          prompt: prev?.prompt ?? task.input.prompt,
          status: finalStatus,
          progress: [
            ...(prev?.progress ?? []),
            { text: succeeded ? '任务执行完成' : '任务执行失败', at: now },
          ].slice(-MAX_PROGRESS_ITEMS),
          resultText: succeeded ? finalText : prev?.resultText,
          errorMessage: succeeded ? undefined : errorMessage || '后台任务执行失败',
          publishedPosts: prev?.publishedPosts ?? [],
          createdAt: prev?.createdAt ?? task.input.createdAt,
          startedAt: prev?.startedAt ?? task.input.createdAt,
          endedAt: now,
          updatedAt: now,
        }
        store.upsert(finalDto)
        deps.onTaskUpdated?.(finalDto)

        const reportText = buildCompactCompletionSummary(finalDto)
        let reportEntryId = `bg-report:${taskIdStr}`

        await runtime.commit(async (tx) => {
          const entry = await tx.appendEntry(BackgroundTaskReportEntry, runtime.conversationId, {
            data: {
              taskId: taskIdStr,
              title: finalDto.title,
              status: finalStatus,
              text: reportText,
              createdAt: now,
            },
          })
          reportEntryId = `bg-report:${String(entry.id)}`
          return undefined
        }, context)

        await deps.onCompletedReport?.({
          task: finalDto,
          reportEntryId,
          reportText,
          createdAt: now,
        })

        await runtime.commit(
          () => ({
            status: 'terminal' as const,
            outcome: succeeded
              ? ({ status: 'completed', result: { status: 'completed' } } as const)
              : ({
                  status: 'failed',
                  error: { message: finalDto.errorMessage ?? '后台任务执行失败' },
                } as const),
          }),
          context,
        )
      },

      retry_backoff: async (task, runtime, context) => {
        const taskIdStr = String(runtime.taskId)
        const { subConversationId, attempt, until } = task.state.checkpoint
        if (until > runtime.now()) {
          await runtime.sleepUntil(until, task.state.checkpoint, context)
          return
        }

        const nextAttempt = attempt + 1
        const now = runtime.now()
        const prev = store.get(taskIdStr)
        if (prev) {
          const resumedDto: BackgroundTaskDTO = {
            ...prev,
            status: 'running',
            progress: [
              ...prev.progress,
              { text: `正在进行第 ${nextAttempt} 次重试`, at: now },
            ].slice(-MAX_PROGRESS_ITEMS),
            updatedAt: now,
          }
          store.upsert(resumedDto)
          deps.onTaskUpdated?.(resumedDto)
        }

        const subConvHandle = await runtime.conversation(
          subConversationId as ConversationId,
          context,
        )
        if (!subConvHandle) {
          throw new Error('Background task sub-conversation missing during retry.')
        }

        const signalKey = `attempt:${nextAttempt}`
        await subConvHandle.submit(
          {
            type: 'continue',
            requestId: `bg:${taskIdStr}:${nextAttempt}`,
            notify: { taskId: runtime.taskId, key: signalKey },
          },
          context,
        )

        await runtime.commit(
          () => ({
            status: 'sleeping',
            checkpoint: { phase: 'await_result', subConversationId, attempt: nextAttempt },
            signals: [SubmissionSettled.key(signalKey)],
          }),
          context,
        )
      },
    },

    abort: async (task, runtime, context) => {
      const taskIdStr = String(runtime.taskId)
      const now = runtime.now()
      const prev = store.get(taskIdStr)
      const cancelledDto: BackgroundTaskDTO = {
        id: taskIdStr,
        title: prev?.title ?? task.input.title,
        prompt: prev?.prompt ?? task.input.prompt,
        status: 'cancelled',
        progress: [...(prev?.progress ?? []), { text: '已停止后台任务', at: now }].slice(
          -MAX_PROGRESS_ITEMS,
        ),
        resultText: prev?.resultText,
        errorMessage: undefined,
        publishedPosts: prev?.publishedPosts ?? [],
        createdAt: prev?.createdAt ?? task.input.createdAt,
        startedAt: prev?.startedAt ?? task.input.createdAt,
        endedAt: now,
        updatedAt: now,
      }
      store.upsert(cancelledDto)
      deps.onTaskUpdated?.(cancelledDto)

      await runtime.commit(() => ({ status: 'terminal', outcome: { status: 'aborted' } }), context)
    },
  })

  return defineExtension({
    name: BACKGROUND_TASK_EXTENSION_NAME,
    tasks: [agoraBackgroundTask],
    sections: [
      section('agora_background_tasks', (input) => {
        if (store.resolveTaskBySubConversation(String(input.conversationId))) {
          return undefined
        }
        return BACKGROUND_TASKS_HABIT_SECTION
      }),
    ],
    tools: [backgroundTaskStartTool, backgroundTaskStatusTool, backgroundTaskCancelTool],
  })
}
