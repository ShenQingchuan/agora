import { setCustomComponents } from 'markstream-vue'
import GenUiCodeBlock from './GenUiCodeBlock.vue'
import MermaidBlock from './MermaidBlock.vue'

let installed = false

/**
 * Register Agora's rich fenced-block renderers (`genui`, `chart`, and `mermaid`)
 * globally for every `MarkdownRender` instance. Safe to call multiple times.
 */
export function installGenUi(): void {
  if (installed) return
  installed = true
  setCustomComponents({
    code_block: GenUiCodeBlock,
    mermaid: MermaidBlock,
  })
}
