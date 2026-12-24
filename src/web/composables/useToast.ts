import { ref } from 'vue'

export interface ToastAction {
  label: string
  onClick: () => void
}

export interface ToastItem {
  id: string
  message: string
  tone: 'info' | 'warning' | 'error' | 'success'
  action?: ToastAction
}

const toasts = ref<ToastItem[]>([])
const timers = new Map<string, ReturnType<typeof setTimeout>>()

export function dismissToast(id: string) {
  const timer = timers.get(id)
  if (timer) {
    clearTimeout(timer)
    timers.delete(id)
  }
  toasts.value = toasts.value.filter((t) => t.id !== id)
}

export function pushToast(options: {
  message: string
  tone?: ToastItem['tone']
  action?: ToastAction
  durationMs?: number
}): string {
  const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  const item: ToastItem = {
    id,
    message: options.message,
    tone: options.tone ?? 'info',
    action: options.action,
  }
  toasts.value = [...toasts.value.slice(-3), item]

  const duration = options.durationMs ?? 5200
  if (duration > 0) {
    timers.set(
      id,
      setTimeout(() => dismissToast(id), duration),
    )
  }
  return id
}

export function useToast() {
  return {
    toasts,
    pushToast,
    dismissToast,
  }
}
