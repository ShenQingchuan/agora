import { Button, useToast as useAstryxToast } from '@astryx-vue/core'
import { type Component, defineComponent, h } from 'vue'

export interface ToastAction {
  label: string
  onClick: () => void
}

export type ToastTone = 'info' | 'warning' | 'error' | 'success'

const astryxToast = useAstryxToast()
const dismissers = new Map<string, () => void>()

export function dismissToast(id: string) {
  const close = dismissers.get(id)
  if (close) {
    dismissers.delete(id)
    close()
    return
  }
  astryxToast.dismiss(id)
}

export function pushToast(options: {
  message: string
  tone?: ToastTone
  action?: ToastAction
  durationMs?: number
}): string {
  const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  const duration = options.durationMs ?? 5200
  let closeToast: () => void = () => {}

  const endContent: Component | undefined = options.action
    ? defineComponent({
        name: 'AgoraToastAction',
        setup() {
          const action = options.action!
          return () =>
            h(
              Button as Component,
              {
                size: 'sm',
                variant: 'secondary',
                onClick: () => {
                  closeToast()
                  action.onClick()
                },
              },
              { default: () => action.label },
            )
        },
      })
    : undefined

  closeToast = astryxToast({
    type: options.tone ?? 'info',
    body: options.message,
    isAutoHide: duration > 0,
    autoHideDuration: duration > 0 ? duration : 5200,
    endContent,
    onHide: () => {
      dismissers.delete(id)
    },
  })

  dismissers.set(id, closeToast)
  return id
}

export function useToast() {
  return {
    pushToast,
    dismissToast,
  }
}
