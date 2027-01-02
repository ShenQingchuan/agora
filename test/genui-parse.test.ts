import { describe, expect, it } from 'vite-plus/test'
import { buildGenUiSystemPrompt } from '../src/core/actor/genui-prompt'
import {
  GENUI_ICONS,
  isSupportedIconName,
  isSupportedNodeType,
  VALID_BOX_VARIANTS,
  VALID_GAPS,
  VALID_TONES,
} from '../src/web/components/genui/catalog'
import {
  asEnum,
  asFiniteNumber,
  asRecords,
  asText,
  closePartialJson,
  createGenUiParser,
  isSafeImageUrl,
  parseChartSpec,
  validateGenUiNode,
} from '../src/web/components/genui/parse'

describe('genui streaming parser', () => {
  it('closes partial JSON strings, objects, arrays, and trailing delimiters', () => {
    expect(closePartialJson('{"type":"text","val')).toBe('{"type":"text","val"}')
    expect(
      JSON.parse(closePartialJson('{"type":"vstack","children":[{"type":"text","value":"hi')),
    ).toEqual({
      type: 'vstack',
      children: [{ type: 'text', value: 'hi' }],
    })
    expect(JSON.parse(closePartialJson('{"type":"text","value":"ok",'))).toEqual({
      type: 'text',
      value: 'ok',
    })
    expect(JSON.parse(closePartialJson('{"type":"text","value":'))).toEqual({
      type: 'text',
      value: null,
    })
    expect(JSON.parse(closePartialJson('{"type":"text","value":"trail\\'))).toEqual({
      type: 'text',
      value: 'trail',
    })
  })

  it('parses JSONL nodes and preserves cached object identity across updates', () => {
    const parse = createGenUiParser()
    const line1 = '{"type":"text","value":"Summary","weight":"semibold"}'
    const line2 = '{"type":"badge","value":"OK","tone":"success"}'

    const first = parse(`${line1}\n{"type":"te`, false)
    expect(first.nodes).toHaveLength(1)
    expect(first.skipped).toBe(0)
    expect(first.nodes[0]).toEqual({ type: 'text', value: 'Summary', weight: 'semibold' })

    const second = parse(`${line1}\n${line2}`, true)
    expect(second.nodes).toHaveLength(2)
    expect(second.skipped).toBe(0)
    expect(second.nodes[0]).toBe(first.nodes[0])
  })

  it('reveals finished children of an open vstack/box while hiding incomplete tail child', () => {
    const parse = createGenUiParser()
    const open = parse(
      '{"type":"vstack","children":[{"type":"text","value":"Row 1"},{"type":"text","value":"Row 2',
      false,
    )
    expect(open.nodes).toHaveLength(1)
    expect(open.nodes[0]?.type).toBe('vstack')
    expect(open.nodes[0]?.children).toEqual([{ type: 'text', value: 'Row 1' }])

    // Non-vertical containers wait until closed before appearing.
    const openHstack = parse(
      '{"type":"hstack","children":[{"type":"text","value":"A"},{"type":"text","value":"B',
      false,
    )
    expect(openHstack.nodes).toEqual([])
  })

  it('skips malformed lines gracefully and falls back for pretty-printed JSON when closed', () => {
    const parse = createGenUiParser()
    const mixed = parse('not-json\n{"type":"text","value":"valid"}\n{}', true)
    expect(mixed.nodes).toEqual([{ type: 'text', value: 'valid' }])
    expect(mixed.skipped).toBe(2)

    const prettySingle = parse(
      '{\n  "type": "box",\n  "children": [\n    { "type": "text", "value": "Hello" }\n  ]\n}',
      true,
    )
    expect(prettySingle.skipped).toBe(0)
    expect(prettySingle.nodes).toEqual([
      { type: 'box', children: [{ type: 'text', value: 'Hello' }] },
    ])

    const prettyArray = parse(
      '[\n  { "type": "text", "value": "One" },\n  { "type": "text", "value": "Two" }\n]',
      true,
    )
    expect(prettyArray.skipped).toBe(0)
    expect(prettyArray.nodes).toHaveLength(2)

    const broken = parse('{{not valid json at all', true)
    expect(broken.nodes).toEqual([])
    expect(broken.skipped).toBeGreaterThan(0)

    expect(parse('   \n  ', true)).toEqual({ nodes: [], skipped: 0 })
  })
})

describe('genui catalog and value validation', () => {
  it('validates supported node types, icons, and enum constraints', () => {
    expect(isSupportedNodeType('vstack')).toBe(true)
    expect(isSupportedNodeType('chart')).toBe(true)
    expect(isSupportedNodeType('table')).toBe(true)
    expect(isSupportedNodeType('script')).toBe(false)

    expect(isSupportedIconName('trending-up')).toBe(true)
    expect(isSupportedIconName('sparkles')).toBe(true)
    expect(isSupportedIconName('nonexistent')).toBe(false)

    expect(asEnum('SM', VALID_GAPS)).toBe('sm')
    expect(asEnum('999px', VALID_GAPS)).toBeUndefined()
    expect(asEnum('tint', VALID_BOX_VARIANTS)).toBe('tint')
    expect(asEnum('danger', VALID_TONES)).toBe('danger')
    expect(asEnum('neon-purple', VALID_TONES)).toBeUndefined()

    expect(validateGenUiNode({ type: 'text', value: 'ok' })).toBe(true)
    expect(validateGenUiNode({ type: '  ' })).toBe(false)
    expect(validateGenUiNode(['text'])).toBe(false)
    expect(validateGenUiNode(null)).toBe(false)
  })

  it('validates safe image URLs and scalar helpers', () => {
    expect(isSafeImageUrl('https://example.com/a.png')).toBe(true)
    expect(isSafeImageUrl('http://localhost:8787/api/media/1')).toBe(true)
    expect(isSafeImageUrl('/api/media/123')).toBe(true)
    expect(isSafeImageUrl('//evil.example/a.png')).toBe(false)
    expect(isSafeImageUrl('javascript:alert(1)')).toBe(false)
    expect(isSafeImageUrl('data:image/svg+xml,<svg/>')).toBe(false)
    expect(isSafeImageUrl('')).toBe(false)

    expect(asText('hi')).toBe('hi')
    expect(asText(42)).toBe('42')
    expect(asText({})).toBe('')
    expect(asFiniteNumber('12.5')).toBe(12.5)
    expect(asFiniteNumber(Number.NaN)).toBeUndefined()
    expect(asRecords([null, [], { a: 1 }, 'x'])).toEqual([{ a: 1 }])
  })
})

describe('chart spec parsing', () => {
  it('parses bar, line, area, and pie specs with defaults and multi-series', () => {
    const bar = parseChartSpec(
      JSON.stringify({
        title: 'Weekly Users',
        x: 'day',
        y: 'users',
        data: [
          { day: 'Mon', users: 120 },
          { day: 'Tue', users: 165 },
        ],
      }),
    )
    expect(bar).toEqual({
      kind: 'bar',
      title: 'Weekly Users',
      x: 'day',
      y: 'users',
      series: undefined,
      aspectRatio: '16:9',
      data: [
        { day: 'Mon', users: 120 },
        { day: 'Tue', users: 165 },
      ],
    })

    const line = parseChartSpec({
      kind: 'line',
      x: 'month',
      y: 'revenue',
      series: 'region',
      aspectRatio: '2:1',
      data: [
        { month: 'Jan', revenue: 10, region: 'US' },
        { month: 'Jan', revenue: 8, region: 'EU' },
      ],
    })
    expect(line?.kind).toBe('line')
    expect(line?.series).toBe('region')
    expect(line?.aspectRatio).toBe('2:1')

    const pie = parseChartSpec({
      spec: {
        type: 'pie',
        categoryField: 'name',
        valueField: 'count',
        data: {
          values: [
            { name: 'A', count: 3 },
            { name: 'B', count: 7 },
          ],
        },
      },
    })
    expect(pie?.kind).toBe('pie')
    expect(pie?.x).toBe('name')
    expect(pie?.y).toBe('count')
    expect(pie?.data).toHaveLength(2)

    const fallbackKind = parseChartSpec({
      kind: 'radar',
      aspectRatio: '9:16',
      x: 'k',
      y: 'v',
      data: [{ k: 'a', v: 1 }],
    })
    expect(fallbackKind?.kind).toBe('bar')
    expect(fallbackKind?.aspectRatio).toBe('16:9')
  })

  it('rejects invalid or incomplete chart payloads cleanly', () => {
    expect(parseChartSpec('')).toBeUndefined()
    expect(parseChartSpec('{bad json')).toBeUndefined()
    expect(parseChartSpec('[]')).toBeUndefined()
    expect(parseChartSpec({ x: 'a', y: 'b', data: [] })).toBeUndefined()
    expect(parseChartSpec({ x: '', y: 'b', data: [{ b: 1 }] })).toBeUndefined()
    expect(
      parseChartSpec({ x: 'a', y: 'b', data: [{ a: 'x', b: 'not-a-number' }] }),
    ).toBeUndefined()
  })
})

describe('buildGenUiSystemPrompt', () => {
  it('documents genui, chart, and mermaid blocks and every supported icon', () => {
    const prompt = buildGenUiSystemPrompt()
    expect(prompt).toContain('```chart')
    expect(prompt).toContain('```mermaid')
    expect(prompt).toContain('```genui')
    for (const icon of Object.keys(GENUI_ICONS)) {
      if (icon === 'circle-alert') continue
      expect(prompt).toContain(`\`${icon}\``)
    }
  })
})
