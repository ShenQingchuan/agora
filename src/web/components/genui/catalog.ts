import type { Component } from 'vue'
import {
  Bot,
  Calendar,
  ChartBar,
  ChartLine,
  CircleAlert,
  CircleCheck,
  CircleDot,
  Clock,
  Info,
  MessageCircle,
  Rocket,
  Sparkles,
  TrendingDown,
  TrendingUp,
  TriangleAlert,
  User,
  Zap,
} from 'kubai-icons-vue/duotone'

/** Layout container node types that arrange child nodes without intrinsic text. */
export const LAYOUT_TYPES = new Set(['vstack', 'hstack', 'zstack', 'grid', 'box'])

/** All supported GenUI node types. */
export const SUPPORTED_NODE_TYPES = new Set([
  ...LAYOUT_TYPES,
  'text',
  'markdown',
  'icon',
  'badge',
  'divider',
  'spacer',
  'progress',
  'image',
  'button',
  'chart',
  'table',
])

/** Validated semantic option sets to prevent arbitrary untrusted style values. */
export const VALID_GAPS = new Set(['none', 'xs', 'sm', 'md', 'lg', 'xl'])
export const VALID_ALIGNS = new Set(['start', 'center', 'end', 'stretch', 'baseline'])
export const VALID_JUSTIFIES = new Set(['center', 'end', 'between'])
export const VALID_PLACES = new Set([
  'top-left',
  'top-right',
  'bottom-left',
  'bottom-right',
  'center',
])
export const VALID_BOX_VARIANTS = new Set(['panel', 'outline', 'tint'])
export const VALID_TONES = new Set(['default', 'muted', 'success', 'warning', 'danger'])
export const VALID_TEXT_SIZES = new Set(['xs', 'sm', 'md', 'lg', 'xl', '2xl'])
export const VALID_TEXT_WEIGHTS = new Set(['normal', 'medium', 'semibold'])
export const VALID_GRID_MINS = new Set(['sm', 'md', 'lg'])
export const VALID_BOX_PADS = new Set(['sm', 'md', 'lg'])
export const VALID_IMAGE_RATIOS = new Set(['square', 'wide'])
export const VALID_BUTTON_VARIANTS = new Set(['primary', 'secondary'])

/** Map of GenUI icon names to `kubai-icons-vue/duotone` components. */
export const GENUI_ICONS: Record<string, Component> = {
  'trending-up': TrendingUp,
  'trending-down': TrendingDown,
  check: CircleCheck,
  circle: CircleDot,
  'circle-dot': CircleDot,
  alert: TriangleAlert,
  'circle-alert': CircleAlert,
  info: Info,
  clock: Clock,
  calendar: Calendar,
  user: User,
  zap: Zap,
  rocket: Rocket,
  bot: Bot,
  message: MessageCircle,
  sparkles: Sparkles,
  'chart-bar': ChartBar,
  'chart-line': ChartLine,
}

export const SUPPORTED_ICON_NAMES = new Set(Object.keys(GENUI_ICONS))

export function isSupportedNodeType(type: string): boolean {
  return SUPPORTED_NODE_TYPES.has(type)
}

export function isSupportedIconName(name: string): boolean {
  return SUPPORTED_ICON_NAMES.has(name)
}
