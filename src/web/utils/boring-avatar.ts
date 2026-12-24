export type AvatarVariant = 'marble' | 'beam'

export type AvatarPalette = [string, string, string, string, string]

export interface MarbleLayer {
  d: string
  fill: string
  transform: string
  opacity?: number
  mixBlendMode?: 'overlay' | 'screen' | 'soft-light'
}

export interface MarbleAvatarData {
  variant: 'marble'
  viewBoxSize: number
  palette: AvatarPalette
  background: string
  layers: [MarbleLayer, MarbleLayer, MarbleLayer]
  glowCircle: {
    cx: number
    cy: number
    r: number
    fill: string
    opacity: number
  }
  filterStdDeviation: number
  idSlug: string
}

export interface BeamAvatarData {
  variant: 'beam'
  viewBoxSize: number
  palette: AvatarPalette
  background: string
  wrapper: {
    x: number
    y: number
    width: number
    height: number
    rx: number
    fill: string
    transform: string
  }
  face: {
    transform: string
    inkColor: string
    isMouthOpen: boolean
    mouthD: string
    leftEyeX: number
    rightEyeX: number
    eyeY: number
  }
  idSlug: string
}

export type AvatarData = MarbleAvatarData | BeamAvatarData

export interface RenderBoringAvatarOptions {
  size?: number
  variant?: AvatarVariant
  idPrefix?: string
}

export const AVATAR_VIEWBOX_SIZE = 80

const MARBLE_PATH_1 =
  'M32.414 59.35L50.376 70.5H72.5v-71H33.728L26.5 13.381l19.057 27.08L32.414 59.35z'
const MARBLE_PATH_2 =
  'M22.216 24L0 46.75l14.108 38.129L78 86l-3.081-59.276-22.378 4.005 12.972 20.186-23.35 27.395L22.215 24z'
const MARBLE_PATH_3 = 'M10 18c14-12 36-10 48 6s10 38-6 48-38 6-46-12 0-34 4-42z'

type HarmonyOffsets = readonly [number, number, number, number, number]

const HARMONY_SCHEMES: readonly HarmonyOffsets[] = [
  // Analogous with warm/cool accent
  [0, 28, -26, 152, 52],
  // Split-complementary
  [0, 148, 212, 30, -30],
  // Triadic
  [0, 120, 240, 28, 150],
  // Balanced tetradic
  [0, 88, 180, 268, 42],
]

/**
 * Deterministic 32-bit FNV-1a hash with an avalanche finalizer so even
 * adjacent seeds like "bot-1" and "bot-2" scatter widely across the hue wheel.
 */
export function hashSeed(seed: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  // Murmur3-style 32-bit avalanche mix
  hash ^= hash >>> 16
  hash = Math.imul(hash, 0x85ebca6b)
  hash ^= hash >>> 13
  hash = Math.imul(hash, 0xc2b2ae35)
  hash ^= hash >>> 16
  return hash >>> 0
}

function createPrng(seedNumber: number): () => number {
  let state = seedNumber >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function normalizeHue(hue: number): number {
  const mod = hue % 360
  return mod < 0 ? mod + 360 : mod
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function channelToHex(channel: number): string {
  const value = Math.round(clamp(channel, 0, 1) * 255)
  return value.toString(16).padStart(2, '0')
}

export function hslToHex(h: number, s: number, l: number): string {
  const hue = normalizeHue(h) / 360
  const sat = clamp(s, 0, 100) / 100
  const light = clamp(l, 0, 100) / 100

  if (sat === 0) {
    const gray = channelToHex(light)
    return `#${gray}${gray}${gray}`
  }

  const q = light < 0.5 ? light * (1 + sat) : light + sat - light * sat
  const p = 2 * light - q

  const hueToRgb = (tRaw: number): number => {
    let t = tRaw
    if (t < 0) t += 1
    if (t > 1) t -= 1
    if (t < 1 / 6) return p + (q - p) * 6 * t
    if (t < 1 / 2) return q
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
    return p
  }

  const r = hueToRgb(hue + 1 / 3)
  const g = hueToRgb(hue)
  const b = hueToRgb(hue - 1 / 3)

  return `#${channelToHex(r)}${channelToHex(g)}${channelToHex(b)}`
}

export function getContrastColor(hexColor: string): string {
  const clean = hexColor.startsWith('#') ? hexColor.slice(1) : hexColor
  if (clean.length !== 6) return '#111827'

  const r = Number.parseInt(clean.slice(0, 2), 16)
  const g = Number.parseInt(clean.slice(2, 4), 16)
  const b = Number.parseInt(clean.slice(4, 6), 16)
  const yiq = (r * 299 + g * 587 + b * 114) / 1000
  return yiq >= 140 ? '#111827' : '#f8fafc'
}

function getDigit(number: number, ntn: number): number {
  return Math.floor((number / 10 ** ntn) % 10)
}

function getBoolean(number: number, ntn: number): boolean {
  return !(getDigit(number, ntn) % 2)
}

function getUnit(number: number, range: number, index?: number): number {
  const value = number % range
  if (index && getDigit(number, index) % 2 === 0) {
    return -value
  }
  return value
}

/**
 * Generates a deterministic 5-color harmonious palette from any seed string
 * using HSL color-harmony math so even dozens of seeds remain visually distinct
 * and balanced without relying on a fixed palette list.
 */
export function generateHarmoniousPalette(seed: string): AvatarPalette {
  const baseHash = hashSeed(seed)
  const rng = createPrng(baseHash)

  const baseHue = Math.floor(rng() * 360)
  const schemeIndex = Math.floor(rng() * HARMONY_SCHEMES.length)
  const scheme = HARMONY_SCHEMES[schemeIndex] ?? HARMONY_SCHEMES[0]!
  const darkBase = rng() > 0.45

  // Per-slot saturation & lightness curves for depth and figure/ground separation
  const sat0 = 42 + Math.floor(rng() * 24)
  const light0 = darkBase ? 18 + Math.floor(rng() * 14) : 76 + Math.floor(rng() * 12)

  const sat1 = 62 + Math.floor(rng() * 22)
  const light1 = darkBase ? 54 + Math.floor(rng() * 16) : 44 + Math.floor(rng() * 16)

  const sat2 = 58 + Math.floor(rng() * 24)
  const light2 = 52 + Math.floor(rng() * 18)

  const sat3 = 64 + Math.floor(rng() * 20)
  const light3 = darkBase ? 68 + Math.floor(rng() * 14) : 34 + Math.floor(rng() * 14)

  const sat4 = 52 + Math.floor(rng() * 24)
  const light4 = darkBase ? 80 + Math.floor(rng() * 10) : 62 + Math.floor(rng() * 16)

  const jitter = () => Math.floor((rng() - 0.5) * 14)

  return [
    hslToHex(baseHue + scheme[0] + jitter(), sat0, light0),
    hslToHex(baseHue + scheme[1] + jitter(), sat1, light1),
    hslToHex(baseHue + scheme[2] + jitter(), sat2, light2),
    hslToHex(baseHue + scheme[3] + jitter(), sat3, light3),
    hslToHex(baseHue + scheme[4] + jitter(), sat4, light4),
  ]
}

export function buildMarbleAvatarData(seed: string): MarbleAvatarData {
  const num = hashSeed(seed)
  const palette = generateHarmoniousPalette(seed)
  const rng = createPrng(num ^ 0x9e3779b9)

  const t1x = getUnit(num, 10, 1)
  const t1y = getUnit(num, 10, 2)
  const scale1 = 1.2 + getDigit(num, 3) / 16
  const rot1 = getUnit(num, 360, 1)

  const t2x = getUnit(num, 12, 2)
  const t2y = getUnit(num, 12, 3)
  const scale2 = 1.1 + getDigit(num, 4) / 14
  const rot2 = getUnit(num, 360, 2)

  const t3x = Math.round((rng() - 0.5) * 26)
  const t3y = Math.round((rng() - 0.5) * 26)
  const scale3 = Number((0.85 + rng() * 0.45).toFixed(2))
  const rot3 = Math.floor(rng() * 360)

  return {
    variant: 'marble',
    viewBoxSize: AVATAR_VIEWBOX_SIZE,
    palette,
    background: palette[0],
    layers: [
      {
        d: MARBLE_PATH_1,
        fill: palette[1],
        transform: `translate(${t1x} ${t1y}) rotate(${rot1} 40 40) scale(${scale1.toFixed(2)})`,
      },
      {
        d: MARBLE_PATH_2,
        fill: palette[2],
        transform: `translate(${t2x} ${t2y}) rotate(${rot2} 40 40) scale(${scale2.toFixed(2)})`,
        mixBlendMode: 'overlay',
        opacity: 0.9,
      },
      {
        d: MARBLE_PATH_3,
        fill: palette[3],
        transform: `translate(${t3x} ${t3y}) rotate(${rot3} 40 40) scale(${scale3})`,
        mixBlendMode: 'screen',
        opacity: 0.55,
      },
    ],
    glowCircle: {
      cx: 18 + Math.floor(rng() * 44),
      cy: 18 + Math.floor(rng() * 44),
      r: 14 + Math.floor(rng() * 14),
      fill: palette[4],
      opacity: 0.48,
    },
    filterStdDeviation: 7,
    idSlug: num.toString(36),
  }
}

export function buildBeamAvatarData(seed: string): BeamAvatarData {
  const num = hashSeed(seed)
  const palette = generateHarmoniousPalette(seed)

  const beamSize = 36
  const halfSize = beamSize / 2

  const preTranslateX = getUnit(num, 10, 1)
  const wrapperTranslateX = preTranslateX < 5 ? preTranslateX + beamSize / 9 : preTranslateX
  const preTranslateY = getUnit(num, 10, 2)
  const wrapperTranslateY = preTranslateY < 5 ? preTranslateY + beamSize / 9 : preTranslateY

  const wrapperRotate = getUnit(num, 360)
  const wrapperScale = Number((1 + getUnit(num, 3) / 10).toFixed(2))
  const isCircle = getBoolean(num, 1)
  const faceColor = palette[1]
  const inkColor = getContrastColor(faceColor)

  const isMouthOpen = getBoolean(num, 2)
  const faceRotate = getUnit(num, 10, 3)
  const faceTranslateX =
    wrapperTranslateX > beamSize / 6 ? wrapperTranslateX / 2 : getUnit(num, 8, 1)
  const faceTranslateY =
    wrapperTranslateY > beamSize / 6 ? wrapperTranslateY / 2 : getUnit(num, 7, 2)

  const eyeSpread = getUnit(num, 4)
  const mouthSpread = getUnit(num, 3)

  const mouthY = 19 + mouthSpread
  const mouthD = isMouthOpen ? `M15 ${mouthY}c2 1 4 1 6 0` : `M13,${mouthY} a1,0.75 0 0,0 10,0`

  return {
    variant: 'beam',
    viewBoxSize: beamSize,
    palette,
    background: palette[0],
    wrapper: {
      x: 0,
      y: 0,
      width: beamSize,
      height: beamSize,
      rx: isCircle ? beamSize : 6,
      fill: faceColor,
      transform: `translate(${wrapperTranslateX.toFixed(1)} ${wrapperTranslateY.toFixed(1)}) rotate(${wrapperRotate} ${halfSize} ${halfSize}) scale(${wrapperScale})`,
    },
    face: {
      transform: `translate(${faceTranslateX.toFixed(1)} ${faceTranslateY.toFixed(1)}) rotate(${faceRotate} ${halfSize} ${halfSize})`,
      inkColor,
      isMouthOpen,
      mouthD,
      leftEyeX: 14 - eyeSpread,
      rightEyeX: 20 + eyeSpread,
      eyeY: 14,
    },
    idSlug: num.toString(36),
  }
}

export function buildAvatarData(seed: string, variant: AvatarVariant = 'beam'): AvatarData {
  return variant === 'marble' ? buildMarbleAvatarData(seed) : buildBeamAvatarData(seed)
}

function escapeXmlAttr(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

/**
 * Pure string renderer for circular SVG markup (useful for SSR, data URIs, and unit tests).
 */
export function renderBoringAvatarSvg(
  seed: string,
  options: RenderBoringAvatarOptions = {},
): string {
  const size = options.size ?? 40
  const variant = options.variant ?? 'beam'
  const data = buildAvatarData(seed, variant)
  const prefix = options.idPrefix ?? `agora-avatar-${variant}-${data.idSlug}`
  const maskId = `${prefix}-mask`
  const sizeAttr = String(size)
  const vb = data.viewBoxSize
  const label = escapeXmlAttr(seed)

  if (data.variant === 'marble') {
    const filterId = `${prefix}-blur`
    const layerMarkup = data.layers
      .map((layer) => {
        const opacityAttr = layer.opacity !== undefined ? ` opacity="${layer.opacity}"` : ''
        const blendAttr = layer.mixBlendMode ? ` style="mix-blend-mode:${layer.mixBlendMode}"` : ''
        return `<path d="${layer.d}" fill="${layer.fill}" transform="${layer.transform}"${opacityAttr}${blendAttr} />`
      })
      .join('')

    return [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vb} ${vb}" width="${sizeAttr}" height="${sizeAttr}" fill="none" role="img" aria-label="${label}">`,
      `<defs>`,
      `<mask id="${maskId}" maskUnits="userSpaceOnUse" x="0" y="0" width="${vb}" height="${vb}">`,
      `<rect width="${vb}" height="${vb}" rx="${vb}" fill="#ffffff" />`,
      `</mask>`,
      `<filter id="${filterId}" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB" x="-20" y="-20" width="${vb + 40}" height="${vb + 40}">`,
      `<feFlood flood-opacity="0" result="BackgroundImageFix" />`,
      `<feBlend in="SourceGraphic" in2="BackgroundImageFix" result="shape" />`,
      `<feGaussianBlur stdDeviation="${data.filterStdDeviation}" result="effect1_foregroundBlur" />`,
      `</filter>`,
      `</defs>`,
      `<g mask="url(#${maskId})">`,
      `<rect width="${vb}" height="${vb}" fill="${data.background}" />`,
      `<g filter="url(#${filterId})">`,
      layerMarkup,
      `<circle cx="${data.glowCircle.cx}" cy="${data.glowCircle.cy}" r="${data.glowCircle.r}" fill="${data.glowCircle.fill}" opacity="${data.glowCircle.opacity}" />`,
      `</g>`,
      `</g>`,
      `</svg>`,
    ].join('')
  }

  const mouthMarkup = data.face.isMouthOpen
    ? `<path d="${data.face.mouthD}" stroke="${data.face.inkColor}" fill="none" stroke-linecap="round" stroke-width="1.5" />`
    : `<path d="${data.face.mouthD}" fill="${data.face.inkColor}" />`

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vb} ${vb}" width="${sizeAttr}" height="${sizeAttr}" fill="none" role="img" aria-label="${label}">`,
    `<defs>`,
    `<mask id="${maskId}" maskUnits="userSpaceOnUse" x="0" y="0" width="${vb}" height="${vb}">`,
    `<rect width="${vb}" height="${vb}" rx="${vb}" fill="#ffffff" />`,
    `</mask>`,
    `</defs>`,
    `<g mask="url(#${maskId})">`,
    `<rect width="${vb}" height="${vb}" fill="${data.background}" />`,
    `<rect x="${data.wrapper.x}" y="${data.wrapper.y}" width="${data.wrapper.width}" height="${data.wrapper.height}" rx="${data.wrapper.rx}" fill="${data.wrapper.fill}" transform="${data.wrapper.transform}" />`,
    `<g transform="${data.face.transform}">`,
    mouthMarkup,
    `<rect x="${data.face.leftEyeX}" y="${data.face.eyeY}" width="1.8" height="2.4" rx="0.9" fill="${data.face.inkColor}" />`,
    `<rect x="${data.face.rightEyeX}" y="${data.face.eyeY}" width="1.8" height="2.4" rx="0.9" fill="${data.face.inkColor}" />`,
    `</g>`,
    `</g>`,
    `</svg>`,
  ].join('')
}
