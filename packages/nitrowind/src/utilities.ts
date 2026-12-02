/**
 * The table of Tailwind utilities NitroWind understands, and how each one maps
 * onto NitroUI's `layout`, `style` and `Text` props.
 */
import type { Corner } from 'nitro-ui-renderer'
import { multiplyAlpha, parseColor, withAlpha, type PackedColor } from './color'
import type { TokenBoxShadow, TokenDropShadow, Tokens } from './tokens/types'
import type { LayoutLength } from './types'

type Bag = Record<string, unknown>

/** Mutable state collected while applying the classes of one class string. */
export interface Draft {
  layout: Bag
  style: Bag
  text: Bag
  /** Corners named by side-specific `rounded-t-*` style classes. */
  corners?: Set<Corner>
  gradient?: {
    start?: { x: number; y: number }
    end?: { x: number; y: number }
    from?: PackedColor
    via?: PackedColor
    to?: PackedColor
  }
  shadow?: TokenBoxShadow[]
  insetShadow?: TokenBoxShadow[]
  shadowColor?: { color: PackedColor; explicitAlpha: boolean }
  insetShadowColor?: { color: PackedColor; explicitAlpha: boolean }
  dropShadow?: TokenDropShadow[]
  /** Line height from `leading-*` or `text-lg/7`. It wins over a font size's default line height. */
  leading?: Leading
  /** The default line height of the last `text-<size>` class. */
  sizeLineHeight?: number
}

export function createDraft(): Draft {
  return { layout: {}, style: {}, text: {} }
}

type Handler = (value: string, draft: Draft, tokens: Tokens, negative: boolean) => boolean

// ---------------------------------------------------------------------------
// Values

/** `[1px_solid]` → `1px solid`. Returns null for non-arbitrary values. */
function arbitrary(value: string): string | null {
  if (!value.startsWith('[') || !value.endsWith(']')) return null
  return value.slice(1, -1).replace(/_/g, ' ')
}

/** Parses a CSS length into points or a percentage. */
function parseLength(raw: string): LayoutLength | null {
  const match = /^(-?\d*\.?\d+)(px|rem|em|pt|%)?$/.exec(raw.trim())
  if (!match) return null
  const value = Number(match[1])
  switch (match[2]) {
    case '%':
      return `${value}%`
    case 'rem':
    case 'em':
      return value * 16
    default:
      return value
  }
}

function negate(length: LayoutLength, negative: boolean): LayoutLength {
  if (!negative) return length
  if (typeof length === 'number') return length === 0 ? 0 : -length
  return length.startsWith('-') ? (length.slice(1) as LayoutLength) : (`-${length}` as LayoutLength)
}

function isNumeric(value: string): boolean {
  return /^\d*\.?\d+$/.test(value)
}

interface SpacingOptions {
  /** Accept named container sizes such as `md` (for widths). */
  container?: boolean
  /** Accept fractions such as `1/2`. */
  fraction?: boolean
}

/** Resolves a spacing-scale value: `4`, `px`, `full`, `1/2`, `[13px]`, `md`. */
function spacingValue(value: string, tokens: Tokens, negative: boolean, options: SpacingOptions = {}): LayoutLength | null {
  const raw = arbitrary(value)
  if (raw !== null) {
    const length = parseLength(raw)
    return length === null ? null : negate(length, negative)
  }
  if (value === 'px') return negate(1, negative)
  if (value === '0') return 0
  if (isNumeric(value)) return negate(Number(value) * tokens.spacing, negative)
  if (value === 'full') return negate('100%', negative)
  if (options.fraction !== false) {
    const fraction = /^(\d+)\/(\d+)$/.exec(value)
    if (fraction) {
      const percent = (Number(fraction[1]) / Number(fraction[2])) * 100
      return negate(`${Math.round(percent * 1e4) / 1e4}%`, negative)
    }
  }
  if (options.container) {
    const size = tokens.container[value]
    if (size !== undefined) return size
  }
  return null
}

/** Splits `red-500/50` into the color and its opacity modifier, ignoring `/` inside brackets. */
function splitModifier(value: string): [string, string | undefined] {
  let depth = 0
  for (let i = value.length - 1; i >= 0; i--) {
    const char = value[i]
    if (char === ']') depth++
    else if (char === '[') depth--
    else if (char === '/' && depth === 0) return [value.slice(0, i), value.slice(i + 1)]
  }
  return [value, undefined]
}

function parseAlpha(modifier: string): number | null {
  const raw = arbitrary(modifier)
  if (raw !== null) {
    const value = raw.endsWith('%') ? Number(raw.slice(0, -1)) / 100 : Number(raw)
    return Number.isFinite(value) ? value : null
  }
  return isNumeric(modifier) ? Number(modifier) / 100 : null
}

interface ColorValue {
  color: PackedColor
  explicitAlpha: boolean
}

/** Resolves `red-500`, `red-500/50`, `[#ff0]`, `[rgb(0_0_0)]/25`, `brand`. */
function colorValue(value: string, tokens: Tokens): ColorValue | null {
  const [base, modifier] = splitModifier(value)
  const raw = arbitrary(base)
  let color: PackedColor | null | undefined
  if (raw !== null) {
    color = parseColor(raw.replace(/^color:/, ''))
  } else {
    color = tokens.colors[base]
  }
  if (color == null) return null
  if (modifier === undefined) return { color, explicitAlpha: false }
  const alpha = parseAlpha(modifier)
  if (alpha === null) return null
  return { color: withAlpha(color, alpha), explicitAlpha: true }
}

function numberValue(value: string): number | null {
  const raw = arbitrary(value) ?? value
  const number = Number(raw.replace(/deg$/, ''))
  return raw !== '' && Number.isFinite(number) ? number : null
}

// ---------------------------------------------------------------------------
// Handler factories

function spacingProps(target: 'layout', keys: string[], options?: SpacingOptions & { auto?: boolean }): Handler {
  return (value, draft, tokens, negative) => {
    const length = options?.auto && value === 'auto' ? 'auto' : spacingValue(value, tokens, negative, options)
    if (length === null) return false
    for (const key of keys) draft[target][key] = length
    return true
  }
}

const SIDE_CORNERS: Record<string, Corner[]> = {
  t: ['topLeft', 'topRight'],
  b: ['bottomLeft', 'bottomRight'],
  l: ['topLeft', 'bottomLeft'],
  r: ['topRight', 'bottomRight'],
  s: ['topLeft', 'bottomLeft'],
  e: ['topRight', 'bottomRight'],
  tl: ['topLeft'],
  tr: ['topRight'],
  bl: ['bottomLeft'],
  br: ['bottomRight'],
  ss: ['topLeft'],
  se: ['topRight'],
  es: ['bottomLeft'],
  ee: ['bottomRight'],
}

function rounded(side?: string): Handler {
  return (value, draft, tokens) => {
    const raw = arbitrary(value)
    const radius = raw !== null ? parseLength(raw) : tokens.radius[value]
    if (typeof radius !== 'number') return false
    draft.style.cornerRadius = radius
    if (side !== undefined) {
      draft.corners ??= new Set()
      for (const corner of SIDE_CORNERS[side]!) draft.corners.add(corner)
    } else {
      draft.corners = undefined
    }
    return true
  }
}

function transformNumber(key: string, scale: (n: number) => number): Handler {
  return (value, draft, _tokens, negative) => {
    const number = numberValue(value)
    if (number === null) return false
    const result = scale(number)
    draft.style[key] = negative ? -result : result
    return true
  }
}

function translate(keys: string[]): Handler {
  return (value, draft, tokens, negative) => {
    const length = spacingValue(value, tokens, negative, { fraction: false })
    // NitroUI translations are in points; percentages of the view's own size aren't supported.
    if (typeof length !== 'number') return false
    for (const key of keys) draft.style[key] = length
    return true
  }
}

/** Gradient directions in normalized view coordinates. */
const GRADIENT_DIRECTIONS: Record<string, [x1: number, y1: number, x2: number, y2: number]> = {
  t: [0.5, 1, 0.5, 0],
  tr: [0, 1, 1, 0],
  r: [0, 0.5, 1, 0.5],
  br: [0, 0, 1, 1],
  b: [0.5, 0, 0.5, 1],
  bl: [1, 0, 0, 1],
  l: [1, 0.5, 0, 0.5],
  tl: [1, 1, 0, 0],
}

const linearGradient: Handler = (value, draft, _tokens, negative) => {
  let points = value.startsWith('to-') ? GRADIENT_DIRECTIONS[value.slice(3)] : undefined
  if (!points) {
    // `bg-linear-45` / `bg-linear-[30deg]`: CSS angles, 0deg points up, clockwise.
    const angle = numberValue(value)
    if (angle === null) return false
    const radians = ((negative ? -angle : angle) * Math.PI) / 180
    const dx = Math.sin(radians) / 2
    const dy = -Math.cos(radians) / 2
    points = [0.5 - dx, 0.5 - dy, 0.5 + dx, 0.5 + dy]
  }
  const [x1, y1, x2, y2] = points.map((n) => Math.round(n * 1e4) / 1e4) as [number, number, number, number]
  draft.gradient = { ...draft.gradient, start: { x: x1, y: y1 }, end: { x: x2, y: y2 } }
  return true
}

function gradientStop(stop: 'from' | 'via' | 'to'): Handler {
  return (value, draft, tokens) => {
    const color = colorValue(value, tokens)
    if (color === null) return false
    draft.gradient = { ...draft.gradient, [stop]: color.color }
    return true
  }
}

function shadowHandler(kind: 'shadow' | 'insetShadow'): Handler {
  return (value, draft, tokens) => {
    const layers = tokens[kind][value]
    if (layers) {
      draft[kind] = layers
      return true
    }
    const raw = arbitrary(value)
    if (raw !== null && !raw.startsWith('color:')) {
      // `shadow-[0_4px_12px_rgb(0_0_0/0.2)]`
      const parsed = parseShadow(raw, kind === 'insetShadow')
      if (parsed) {
        draft[kind] = [parsed]
        return true
      }
    }
    const color = colorValue(value, tokens)
    if (color === null) return false
    draft[kind === 'shadow' ? 'shadowColor' : 'insetShadowColor'] = color
    return true
  }
}

function parseShadow(raw: string, inset: boolean): TokenBoxShadow | null {
  const colorStart = raw.search(/(rgb|hsl|oklch|#|black|white|transparent)/)
  const head = (colorStart === -1 ? raw : raw.slice(0, colorStart)).trim().split(/\s+/).filter(Boolean)
  const isInset = head[0] === 'inset'
  const lengths = head.slice(isInset ? 1 : 0).map(parseLength)
  if (lengths.length < 2 || lengths.some((length) => typeof length !== 'number')) return null
  const [offsetX, offsetY, blurRadius = 0, spreadDistance = 0] = lengths as number[]
  const color = colorStart === -1 ? 0x00000040 : parseColor(raw.slice(colorStart))
  if (color === null) return null
  return { offsetX: offsetX!, offsetY: offsetY!, blurRadius, spreadDistance, inset: inset || isInset, color }
}

const dropShadow: Handler = (value, draft, tokens) => {
  const layers = tokens.dropShadow[value]
  if (!layers) return false
  draft.dropShadow = layers
  return true
}

function colorProp(target: 'style' | 'text', key: string): Handler {
  return (value, draft, tokens) => {
    const color = colorValue(value, tokens)
    if (color === null) return false
    draft[target][key] = color.color
    return true
  }
}

const textUtility: Handler = (value, draft, tokens) => {
  // `text-lg`, `text-lg/7`, `text-[15px]`, then colors.
  const [size, leadingModifier] = splitModifier(value)
  const raw = arbitrary(size)
  const rawLength = raw === null ? null : parseLength(raw)
  const tokenSize = tokens.fontSize[size]
  if (tokenSize || typeof rawLength === 'number') {
    draft.text.fontSize = tokenSize?.fontSize ?? (rawLength as number)
    draft.sizeLineHeight = tokenSize?.lineHeight
    if (leadingModifier !== undefined) {
      const result = leadingValue(leadingModifier, tokens)
      if (result === null) return false
      draft.leading = result
    }
    return true
  }
  return colorProp('text', 'color')(value, draft, tokens, false)
}

export type Leading = { points: number } | { multiplier: number }

function leadingValue(value: string, tokens: Tokens): Leading | null {
  const named = tokens.leading[value]
  if (named !== undefined) return { multiplier: named }
  if (value === 'none') return { multiplier: 1 }
  if (isNumeric(value)) return { points: Number(value) * tokens.spacing }
  const raw = arbitrary(value)
  if (raw === null) return null
  const length = parseLength(raw)
  // A unitless arbitrary value is a multiplier, as in CSS: `leading-[1.3]`.
  if (typeof length === 'number') return /\d$/.test(raw) ? { multiplier: length } : { points: length }
  return null
}

const leading: Handler = (value, draft, tokens) => {
  const result = leadingValue(value, tokens)
  if (result === null) return false
  draft.leading = result
  return true
}

const border: Handler = (value, draft, tokens) => {
  const raw = arbitrary(value)
  const width = isNumeric(value) ? Number(value) : raw !== null ? parseLength(raw) : null
  if (typeof width === 'number') {
    draft.layout.borderWidth = width
    return true
  }
  return colorProp('style', 'borderColor')(value, draft, tokens, false)
}

function numberProp(target: 'layout' | 'style' | 'text', key: string, scale = (n: number) => n): Handler {
  return (value, draft) => {
    const number = numberValue(value)
    if (number === null) return false
    draft[target][key] = scale(number)
    return true
  }
}

const aspect: Handler = (value, draft, tokens) => {
  const named = tokens.aspect[value]
  const raw = arbitrary(value) ?? value
  const ratio = /^(\d*\.?\d+)\s*\/\s*(\d*\.?\d+)$/.exec(raw)
  const result = named ?? (ratio ? Number(ratio[1]) / Number(ratio[2]) : numberValue(value))
  if (result == null) return false
  draft.layout.aspectRatio = result
  return true
}

const fontWeight: Handler = (value, draft, tokens) => {
  const weight = tokens.fontWeight[value]
  if (weight === undefined) return false
  draft.text.fontWeight = weight
  return true
}

const lineClamp: Handler = (value, draft) => {
  if (value === 'none') {
    draft.text.numberOfLines = 0
    return true
  }
  const lines = numberValue(value)
  if (lines === null) return false
  draft.text.numberOfLines = lines
  draft.text.ellipsizeMode = 'tail'
  return true
}

// ---------------------------------------------------------------------------
// Tables

type Static = (draft: Draft) => void

const set =
  (target: 'layout' | 'style' | 'text', values: Bag): Static =>
  (draft) =>
    Object.assign(draft[target], values)

/** Classes that take no value. */
export const staticUtilities: Record<string, Static> = {
  // Every NitroUI view is a flex container, so `flex` itself has nothing to do.
  flex: () => {},
  'flex-row': set('layout', { flexDirection: 'row' }),
  'flex-row-reverse': set('layout', { flexDirection: 'row-reverse' }),
  'flex-col': set('layout', { flexDirection: 'column' }),
  'flex-col-reverse': set('layout', { flexDirection: 'column-reverse' }),
  'flex-wrap': set('layout', { flexWrap: 'wrap' }),
  'flex-wrap-reverse': set('layout', { flexWrap: 'wrap-reverse' }),
  'flex-nowrap': set('layout', { flexWrap: 'nowrap' }),
  'flex-auto': set('layout', { flexGrow: 1, flexShrink: 1 }),
  'flex-initial': set('layout', { flexGrow: 0, flexShrink: 1 }),
  'flex-none': set('layout', { flexGrow: 0, flexShrink: 0 }),
  grow: set('layout', { flexGrow: 1 }),
  shrink: set('layout', { flexShrink: 1 }),

  'justify-start': set('layout', { justifyContent: 'flex-start' }),
  'justify-end': set('layout', { justifyContent: 'flex-end' }),
  'justify-center': set('layout', { justifyContent: 'center' }),
  'justify-between': set('layout', { justifyContent: 'space-between' }),
  'justify-around': set('layout', { justifyContent: 'space-around' }),
  'justify-evenly': set('layout', { justifyContent: 'space-evenly' }),
  'items-start': set('layout', { alignItems: 'flex-start' }),
  'items-end': set('layout', { alignItems: 'flex-end' }),
  'items-center': set('layout', { alignItems: 'center' }),
  'items-stretch': set('layout', { alignItems: 'stretch' }),
  'items-baseline': set('layout', { alignItems: 'baseline' }),
  'self-auto': set('layout', { alignSelf: 'auto' }),
  'self-start': set('layout', { alignSelf: 'flex-start' }),
  'self-end': set('layout', { alignSelf: 'flex-end' }),
  'self-center': set('layout', { alignSelf: 'center' }),
  'self-stretch': set('layout', { alignSelf: 'stretch' }),
  'self-baseline': set('layout', { alignSelf: 'baseline' }),

  absolute: set('layout', { position: 'absolute' }),
  relative: set('layout', { position: 'relative' }),
  static: set('layout', { position: 'static' }),
  'overflow-visible': set('layout', { overflow: 'visible' }),
  'overflow-hidden': set('layout', { overflow: 'hidden' }),
  'overflow-clip': set('layout', { overflow: 'hidden' }),
  'overflow-scroll': set('layout', { overflow: 'scroll' }),

  // Corner curve (NitroWind addition): `continuous` is the iOS squircle.
  'corner-continuous': set('style', { cornerCurve: 'continuous' }),
  'corner-circular': set('style', { cornerCurve: 'circular' }),
  squircle: set('style', { cornerCurve: 'continuous' }),

  'text-left': set('text', { textAlign: 'start' }),
  'text-start': set('text', { textAlign: 'start' }),
  'text-center': set('text', { textAlign: 'center' }),
  'text-right': set('text', { textAlign: 'end' }),
  'text-end': set('text', { textAlign: 'end' }),
  'text-justify': set('text', { textAlign: 'justify' }),
  truncate: set('text', { numberOfLines: 1, ellipsizeMode: 'tail' }),
  'text-ellipsis': set('text', { ellipsizeMode: 'tail' }),
  'text-clip': set('text', { ellipsizeMode: 'clip' }),
}

/** Classes that take a value, keyed by prefix (`p` in `p-4`). The empty value is the bare class (`rounded`). */
export const functionalUtilities: Record<string, Handler> = {
  // Spacing
  p: spacingProps('layout', ['padding']),
  px: spacingProps('layout', ['paddingHorizontal']),
  py: spacingProps('layout', ['paddingVertical']),
  pt: spacingProps('layout', ['paddingTop']),
  pr: spacingProps('layout', ['paddingRight']),
  pb: spacingProps('layout', ['paddingBottom']),
  pl: spacingProps('layout', ['paddingLeft']),
  m: spacingProps('layout', ['margin'], { auto: true }),
  mx: spacingProps('layout', ['marginHorizontal'], { auto: true }),
  my: spacingProps('layout', ['marginVertical'], { auto: true }),
  mt: spacingProps('layout', ['marginTop'], { auto: true }),
  mr: spacingProps('layout', ['marginRight'], { auto: true }),
  mb: spacingProps('layout', ['marginBottom'], { auto: true }),
  ml: spacingProps('layout', ['marginLeft'], { auto: true }),
  gap: spacingProps('layout', ['gap']),
  'gap-x': spacingProps('layout', ['columnGap']),
  'gap-y': spacingProps('layout', ['rowGap']),

  // Sizing
  w: spacingProps('layout', ['width'], { container: true }),
  h: spacingProps('layout', ['height']),
  size: spacingProps('layout', ['width', 'height']),
  'min-w': spacingProps('layout', ['minWidth'], { container: true }),
  'min-h': spacingProps('layout', ['minHeight']),
  'max-w': spacingProps('layout', ['maxWidth'], { container: true }),
  'max-h': spacingProps('layout', ['maxHeight']),
  aspect,

  // Positioning
  inset: spacingProps('layout', ['top', 'right', 'bottom', 'left']),
  'inset-x': spacingProps('layout', ['left', 'right']),
  'inset-y': spacingProps('layout', ['top', 'bottom']),
  top: spacingProps('layout', ['top']),
  right: spacingProps('layout', ['right']),
  bottom: spacingProps('layout', ['bottom']),
  left: spacingProps('layout', ['left']),

  // Flexbox
  flex: numberProp('layout', 'flex'),
  grow: numberProp('layout', 'flexGrow'),
  shrink: numberProp('layout', 'flexShrink'),

  // Borders and corners
  border,
  rounded: rounded(),
  ...Object.fromEntries(Object.keys(SIDE_CORNERS).map((side) => [`rounded-${side}`, rounded(side)])),

  // Backgrounds
  bg: (value, draft, tokens, negative) => {
    if (value.startsWith('linear-')) return linearGradient(value.slice(7), draft, tokens, negative)
    // Tailwind v3 spelling.
    if (value.startsWith('gradient-')) return linearGradient(value.slice(9), draft, tokens, negative)
    return colorProp('style', 'background')(value, draft, tokens, negative)
  },
  from: gradientStop('from'),
  via: gradientStop('via'),
  to: gradientStop('to'),

  // Effects
  opacity: numberProp('style', 'opacity', (n) => n / 100),
  shadow: shadowHandler('shadow'),
  'inset-shadow': shadowHandler('insetShadow'),
  'drop-shadow': dropShadow,
  tint: colorProp('style', 'tintColor'),

  // Transforms
  'translate-x': translate(['translateX']),
  'translate-y': translate(['translateY']),
  'translate-z': translate(['translateZ']),
  translate: translate(['translateX', 'translateY']),
  scale: transformNumber('scale', (n) => n / 100),
  'scale-x': transformNumber('scaleX', (n) => n / 100),
  'scale-y': transformNumber('scaleY', (n) => n / 100),
  rotate: transformNumber('rotate', (n) => n),

  // Typography
  text: textUtility,
  font: fontWeight,
  leading,
  'line-clamp': lineClamp,
}

/** Bare classes that are functional utilities with an empty value. */
const BARE_DEFAULTS: Record<string, string> = {
  border: '1',
  rounded: '',
  shadow: '',
  grow: '1',
  shrink: '1',
}
for (const side of Object.keys(SIDE_CORNERS)) BARE_DEFAULTS[`rounded-${side}`] = ''

/**
 * Applies one utility (no variants) to the draft. Returns false when the class is unknown.
 */
export function applyUtility(utility: string, draft: Draft, tokens: Tokens): boolean {
  const negative = utility.startsWith('-')
  const name = negative ? utility.slice(1) : utility

  if (!negative) {
    const fixed = staticUtilities[name]
    if (fixed) {
      fixed(draft)
      return true
    }
  }

  const bare = BARE_DEFAULTS[name]
  if (bare !== undefined) return functionalUtilities[name]!(bare, draft, tokens, negative)

  // Try the longest prefix first, splitting only before an arbitrary `[...]` value.
  const bracket = name.indexOf('[')
  const searchEnd = bracket === -1 ? name.length : bracket
  for (let i = searchEnd - 1; i > 0; i--) {
    if (name[i] !== '-') continue
    const handler = functionalUtilities[name.slice(0, i)]
    if (handler && handler(name.slice(i + 1), draft, tokens, negative)) return true
  }
  return false
}

/** Turns the draft into NitroUI props, resolving classes that depend on each other. */
export function finalizeDraft(draft: Draft): void {
  if (draft.corners) draft.style.maskedCorners = [...draft.corners]

  const gradient = draft.gradient
  if (gradient?.start && gradient.end && (gradient.from !== undefined || gradient.to !== undefined)) {
    const from = gradient.from ?? withAlpha(gradient.to!, 0)
    const to = gradient.to ?? withAlpha(from, 0)
    const colors = gradient.via === undefined ? [from, to] : [from, gradient.via, to]
    draft.style.background = { type: 'linear-gradient', colors, start: gradient.start, end: gradient.end }
  }

  const tint = (layers: TokenBoxShadow[], tintColor?: { color: PackedColor; explicitAlpha: boolean }) =>
    tintColor === undefined
      ? layers
      : layers.map((layer) => ({
          ...layer,
          // Like Tailwind, a shadow color keeps each layer's alpha unless it has its own opacity modifier.
          color: tintColor.explicitAlpha
            ? tintColor.color
            : multiplyAlpha(withAlpha(tintColor.color, 1), (layer.color & 0xff) / 255),
        }))
  const shadows = [
    ...tint(draft.insetShadow ?? [], draft.insetShadowColor),
    ...tint(draft.shadow ?? [], draft.shadowColor),
  ]
  if (draft.shadow !== undefined || draft.insetShadow !== undefined) draft.style.boxShadow = shadows

  if (draft.dropShadow !== undefined) {
    draft.style.filter = draft.dropShadow.map((dropShadow) => ({ dropShadow }))
  }

  const fontSize = (draft.text.fontSize as number | undefined) ?? 17
  if (draft.leading !== undefined) {
    draft.text.lineHeight =
      'points' in draft.leading
        ? draft.leading.points
        : // Without a font size class this scales NitroUI's default Text size of 17.
          Math.round(fontSize * draft.leading.multiplier * 1000) / 1000
  } else if (draft.sizeLineHeight !== undefined) {
    draft.text.lineHeight = draft.sizeLineHeight
  }
}
