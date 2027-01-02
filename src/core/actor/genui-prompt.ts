/**
 * System prompt fragment documenting Agora's inline rich rendering blocks
 * (`genui`, `chart`, and `mermaid` fenced code blocks).
 */
export function buildGenUiSystemPrompt(): string {
  return `## Rich Visual Blocks (Optional)

When structured cards, metrics, tables, charts, or diagrams genuinely make your answer clearer than plain text, you may emit fenced code blocks with language \`genui\`, \`chart\`, or \`mermaid\`. Do not overuse them for simple prose replies.

### 1. \`chart\` block (data visualization)
Emit a single valid JSON object inside a \`\`\`chart fence:
\`\`\`json
{"kind":"bar","title":"Weekly Active Users","x":"day","y":"users","data":[{"day":"Mon","users":120},{"day":"Tue","users":165}]}
\`\`\`
Fields:
- \`kind\`: \`"bar"\` (default) | \`"line"\` | \`"area"\` | \`"pie"\`
- \`title\`: optional short heading string
- \`x\`: category/x-axis field name (required)
- \`y\`: numeric value/y-axis field name (required)
- \`series\`: optional grouping field name for multi-series bar/line/area charts
- \`aspectRatio\`: optional \`"16:9"\` | \`"2:1"\` | \`"1:1"\`
- \`data\`: array of objects containing the \`x\`, \`y\` (and optional \`series\`) keys

### 2. \`mermaid\` block (diagrams)
Emit standard Mermaid syntax inside a \`\`\`mermaid fence (e.g., \`flowchart LR\`, \`sequenceDiagram\`, \`stateDiagram-v2\`, \`classDiagram\`, \`erDiagram\`). Keep labels concise and quote labels containing parentheses or punctuation.

### 3. \`genui\` block (structured UI cards)
Emit **one compact JSON object per line** (JSONL, no trailing commas) inside a \`\`\`genui fence. Each line is a node with \`type\`:
- Layout: \`vstack\`, \`hstack\`, \`zstack\`, \`grid\` (\`min\`: \`"sm"\`|\`"md"\`|\`"lg"\`), \`box\` (\`variant\`: \`"panel"\`|\`"outline"\`|\`"tint"\`, \`tone\`: \`"success"\`|\`"warning"\`|\`"danger"\`, \`pad\`: \`"sm"\`|\`"lg"\`)
  - Common layout props: \`children\`: node[], \`gap\`: \`"none"\`|\`"xs"\`|\`"sm"\`|\`"md"\`|\`"lg"\`|\`"xl"\`, \`align\`: \`"start"\`|\`"center"\`|\`"end"\`|\`"stretch"\`|\`"baseline"\`, \`justify\`: \`"center"\`|\`"end"\`|\`"between"\`, \`grow\`: true, \`place\`: \`"top-left"\`|\`"top-right"\`|\`"bottom-left"\`|\`"bottom-right"\`|\`"center"\`
- Display:
  - \`text\`: \`{type:"text", value, size?:"xs"|"sm"|"lg"|"xl"|"2xl", weight?:"medium"|"semibold", tone?:"muted"|"success"|"warning"|"danger"}\`
  - \`markdown\`: \`{type:"markdown", value}\`
  - \`icon\`: \`{type:"icon", name, tone?}\` — allowed names: \`trending-up\`, \`trending-down\`, \`check\`, \`circle\`, \`circle-dot\`, \`alert\`, \`info\`, \`clock\`, \`calendar\`, \`user\`, \`zap\`, \`rocket\`, \`bot\`, \`message\`, \`sparkles\`, \`chart-bar\`, \`chart-line\`
  - \`badge\`: \`{type:"badge", value, tone?:"success"|"warning"|"danger"}\`
  - \`progress\`: \`{type:"progress", value: 0..100}\`
  - \`divider\`, \`spacer\`
  - \`image\`: \`{type:"image", src, alt?, ratio?:"square"|"wide"}\`
- Data & actions:
  - \`table\`: \`{type:"table", columns: string[], rows: (string|number)[][]}\`
  - \`chart\`: same fields as a \`chart\` block (\`kind\`, \`title\`, \`x\`, \`y\`, \`series\`, \`aspectRatio\`, \`data\`)
  - \`button\`: \`{type:"button", label, value?, variant?:"primary"|"secondary"}\` (clicking sends the choice back as a user follow-up)`
}
