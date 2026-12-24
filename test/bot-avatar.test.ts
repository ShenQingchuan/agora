import { describe, expect, it } from 'vite-plus/test'
import {
  buildAvatarData,
  generateHarmoniousPalette,
  getContrastColor,
  hashSeed,
  hslToHex,
  renderBoringAvatarSvg,
} from '../src/web/utils/boring-avatar'

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/

describe('boring-avatar color harmony', () => {
  it('converts HSL to valid 6-digit hex colors', () => {
    expect(hslToHex(0, 100, 50)).toBe('#ff0000')
    expect(hslToHex(120, 100, 50)).toBe('#00ff00')
    expect(hslToHex(240, 100, 50)).toBe('#0000ff')
    expect(hslToHex(0, 0, 100)).toBe('#ffffff')
    expect(hslToHex(0, 0, 0)).toBe('#000000')
  })

  it('picks readable contrast ink color for light and dark backgrounds', () => {
    expect(getContrastColor('#ffffff')).toBe('#111827')
    expect(getContrastColor('#f3f4f6')).toBe('#111827')
    expect(getContrastColor('#111827')).toBe('#f8fafc')
    expect(getContrastColor('#0f172a')).toBe('#f8fafc')
  })

  it('generates deterministic 5-color palettes per seed', () => {
    const first = generateHarmoniousPalette('ai-infra')
    const second = generateHarmoniousPalette('ai-infra')
    expect(first).toEqual(second)
    expect(first).toHaveLength(5)
    for (const color of first) {
      expect(color).toMatch(HEX_COLOR_RE)
    }
  })

  it('produces diverse, distinct palettes across dozens of bots', () => {
    const seeds = Array.from({ length: 32 }, (_, idx) => `bot-${idx + 1}`)
    const palettes = seeds.map((seed) => generateHarmoniousPalette(seed))
    const uniqueSignatures = new Set(palettes.map((p) => p.join(',')))
    const uniqueBackgrounds = new Set(palettes.map((p) => p[0]))

    expect(uniqueSignatures.size).toBe(seeds.length)
    expect(uniqueBackgrounds.size).toBeGreaterThanOrEqual(24)
  })

  it('hashes similar seeds to different unsigned 32-bit values', () => {
    const hashes = new Set(['bot-1', 'bot-2', 'bot-3', 'bot-a', 'bot-b'].map(hashSeed))
    expect(hashes.size).toBe(5)
  })
})

describe('boring-avatar SVG rendering', () => {
  it('defaults to the crisp beam variant with deterministic circular SVG output', () => {
    const svgDefault = renderBoringAvatarSvg('daily-digest', { size: 40 })
    const svgBeam = renderBoringAvatarSvg('daily-digest', { size: 40, variant: 'beam' })
    const data = buildAvatarData('daily-digest')

    expect(svgDefault).toBe(svgBeam)
    expect(data.variant).toBe('beam')
    if (data.variant !== 'beam') return

    expect(svgDefault).toContain('<svg xmlns="http://www.w3.org/2000/svg"')
    expect(svgDefault).toContain('viewBox="0 0 36 36"')
    expect(svgDefault).toContain('width="40" height="40"')
    expect(svgDefault).toContain('<mask id="')
    expect(svgDefault).toContain('rx="36" fill="#ffffff"')
    expect(svgDefault).toContain('<rect')
    expect(svgDefault).toContain('<path')
    expect(svgDefault).toContain('role="img"')
    expect(svgDefault).toContain('aria-label="daily-digest"')
    expect(svgDefault).not.toContain('<feGaussianBlur')
    expect(svgDefault).not.toContain('<circle')
    expect(svgDefault.endsWith('</svg>')).toBe(true)

    // Verify eyes and mouth live inside the wrapper coordinate space
    const { x, y, width, height } = data.wrapper
    expect(data.face.leftEyeX).toBeGreaterThanOrEqual(x)
    expect(data.face.leftEyeX).toBeLessThan(x + width)
    expect(data.face.rightEyeX).toBeGreaterThan(data.face.leftEyeX)
    expect(data.face.rightEyeX).toBeLessThan(x + width)
    expect(data.face.eyeY).toBeGreaterThanOrEqual(y)
    expect(data.face.eyeY).toBeLessThan(y + height)

    const mouthMatch = data.face.mouthD.match(/^M(\d+)[, ](\d+)/)
    expect(mouthMatch).not.toBeNull()
    const mouthX = Number(mouthMatch?.[1])
    const mouthY = Number(mouthMatch?.[2])
    expect(mouthX).toBeGreaterThanOrEqual(x)
    expect(mouthX).toBeLessThan(x + width)
    expect(mouthY).toBeGreaterThanOrEqual(y)
    expect(mouthY).toBeLessThan(y + height)
  })

  it('supports the optional marble variant with blurred layered paths', () => {
    const svg = renderBoringAvatarSvg('research-scout', { size: 48, variant: 'marble' })
    const data = buildAvatarData('research-scout', 'marble')

    expect(data.variant).toBe('marble')
    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"')
    expect(svg).toContain('viewBox="0 0 80 80"')
    expect(svg).toContain('width="48" height="48"')
    expect(svg).toContain('<mask id="')
    expect(svg).toContain('rx="80" fill="#ffffff"')
    expect(svg).toContain('<feGaussianBlur')
    expect(svg).toContain('aria-label="research-scout"')
    expect(svg.endsWith('</svg>')).toBe(true)
  })

  it('escapes XML characters in seed aria-label', () => {
    const svg = renderBoringAvatarSvg('a<b>&"c"', { size: 32 })
    expect(svg).toContain('aria-label="a&lt;b&gt;&amp;&quot;c&quot;"')
  })
})
