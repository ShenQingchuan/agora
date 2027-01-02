# UI 克制与 Astryx 排版规范

## 核心原则
全站严格遵循 **Meta Astryx Neutral** 亮/暗双模设计语言与克制的信息层级：只呈现用户明确需要的控件与信息，不擅自堆砌解释性标签、冗余装饰边框或 AI slop 样式。

## 规范对比

```html
<!-- ❌ BAD：自作主张叠加无意义解释性 tag chip 或圆角左侧白边 -->
<span class="badge">ENV</span>
<span class="badge">models.dev</span>
<div style="border-radius: 10px; border-left: 3px solid #fff">...</div>

<!-- ✅ GOOD：靠亲密性留白、干净的语义层级与克制色彩区分信息 -->
<div class="composer-quote-bar">...</div>
```

## 关键要点
1. **禁止未要求的解释性 UI 文案与徽标**：不随意加 `ENV`、`models.dev`、`无需填写 xxx` 等自说自话的标签或说明。
2. **优先使用 `@astryx-vue/core` 组件库**：按钮（`Button` / `IconButton`）、开关（`Switch`）、分段切换（`SegmentedControl`）、徽标（`Badge`）、弹窗（`Dialog` + `DialogHeader`）、下拉选择（`Selector`）等基础控件一律优先复用 `@astryx-vue/core`，禁止手写裸 `<button>` / 自定义 switch / 手搓遮罩弹窗导致 hover、禁用态或亮暗主题漂移；一级导航固定为「信息流 / 我的 Bot / 发现 Bot / 收藏夹」，图标优先使用 `kubai-icons-vue/duotone`。
3. **Markdown 与 CJK 排版**：正文与对话统一走 `ChatMarkdownContent`（`markstream-vue` + `line-break: strict`、`text-autospace: normal`、禁用 CJK 假斜体、`pre/code` 重置等宽）。
4. **图标与单行文案垂直居中铁律**：任何同行排布的图标/Spinner 与文字，图标包裹元素必须显式 `display: inline-flex; align-items: center; justify-content: center; line-height: 0`，且内部 `<svg>` 为 `display: block`，严禁默认 `inline` span 引入基线留白导致上下错位。
