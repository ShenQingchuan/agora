import type { InjectionKey, Ref } from 'vue'

export interface GenUiAction {
  label: string
  value: string
}

/** Provided by the chat page so clicking a GenUI action button feeds back into conversation. */
export const GENUI_ACTION: InjectionKey<(action: GenUiAction) => void> = Symbol('genui-action')

/** Provided by the message bubble: only the latest bot reply allows clicking action buttons. */
export const GENUI_INTERACTIVE: InjectionKey<Ref<boolean>> = Symbol('genui-interactive')

/** Provided per GenUI block and per horizontal button group to track the chosen action. */
export const GENUI_CHOSEN: InjectionKey<Ref<string | undefined>> = Symbol('genui-chosen')
