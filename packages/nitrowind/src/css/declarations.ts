import type { Corner } from 'nitro-ui-renderer'
import { type PackedColor, parseColor } from '../color'
import { evaluateMathInString, hasMathFunction } from '../math'
import type { TokenBoxShadow, TokenDropShadow } from '../tokens/types'
import type { LayoutLength, ViewportSize } from '../types'
import { createDraft, type Draft, type UtilityConflict, type VariableResolver } from '../utilities'
import { hasVarCall } from '../variables'
import { parseCSSFontWeight, splitTopLevelCommas, splitTopLevelSpaces } from './values'

const MISSING_VIEWPORT = Symbol('missing-viewport')
type ParsedLength = LayoutLength | typeof MISSING_VIEWPORT | null

const ROOT_FONT_SIZE = 16
const LENGTH_RE = /^(-?\d*\.?\d+)(px|rem|em|pt|vw|vh|%)?$/i
const RATIO_RE = /^(\d*\.?\d+)\s*\/\s*(\d*\.?\d+)$/

function round(n: number): number {
  const rounded = Math.round(n * 1e4) / 1e4
  return rounded === 0 ? 0 : rounded
}

function parseLength(raw: string, viewport?: ViewportSize, allowPercent = true): ParsedLength {
  const match = LENGTH_RE.exec(raw.trim())
  if (!match) return null
  const amount = Number(match[1])
  if (!Number.isFinite(amount)) return null
  const unit = match[2]?.toLowerCase()
  switch (unit) {
    case '%':
      return allowPercent ? (`${round(amount)}%` as LayoutLength) : null
    case 'rem':
    case 'em':
      return round(amount * ROOT_FONT_SIZE)
    case 'vw':
      return viewport === undefined ? MISSING_VIEWPORT : round((amount / 100) * viewport.width)
    case 'vh':
      return viewport === undefined ? MISSING_VIEWPORT : round((amount / 100) * viewport.height)
    default:
      return round(amount)
  }
}

function parseMarginToken(
  raw: string,
  viewport?: ViewportSize,
): LayoutLength | 'auto' | typeof MISSING_VIEWPORT | null {
  if (raw.trim().toLowerCase() === 'auto') return 'auto'
  return parseLength(raw, viewport, true)
}

function parseNumber(raw: string): number | null {
  const trimmed = raw.trim()
  if (trimmed === '') return null
  const num = Number(trimmed)
  return Number.isFinite(num) ? num : null
}

function parseRatio(raw: string): number | null {
  const trimmed = raw.trim()
  const match = RATIO_RE.exec(trimmed)
  if (match) {
    const num = Number(match[1])
    const den = Number(match[2])
    if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0 || num <= 0 || den < 0) return null
    return num / den
  }
  const num = parseNumber(trimmed)
  return num !== null && num > 0 ? num : null
}

const FLEX_DIRECTIONS = new Set(['row', 'row-reverse', 'column', 'column-reverse'])
const FLEX_WRAPS = new Set(['nowrap', 'wrap', 'wrap-reverse'])
const JUSTIFY_CONTENT: Record<string, string> = {
  'flex-start': 'flex-start',
  start: 'flex-start',
  'flex-end': 'flex-end',
  end: 'flex-end',
  center: 'center',
  'space-between': 'space-between',
  'space-around': 'space-around',
  'space-evenly': 'space-evenly',
}
const ALIGN_ITEMS: Record<string, string> = {
  'flex-start': 'flex-start',
  start: 'flex-start',
  'flex-end': 'flex-end',
  end: 'flex-end',
  center: 'center',
  stretch: 'stretch',
  baseline: 'baseline',
}
const ALIGN_SELF: Record<string, string> = {
  auto: 'auto',
  ...ALIGN_ITEMS,
}
const POSITIONS = new Set(['static', 'relative', 'absolute'])
const OVERFLOWS: Record<string, string> = {
  visible: 'visible',
  hidden: 'hidden',
  clip: 'hidden',
  scroll: 'scroll',
}
const BORDER_STYLES = new Set(['solid', 'none', 'hidden'])
const TEXT_ALIGNS: Record<string, 'start' | 'center' | 'end' | 'justify'> = {
  left: 'start',
  start: 'start',
  center: 'center',
  right: 'end',
  end: 'end',
  justify: 'justify',
}
const GRADIENT_KEYWORDS: Record<string, [number, number, number, number]> = {
  'to top': [0.5, 1, 0.5, 0],
  'to right': [0, 0.5, 1, 0.5],
  'to bottom': [0.5, 0, 0.5, 1],
  'to left': [1, 0.5, 0, 0.5],
  'to top right': [0, 1, 1, 0],
  'to right top': [0, 1, 1, 0],
  'to bottom right': [0, 0, 1, 1],
  'to right bottom': [0, 0, 1, 1],
  'to bottom left': [1, 0, 0, 1],
  'to left bottom': [1, 0, 0, 1],
  'to top left': [1, 1, 0, 0],
  'to left top': [1, 1, 0, 0],
}
const ANGLE_RE = /^(-?\d*\.?\d+)(deg|rad|grad|turn)?$/i
const SUPPORTED_TRANSFORM_FNS = new Set([
  'translate',
  'translatex',
  'translatey',
  'translatez',
  'translate3d',
  'scale',
  'scalex',
  'scaley',
  'scalez',
  'scale3d',
  'rotate',
  'rotatez',
])

function parseAngleDegrees(raw: string, requireUnit = true): number | null {
  const match = ANGLE_RE.exec(raw.trim())
  if (!match) return null
  const amount = Number(match[1])
  if (!Number.isFinite(amount)) return null
  const unit = match[2]?.toLowerCase()
  if (!unit) {
    if (requireUnit && amount !== 0) return null
    return round(amount)
  }
  switch (unit) {
    case 'deg':
      return round(amount)
    case 'rad':
      return round((amount * 180) / Math.PI)
    case 'grad':
      return round(amount * 0.9)
    case 'turn':
      return round(amount * 360)
    default:
      return null
  }
}

function parseOpacityOrScale(raw: string): number | null {
  const trimmed = raw.trim()
  if (trimmed.endsWith('%')) {
    const n = parseNumber(trimmed.slice(0, -1))
    return n === null ? null : round(n / 100)
  }
  return parseNumber(trimmed)
}

function parseLinearGradient(value: string):
  | {
      type: 'linear-gradient'
      colors: PackedColor[]
      locations?: number[]
      start: { x: number; y: number }
      end: { x: number; y: number }
    }
  | 'unsupported'
  | 'invalid' {
  const trimmed = value.trim()
  const openIdx = trimmed.indexOf('(')
  if (openIdx === -1 || !trimmed.endsWith(')')) return 'unsupported'
  const fnName = trimmed.slice(0, openIdx).trim().toLowerCase()
  if (fnName !== 'linear-gradient') return 'unsupported'

  const inner = trimmed.slice(openIdx + 1, -1).trim()
  const args = splitTopLevelCommas(inner)
  if (args.length < 2) return 'invalid'

  let points: [number, number, number, number] = [0.5, 0, 0.5, 1]
  let stopStart = 0

  const firstNormalized = args[0]!.trim().toLowerCase().replace(/\s+/g, ' ')
  const kwPoints = GRADIENT_KEYWORDS[firstNormalized]
  if (kwPoints !== undefined) {
    points = kwPoints
    stopStart = 1
  } else {
    const angleDeg = parseAngleDegrees(firstNormalized, true)
    if (angleDeg !== null) {
      const radians = (angleDeg * Math.PI) / 180
      const dx = Math.sin(radians) / 2
      const dy = -Math.cos(radians) / 2
      points = [round(0.5 - dx), round(0.5 - dy), round(0.5 + dx), round(0.5 + dy)]
      stopStart = 1
    }
  }

  const stopArgs = args.slice(stopStart)
  if (stopArgs.length < 2) return 'invalid'

  const colors: PackedColor[] = []
  const rawLocations: (number | null)[] = []
  let hasAnyLocation = false

  for (const stop of stopArgs) {
    const tokens = splitTopLevelSpaces(stop)
    if (tokens.length === 0 || tokens.length > 2) return 'invalid'
    const color = parseColor(tokens[0]!)
    if (color === null) return 'invalid'
    colors.push(color)
    if (tokens.length === 2) {
      const posToken = tokens[1]!
      if (!posToken.endsWith('%')) return 'invalid'
      const pct = parseNumber(posToken.slice(0, -1))
      if (pct === null) return 'invalid'
      rawLocations.push(round(pct / 100))
      hasAnyLocation = true
    } else {
      rawLocations.push(null)
    }
  }

  let locations: number[] | undefined
  if (hasAnyLocation) {
    const filled = rawLocations.slice()
    if (filled[0] === null) filled[0] = 0
    if (filled[filled.length - 1] === null) filled[filled.length - 1] = 1
    let i = 0
    while (i < filled.length) {
      if (filled[i] !== null) {
        i++
        continue
      }
      const prevIdx = i - 1
      let nextIdx = i + 1
      while (nextIdx < filled.length && filled[nextIdx] === null) nextIdx++
      const startVal = filled[prevIdx]!
      const endVal = filled[nextIdx]!
      const span = nextIdx - prevIdx
      for (let k = 1; k < span; k++) {
        filled[prevIdx + k] = round(startVal + ((endVal - startVal) * k) / span)
      }
      i = nextIdx + 1
    }
    locations = filled as number[]
  }

  return {
    type: 'linear-gradient',
    colors,
    ...(locations !== undefined ? { locations } : {}),
    start: { x: points[0], y: points[1] },
    end: { x: points[2], y: points[3] },
  }
}

function parseBoxShadowLayer(raw: string, viewport?: ViewportSize): TokenBoxShadow | typeof MISSING_VIEWPORT | null {
  const parts = splitTopLevelSpaces(raw.trim())
  if (parts.length < 2) return null
  let isInset = false
  const lengths: number[] = []
  let color: PackedColor | null = null

  for (const part of parts) {
    if (part.toLowerCase() === 'inset') {
      isInset = true
      continue
    }
    const len = parseLength(part, viewport, false)
    if (len === MISSING_VIEWPORT) return MISSING_VIEWPORT
    if (typeof len === 'number') {
      lengths.push(len)
      continue
    }
    const parsedColor = parseColor(part)
    if (parsedColor !== null && color === null) {
      color = parsedColor
      continue
    }
    return null
  }

  if (lengths.length < 2 || lengths.length > 4) return null
  const [offsetX = 0, offsetY = 0, blurRadius = 0, spreadDistance = 0] = lengths
  return {
    offsetX,
    offsetY,
    blurRadius,
    spreadDistance,
    ...(isInset ? { inset: true } : {}),
    color: color ?? 0x00000040,
  }
}

function parseDropShadowFn(
  argsText: string,
  viewport?: ViewportSize,
): TokenDropShadow | typeof MISSING_VIEWPORT | null {
  const parts = splitTopLevelSpaces(argsText.trim())
  if (parts.length < 2) return null
  const lengths: number[] = []
  let color: PackedColor | null = null

  for (const part of parts) {
    const len = parseLength(part, viewport, false)
    if (len === MISSING_VIEWPORT) return MISSING_VIEWPORT
    if (typeof len === 'number') {
      lengths.push(len)
      continue
    }
    const parsedColor = parseColor(part)
    if (parsedColor !== null && color === null) {
      color = parsedColor
      continue
    }
    return null
  }

  if (lengths.length < 2 || lengths.length > 3) return null
  const [offsetX = 0, offsetY = 0, blur = 0] = lengths
  return {
    offsetX,
    offsetY,
    standardDeviation: round(blur / 2),
    color: color ?? 0x00000040,
  }
}

function parseFunctionCalls(raw: string): { name: string; args: string }[] | null {
  const calls: { name: string; args: string }[] = []
  const len = raw.length
  let i = 0
  while (i < len) {
    while (i < len && /\s/.test(raw[i]!)) i++
    if (i >= len) break
    const nameStart = i
    while (i < len && /[A-Za-z0-9_-]/.test(raw[i]!)) i++
    const name = raw.slice(nameStart, i).toLowerCase()
    if (!name || i >= len || raw[i] !== '(') return null
    let depth = 0
    const argStart = i + 1
    let closeIdx = -1
    for (; i < len; i++) {
      if (raw[i] === '(') depth++
      else if (raw[i] === ')') {
        depth--
        if (depth === 0) {
          closeIdx = i
          i++
          break
        }
      }
    }
    if (closeIdx === -1) return null
    calls.push({ name, args: raw.slice(argStart, closeIdx).trim() })
  }
  return calls.length > 0 ? calls : null
}

function cornerRadiusHandler(corner: Corner): RawHandler {
  return (value, draft, viewport) => {
    const len = parseLength(value, viewport, false)
    if (len === MISSING_VIEWPORT) return 'missing-viewport'
    if (typeof len !== 'number' || len < 0) return 'invalid'
    draft.style.cornerRadius = len
    draft.corners ??= new Set()
    draft.corners.add(corner)
    return 'applied'
  }
}

type RawApplyOutcome = 'applied' | 'missing-viewport' | 'invalid' | 'unsupported'

type RawHandler = (value: string, draft: Draft, viewport?: ViewportSize) => RawApplyOutcome

function applyBoxShorthand(
  parts: string[],
  draft: Draft,
  prefix: 'padding' | 'margin',
  allowAuto: boolean,
  viewport?: ViewportSize,
): RawApplyOutcome {
  if (parts.length < 1 || parts.length > 4) return 'invalid'
  const parsed: (LayoutLength | 'auto')[] = []
  for (const part of parts) {
    const len = allowAuto ? parseMarginToken(part, viewport) : parseLength(part, viewport, true)
    if (len === MISSING_VIEWPORT) return 'missing-viewport'
    if (len === null) return 'invalid'
    parsed.push(len)
  }
  const layout = draft.layout
  delete layout[prefix]
  delete layout[`${prefix}Horizontal`]
  delete layout[`${prefix}Vertical`]
  delete layout[`${prefix}Top`]
  delete layout[`${prefix}Right`]
  delete layout[`${prefix}Bottom`]
  delete layout[`${prefix}Left`]

  if (parsed.length === 1) {
    layout[prefix] = parsed[0]
  } else if (parsed.length === 2) {
    layout[`${prefix}Vertical`] = parsed[0]
    layout[`${prefix}Horizontal`] = parsed[1]
  } else if (parsed.length === 3) {
    layout[`${prefix}Top`] = parsed[0]
    layout[`${prefix}Horizontal`] = parsed[1]
    layout[`${prefix}Bottom`] = parsed[2]
  } else {
    layout[`${prefix}Top`] = parsed[0]
    layout[`${prefix}Right`] = parsed[1]
    layout[`${prefix}Bottom`] = parsed[2]
    layout[`${prefix}Left`] = parsed[3]
  }
  return 'applied'
}

function applyAxisShorthand(
  parts: string[],
  draft: Draft,
  prefix: 'padding' | 'margin',
  axis: 'inline' | 'block',
  allowAuto: boolean,
  viewport?: ViewportSize,
): RawApplyOutcome {
  if (parts.length < 1 || parts.length > 2) return 'invalid'
  const parsed: (LayoutLength | 'auto')[] = []
  for (const part of parts) {
    const len = allowAuto ? parseMarginToken(part, viewport) : parseLength(part, viewport, true)
    if (len === MISSING_VIEWPORT) return 'missing-viewport'
    if (len === null) return 'invalid'
    parsed.push(len)
  }
  const layout = draft.layout
  const axisKey = axis === 'inline' ? `${prefix}Horizontal` : `${prefix}Vertical`
  const firstEdge = axis === 'inline' ? `${prefix}Left` : `${prefix}Top`
  const secondEdge = axis === 'inline' ? `${prefix}Right` : `${prefix}Bottom`
  if (parsed.length === 1) {
    delete layout[firstEdge]
    delete layout[secondEdge]
    layout[axisKey] = parsed[0]
  } else {
    delete layout[axisKey]
    layout[firstEdge] = parsed[0]
    layout[secondEdge] = parsed[1]
  }
  return 'applied'
}

function layoutLengthHandler(key: string, allowAuto = false): RawHandler {
  return (value, draft, viewport) => {
    const len = allowAuto ? parseMarginToken(value, viewport) : parseLength(value, viewport, true)
    if (len === MISSING_VIEWPORT) return 'missing-viewport'
    if (len === null) return 'invalid'
    draft.layout[key] = len
    return 'applied'
  }
}

const RAW_HANDLERS: Record<string, RawHandler> = {
  // Layout — spacing
  padding: (value, draft, viewport) => applyBoxShorthand(splitTopLevelSpaces(value), draft, 'padding', false, viewport),
  'padding-top': layoutLengthHandler('paddingTop'),
  'padding-right': layoutLengthHandler('paddingRight'),
  'padding-bottom': layoutLengthHandler('paddingBottom'),
  'padding-left': layoutLengthHandler('paddingLeft'),
  'padding-inline': (value, draft, viewport) =>
    applyAxisShorthand(splitTopLevelSpaces(value), draft, 'padding', 'inline', false, viewport),
  'padding-block': (value, draft, viewport) =>
    applyAxisShorthand(splitTopLevelSpaces(value), draft, 'padding', 'block', false, viewport),

  margin: (value, draft, viewport) => applyBoxShorthand(splitTopLevelSpaces(value), draft, 'margin', true, viewport),
  'margin-top': layoutLengthHandler('marginTop', true),
  'margin-right': layoutLengthHandler('marginRight', true),
  'margin-bottom': layoutLengthHandler('marginBottom', true),
  'margin-left': layoutLengthHandler('marginLeft', true),
  'margin-inline': (value, draft, viewport) =>
    applyAxisShorthand(splitTopLevelSpaces(value), draft, 'margin', 'inline', true, viewport),
  'margin-block': (value, draft, viewport) =>
    applyAxisShorthand(splitTopLevelSpaces(value), draft, 'margin', 'block', true, viewport),

  // Layout — sizing
  width: layoutLengthHandler('width'),
  height: layoutLengthHandler('height'),
  'min-width': layoutLengthHandler('minWidth'),
  'max-width': layoutLengthHandler('maxWidth'),
  'min-height': layoutLengthHandler('minHeight'),
  'max-height': layoutLengthHandler('maxHeight'),
  'aspect-ratio': (value, draft) => {
    const ratio = parseRatio(value)
    if (ratio === null) return 'invalid'
    draft.layout.aspectRatio = ratio
    return 'applied'
  },

  // Layout — flexbox & alignment
  display: (value) => (value.trim().toLowerCase() === 'flex' ? 'applied' : 'unsupported'),
  flex: (value, draft) => {
    const lower = value.trim().toLowerCase()
    if (lower === 'auto') {
      delete draft.layout.flex
      draft.layout.flexGrow = 1
      draft.layout.flexShrink = 1
      return 'applied'
    }
    if (lower === 'initial') {
      delete draft.layout.flex
      draft.layout.flexGrow = 0
      draft.layout.flexShrink = 1
      return 'applied'
    }
    if (lower === 'none') {
      delete draft.layout.flex
      draft.layout.flexGrow = 0
      draft.layout.flexShrink = 0
      return 'applied'
    }
    const parts = splitTopLevelSpaces(lower)
    if (parts.length === 1) {
      const n = parseNumber(parts[0]!)
      if (n === null) return 'invalid'
      delete draft.layout.flexGrow
      delete draft.layout.flexShrink
      draft.layout.flex = n
      return 'applied'
    }
    if (parts.length === 2) {
      const grow = parseNumber(parts[0]!)
      const shrink = parseNumber(parts[1]!)
      if (grow === null || shrink === null) return 'invalid'
      delete draft.layout.flex
      draft.layout.flexGrow = grow
      draft.layout.flexShrink = shrink
      return 'applied'
    }
    if (parts.length === 3) {
      const grow = parseNumber(parts[0]!)
      const shrink = parseNumber(parts[1]!)
      const basis = parts[2]!
      if (grow === null || shrink === null) return 'invalid'
      if (grow > 0 && shrink === 1 && (basis === '0' || basis === '0%' || basis === '0px')) {
        delete draft.layout.flexGrow
        delete draft.layout.flexShrink
        draft.layout.flex = grow
        return 'applied'
      }
      if (basis === 'auto') {
        delete draft.layout.flex
        draft.layout.flexGrow = grow
        draft.layout.flexShrink = shrink
        return 'applied'
      }
      return 'unsupported'
    }
    return 'invalid'
  },
  'flex-direction': (value, draft) => {
    const lower = value.trim().toLowerCase()
    if (!FLEX_DIRECTIONS.has(lower)) return 'invalid'
    draft.layout.flexDirection = lower
    return 'applied'
  },
  'flex-wrap': (value, draft) => {
    const lower = value.trim().toLowerCase()
    if (!FLEX_WRAPS.has(lower)) return 'invalid'
    draft.layout.flexWrap = lower
    return 'applied'
  },
  'flex-grow': (value, draft) => {
    const n = parseNumber(value)
    if (n === null || n < 0) return 'invalid'
    draft.layout.flexGrow = n
    return 'applied'
  },
  'flex-shrink': (value, draft) => {
    const n = parseNumber(value)
    if (n === null || n < 0) return 'invalid'
    draft.layout.flexShrink = n
    return 'applied'
  },
  'justify-content': (value, draft) => {
    const mapped = JUSTIFY_CONTENT[value.trim().toLowerCase()]
    if (mapped === undefined) return 'invalid'
    draft.layout.justifyContent = mapped
    return 'applied'
  },
  'align-items': (value, draft) => {
    const mapped = ALIGN_ITEMS[value.trim().toLowerCase()]
    if (mapped === undefined) return 'invalid'
    draft.layout.alignItems = mapped
    return 'applied'
  },
  'align-self': (value, draft) => {
    const mapped = ALIGN_SELF[value.trim().toLowerCase()]
    if (mapped === undefined) return 'invalid'
    draft.layout.alignSelf = mapped
    return 'applied'
  },

  // Layout — gap
  gap: (value, draft, viewport) => {
    const parts = splitTopLevelSpaces(value)
    if (parts.length === 1) {
      const len = parseLength(parts[0]!, viewport, true)
      if (len === MISSING_VIEWPORT) return 'missing-viewport'
      if (len === null) return 'invalid'
      delete draft.layout.rowGap
      delete draft.layout.columnGap
      draft.layout.gap = len
      return 'applied'
    }
    if (parts.length === 2) {
      const row = parseLength(parts[0]!, viewport, true)
      const col = parseLength(parts[1]!, viewport, true)
      if (row === MISSING_VIEWPORT || col === MISSING_VIEWPORT) return 'missing-viewport'
      if (row === null || col === null) return 'invalid'
      delete draft.layout.gap
      draft.layout.rowGap = row
      draft.layout.columnGap = col
      return 'applied'
    }
    return 'invalid'
  },
  'row-gap': layoutLengthHandler('rowGap'),
  'column-gap': layoutLengthHandler('columnGap'),

  // Layout — positioning, overflow, border
  position: (value, draft) => {
    const lower = value.trim().toLowerCase()
    if (!POSITIONS.has(lower)) return 'unsupported'
    draft.layout.position = lower
    return 'applied'
  },
  inset: (value, draft, viewport) => {
    const parts = splitTopLevelSpaces(value)
    if (parts.length < 1 || parts.length > 4) return 'invalid'
    const parsed: LayoutLength[] = []
    for (const part of parts) {
      const len = parseLength(part, viewport, true)
      if (len === MISSING_VIEWPORT) return 'missing-viewport'
      if (len === null) return 'invalid'
      parsed.push(len)
    }
    if (parsed.length === 1) {
      draft.layout.top = parsed[0]
      draft.layout.right = parsed[0]
      draft.layout.bottom = parsed[0]
      draft.layout.left = parsed[0]
    } else if (parsed.length === 2) {
      draft.layout.top = parsed[0]
      draft.layout.bottom = parsed[0]
      draft.layout.left = parsed[1]
      draft.layout.right = parsed[1]
    } else if (parsed.length === 3) {
      draft.layout.top = parsed[0]
      draft.layout.left = parsed[1]
      draft.layout.right = parsed[1]
      draft.layout.bottom = parsed[2]
    } else {
      draft.layout.top = parsed[0]
      draft.layout.right = parsed[1]
      draft.layout.bottom = parsed[2]
      draft.layout.left = parsed[3]
    }
    return 'applied'
  },
  top: layoutLengthHandler('top'),
  right: layoutLengthHandler('right'),
  bottom: layoutLengthHandler('bottom'),
  left: layoutLengthHandler('left'),
  overflow: (value, draft) => {
    const mapped = OVERFLOWS[value.trim().toLowerCase()]
    if (mapped === undefined) return 'unsupported'
    draft.layout.overflow = mapped
    return 'applied'
  },
  'border-width': (value, draft, viewport) => {
    const len = parseLength(value, viewport, false)
    if (len === MISSING_VIEWPORT) return 'missing-viewport'
    if (typeof len !== 'number' || len < 0) return 'invalid'
    draft.layout.borderWidth = len
    return 'applied'
  },
  border: (value, draft, viewport) => {
    const trimmed = value.trim()
    const lower = trimmed.toLowerCase()
    if (lower === 'none' || lower === '0') {
      draft.layout.borderWidth = 0
      return 'applied'
    }
    const parts = splitTopLevelSpaces(trimmed)
    if (parts.length === 0 || parts.length > 3) return 'invalid'
    let width: number | undefined
    let color: number | undefined
    let style: string | undefined
    for (const part of parts) {
      const partLower = part.toLowerCase()
      if (style === undefined && BORDER_STYLES.has(partLower)) {
        style = partLower
        continue
      }
      if (width === undefined) {
        const len = parseLength(part, viewport, false)
        if (len === MISSING_VIEWPORT) return 'missing-viewport'
        if (typeof len === 'number' && len >= 0) {
          width = len
          continue
        }
      }
      if (color === undefined) {
        const parsedColor = parseColor(part)
        if (parsedColor !== null) {
          color = parsedColor
          continue
        }
      }
      return 'unsupported'
    }
    if (style === 'none' || style === 'hidden') {
      draft.layout.borderWidth = 0
    } else if (width !== undefined) {
      draft.layout.borderWidth = width
    }
    if (color !== undefined) {
      draft.style.borderColor = color
    }
    return width !== undefined || color !== undefined || style !== undefined ? 'applied' : 'invalid'
  },

  // Style — backgrounds, borders, opacity, corners, shadows, filters, transforms
  'background-color': (value, draft) => {
    const color = parseColor(value)
    if (color === null) return 'invalid'
    delete draft.gradient
    draft.style.background = color
    return 'applied'
  },
  'background-image': (value, draft) => {
    const trimmed = value.trim()
    if (trimmed.toLowerCase() === 'none') {
      delete draft.gradient
      delete draft.style.background
      return 'applied'
    }
    const gradient = parseLinearGradient(trimmed)
    if (gradient === 'unsupported' || gradient === 'invalid') return gradient
    delete draft.gradient
    draft.style.background = gradient
    return 'applied'
  },
  'border-color': (value, draft) => {
    const color = parseColor(value)
    if (color === null) return 'invalid'
    draft.style.borderColor = color
    return 'applied'
  },
  opacity: (value, draft) => {
    const op = parseOpacityOrScale(value)
    if (op === null || op < 0 || op > 1) return 'invalid'
    draft.style.opacity = op
    return 'applied'
  },
  'border-radius': (value, draft, viewport) => {
    const parts = splitTopLevelSpaces(value)
    if (parts.length < 1 || parts.length > 4) return 'invalid'
    const nums: number[] = []
    for (const part of parts) {
      const len = parseLength(part, viewport, false)
      if (len === MISSING_VIEWPORT) return 'missing-viewport'
      if (typeof len !== 'number' || len < 0) return 'invalid'
      nums.push(len)
    }
    const [a = 0, b = a, c = a, d = b] = nums
    if (a === b && b === c && c === d) {
      draft.style.cornerRadius = a
      draft.corners = undefined
      delete draft.style.maskedCorners
      return 'applied'
    }
    const cornerValues: [Corner, number][] = [
      ['topLeft', a],
      ['topRight', b],
      ['bottomRight', c],
      ['bottomLeft', d],
    ]
    let radius: number | undefined
    const masked = new Set<Corner>()
    for (const [corner, val] of cornerValues) {
      if (val === 0) continue
      if (radius === undefined) radius = val
      else if (radius !== val) return 'unsupported'
      masked.add(corner)
    }
    draft.style.cornerRadius = radius ?? 0
    draft.corners = masked.size > 0 ? masked : undefined
    if (masked.size === 0) delete draft.style.maskedCorners
    return 'applied'
  },
  'border-top-left-radius': cornerRadiusHandler('topLeft'),
  'border-top-right-radius': cornerRadiusHandler('topRight'),
  'border-bottom-left-radius': cornerRadiusHandler('bottomLeft'),
  'border-bottom-right-radius': cornerRadiusHandler('bottomRight'),
  'box-shadow': (value, draft, viewport) => {
    const trimmed = value.trim()
    if (trimmed.toLowerCase() === 'none') {
      draft.shadow = []
      draft.insetShadow = undefined
      draft.shadowColor = undefined
      draft.insetShadowColor = undefined
      return 'applied'
    }
    const rawLayers = splitTopLevelCommas(trimmed)
    if (rawLayers.length === 0) return 'invalid'
    const layers: TokenBoxShadow[] = []
    for (const rawLayer of rawLayers) {
      const parsed = parseBoxShadowLayer(rawLayer, viewport)
      if (parsed === MISSING_VIEWPORT) return 'missing-viewport'
      if (parsed === null) return 'invalid'
      layers.push(parsed)
    }
    draft.shadow = layers
    draft.insetShadow = undefined
    draft.shadowColor = undefined
    draft.insetShadowColor = undefined
    return 'applied'
  },
  filter: (value, draft, viewport) => {
    const trimmed = value.trim()
    if (trimmed.toLowerCase() === 'none') {
      draft.dropShadow = []
      return 'applied'
    }
    const calls = parseFunctionCalls(trimmed)
    if (calls === null) return 'invalid'
    const shadows: TokenDropShadow[] = []
    for (const call of calls) {
      if (call.name !== 'drop-shadow') return 'unsupported'
      const parsed = parseDropShadowFn(call.args, viewport)
      if (parsed === MISSING_VIEWPORT) return 'missing-viewport'
      if (parsed === null) return 'invalid'
      shadows.push(parsed)
    }
    draft.dropShadow = shadows
    return 'applied'
  },
  transform: (value, draft, viewport) => {
    const trimmed = value.trim()
    if (trimmed.toLowerCase() === 'none') {
      delete draft.style.translateX
      delete draft.style.translateY
      delete draft.style.translateZ
      delete draft.style.scale
      delete draft.style.scaleX
      delete draft.style.scaleY
      delete draft.style.scaleZ
      delete draft.style.rotate
      return 'applied'
    }
    const calls = parseFunctionCalls(trimmed)
    if (calls === null) return 'invalid'
    const updates: Record<string, number> = {}
    const clears = new Set<string>()
    for (const call of calls) {
      if (!SUPPORTED_TRANSFORM_FNS.has(call.name)) return 'unsupported'
      const args = splitTopLevelCommas(call.args)
      switch (call.name) {
        case 'translate': {
          if (args.length < 1 || args.length > 2) return 'invalid'
          const x = parseLength(args[0]!, viewport, false)
          if (x === MISSING_VIEWPORT) return 'missing-viewport'
          if (typeof x !== 'number') return 'unsupported'
          updates.translateX = x
          if (args.length === 2) {
            const y = parseLength(args[1]!, viewport, false)
            if (y === MISSING_VIEWPORT) return 'missing-viewport'
            if (typeof y !== 'number') return 'unsupported'
            updates.translateY = y
          }
          break
        }
        case 'translatex':
        case 'translatey':
        case 'translatez': {
          if (args.length !== 1) return 'invalid'
          const len = parseLength(args[0]!, viewport, false)
          if (len === MISSING_VIEWPORT) return 'missing-viewport'
          if (typeof len !== 'number') return 'unsupported'
          const key =
            call.name === 'translatex' ? 'translateX' : call.name === 'translatey' ? 'translateY' : 'translateZ'
          updates[key] = len
          break
        }
        case 'translate3d': {
          if (args.length !== 3) return 'invalid'
          const x = parseLength(args[0]!, viewport, false)
          const y = parseLength(args[1]!, viewport, false)
          const z = parseLength(args[2]!, viewport, false)
          if (x === MISSING_VIEWPORT || y === MISSING_VIEWPORT || z === MISSING_VIEWPORT) return 'missing-viewport'
          if (typeof x !== 'number' || typeof y !== 'number' || typeof z !== 'number') return 'unsupported'
          updates.translateX = x
          updates.translateY = y
          updates.translateZ = z
          break
        }
        case 'scale': {
          if (args.length === 1) {
            const s = parseOpacityOrScale(args[0]!)
            if (s === null) return 'invalid'
            clears.add('scaleX')
            clears.add('scaleY')
            clears.add('scaleZ')
            delete updates.scaleX
            delete updates.scaleY
            delete updates.scaleZ
            updates.scale = s
          } else if (args.length === 2) {
            const sx = parseOpacityOrScale(args[0]!)
            const sy = parseOpacityOrScale(args[1]!)
            if (sx === null || sy === null) return 'invalid'
            clears.add('scale')
            delete updates.scale
            updates.scaleX = sx
            updates.scaleY = sy
          } else {
            return 'invalid'
          }
          break
        }
        case 'scalex':
        case 'scaley':
        case 'scalez': {
          if (args.length !== 1) return 'invalid'
          const s = parseOpacityOrScale(args[0]!)
          if (s === null) return 'invalid'
          const key = call.name === 'scalex' ? 'scaleX' : call.name === 'scaley' ? 'scaleY' : 'scaleZ'
          updates[key] = s
          break
        }
        case 'scale3d': {
          if (args.length !== 3) return 'invalid'
          const sx = parseOpacityOrScale(args[0]!)
          const sy = parseOpacityOrScale(args[1]!)
          const sz = parseOpacityOrScale(args[2]!)
          if (sx === null || sy === null || sz === null) return 'invalid'
          clears.add('scale')
          delete updates.scale
          updates.scaleX = sx
          updates.scaleY = sy
          updates.scaleZ = sz
          break
        }
        case 'rotate':
        case 'rotatez': {
          if (args.length !== 1) return 'invalid'
          const deg = parseAngleDegrees(args[0]!, true)
          if (deg === null) return 'invalid'
          updates.rotate = deg
          break
        }
      }
    }
    for (const key of clears) delete draft.style[key]
    Object.assign(draft.style, updates)
    return 'applied'
  },

  // Text
  color: (value, draft) => {
    const color = parseColor(value)
    if (color === null) return 'invalid'
    draft.text.color = color
    return 'applied'
  },
  'font-size': (value, draft, viewport) => {
    const len = parseLength(value, viewport, false)
    if (len === MISSING_VIEWPORT) return 'missing-viewport'
    if (typeof len !== 'number' || len < 0) return 'invalid'
    draft.text.fontSize = len
    delete draft.sizeLineHeight
    return 'applied'
  },
  'font-weight': (value, draft) => {
    const weight = parseCSSFontWeight(value)
    if (weight === null) return 'invalid'
    draft.text.fontWeight = weight
    return 'applied'
  },
  'line-height': (value, draft, viewport) => {
    const trimmed = value.trim()
    if (trimmed.toLowerCase() === 'normal') {
      delete draft.leading
      delete draft.sizeLineHeight
      delete draft.text.lineHeight
      return 'applied'
    }
    const len = parseLength(trimmed, viewport, false)
    if (len === MISSING_VIEWPORT) return 'missing-viewport'
    if (typeof len !== 'number' || len < 0) return 'invalid'
    // Unitless number is a multiplier, explicit unit is points.
    draft.leading = /\d$/.test(trimmed) ? { multiplier: len } : { points: len }
    return 'applied'
  },
  'text-align': (value, draft) => {
    const mapped = TEXT_ALIGNS[value.trim().toLowerCase()]
    if (mapped === undefined) return 'invalid'
    draft.text.textAlign = mapped
    return 'applied'
  },
}

export function isSupportedRawProperty(property: string): boolean {
  return Object.prototype.hasOwnProperty.call(RAW_HANDLERS, property.toLowerCase())
}

const RAW_CONFLICTS: Record<string, UtilityConflict> = {
  padding: { group: 'p', overrides: ['px', 'py', 'pt', 'pr', 'pb', 'pl'] },
  'padding-inline': { group: 'px', overrides: ['pl', 'pr'] },
  'padding-block': { group: 'py', overrides: ['pt', 'pb'] },
  'padding-top': { group: 'pt' },
  'padding-right': { group: 'pr' },
  'padding-bottom': { group: 'pb' },
  'padding-left': { group: 'pl' },
  margin: { group: 'm', overrides: ['mx', 'my', 'mt', 'mr', 'mb', 'ml'] },
  'margin-inline': { group: 'mx', overrides: ['ml', 'mr'] },
  'margin-block': { group: 'my', overrides: ['mt', 'mb'] },
  'margin-top': { group: 'mt' },
  'margin-right': { group: 'mr' },
  'margin-bottom': { group: 'mb' },
  'margin-left': { group: 'ml' },
  width: { group: 'w' },
  height: { group: 'h' },
  'min-width': { group: 'min-w' },
  'max-width': { group: 'max-w' },
  'min-height': { group: 'min-h' },
  'max-height': { group: 'max-h' },
  'aspect-ratio': { group: 'aspect' },
  flex: { group: 'flex', overrides: ['flex-grow', 'flex-shrink'] },
  'flex-direction': { group: 'flex-direction' },
  'flex-wrap': { group: 'flex-wrap' },
  'flex-grow': { group: 'flex-grow' },
  'flex-shrink': { group: 'flex-shrink' },
  'justify-content': { group: 'justify-content' },
  'align-items': { group: 'align-items' },
  'align-self': { group: 'align-self' },
  gap: { group: 'gap', overrides: ['gap-x', 'gap-y'] },
  'row-gap': { group: 'gap-y' },
  'column-gap': { group: 'gap-x' },
  position: { group: 'position' },
  inset: { group: 'inset', overrides: ['inset-x', 'inset-y', 'top', 'right', 'bottom', 'left'] },
  top: { group: 'top' },
  right: { group: 'right' },
  bottom: { group: 'bottom' },
  left: { group: 'left' },
  overflow: { group: 'overflow' },
  'border-width': { group: 'border-width' },
  'background-color': { group: 'bg-color', overrides: ['bg-gradient', 'from', 'via', 'to'] },
  'background-image': { group: 'bg-gradient', overrides: ['bg-color', 'from', 'via', 'to'] },
  'border-color': { group: 'border-color' },
  opacity: { group: 'opacity' },
  'border-radius': {
    group: 'rounded',
    overrides: [
      'rounded-t',
      'rounded-b',
      'rounded-l',
      'rounded-r',
      'rounded-s',
      'rounded-e',
      'rounded-tl',
      'rounded-tr',
      'rounded-bl',
      'rounded-br',
      'rounded-ss',
      'rounded-se',
      'rounded-es',
      'rounded-ee',
    ],
  },
  'border-top-left-radius': { group: 'rounded-tl' },
  'border-top-right-radius': { group: 'rounded-tr' },
  'border-bottom-left-radius': { group: 'rounded-bl' },
  'border-bottom-right-radius': { group: 'rounded-br' },
  'box-shadow': { group: 'shadow', overrides: ['inset-shadow', 'shadow-color', 'inset-shadow-color'] },
  filter: { group: 'drop-shadow' },
  color: { group: 'text-color' },
  'font-size': { group: 'font-size' },
  'font-weight': { group: 'font-weight' },
  'line-height': { group: 'leading' },
  'text-align': { group: 'text-align' },
}

/** Classifies a raw CSS declaration into its `cn()` conflict group, or `null` for multi-group shorthands like `border`/`transform`. */
export function classifyRawDeclaration(property: string): UtilityConflict | null {
  return RAW_CONFLICTS[property.toLowerCase()] ?? null
}

const VALIDATION_VIEWPORT: ViewportSize = { width: 1000, height: 1000 }

export function validateRawDeclaration(
  property: string,
  value: string,
): { readonly ok: true; readonly noop?: boolean } | { readonly ok: false; readonly reason: string } {
  const prop = property.toLowerCase()
  const handler = RAW_HANDLERS[prop]
  if (handler === undefined) {
    return { ok: false, reason: `Unsupported CSS property "${property}"` }
  }
  const trimmed = value.trim()
  if (trimmed.length === 0) {
    return { ok: false, reason: `Empty value for CSS property "${property}"` }
  }
  if (prop === 'display') {
    if (trimmed.toLowerCase() === 'flex') return { ok: true, noop: true }
    return { ok: false, reason: `Unsupported CSS declaration "${property}: ${trimmed}"` }
  }
  if (hasVarCall(trimmed)) {
    if (prop === 'background-image') {
      const lower = trimmed.toLowerCase()
      if (!lower.startsWith('linear-gradient(') && !lower.startsWith('var(')) {
        return { ok: false, reason: `Unsupported CSS declaration "${property}: ${trimmed}"` }
      }
    } else if (prop === 'filter') {
      const calls = parseFunctionCalls(trimmed)
      if (calls !== null && calls.some((c) => c.name !== 'drop-shadow' && c.name !== 'var')) {
        return { ok: false, reason: `Unsupported CSS declaration "${property}: ${trimmed}"` }
      }
    } else if (prop === 'transform') {
      const calls = parseFunctionCalls(trimmed)
      if (calls !== null && calls.some((c) => !SUPPORTED_TRANSFORM_FNS.has(c.name) && c.name !== 'var')) {
        return { ok: false, reason: `Unsupported CSS declaration "${property}: ${trimmed}"` }
      }
    }
    return { ok: true }
  }
  let evaluated = trimmed
  if (hasMathFunction(trimmed)) {
    const mathResult = evaluateMathInString(trimmed, VALIDATION_VIEWPORT)
    if (!mathResult.ok) {
      return { ok: false, reason: `Invalid CSS math in "${property}: ${trimmed}": ${mathResult.message}` }
    }
    evaluated = mathResult.value
  }
  const outcome = handler(evaluated, createDraft(), VALIDATION_VIEWPORT)
  if (outcome === 'applied') return { ok: true }
  if (outcome === 'unsupported') {
    return { ok: false, reason: `Unsupported CSS declaration "${property}: ${trimmed}"` }
  }
  return { ok: false, reason: `Invalid value "${trimmed}" for CSS property "${property}"` }
}

/**
 * Applies a raw CSS declaration to `draft`, expanding any `var()` and `calc()`/`min()`/`max()`/`clamp()`
 * expressions dynamically against `vars` and `viewport`.
 */
export function applyRawDeclaration(
  property: string,
  rawValue: string,
  draft: Draft,
  vars?: VariableResolver,
  viewport?: ViewportSize,
): boolean {
  const prop = property.toLowerCase()
  const handler = RAW_HANDLERS[prop]
  if (handler === undefined) return false

  let resolvedValue = rawValue
  let fromVar = false
  let firstVar: string | undefined

  if (hasVarCall(rawValue) || hasMathFunction(rawValue)) {
    if (vars !== undefined) {
      const expanded = vars.expand(rawValue)
      if (vars.isMissingViewport?.()) return true
      if (expanded === null) return false
      resolvedValue = expanded.value
      fromVar = expanded.variables.length > 0
      firstVar = expanded.variables[0]
    } else if (hasVarCall(rawValue)) {
      return false
    } else {
      const mathResult = evaluateMathInString(rawValue, viewport)
      if (!mathResult.ok) {
        return mathResult.reason === 'missing-viewport'
      }
      resolvedValue = mathResult.value
    }
  }

  const outcome = handler(resolvedValue, draft, viewport)
  if (outcome === 'applied' || outcome === 'missing-viewport') return true
  if (fromVar) {
    vars?.reportError({
      kind: 'invalid',
      variable: firstVar,
      value: resolvedValue,
      expected: prop,
    })
  }
  return false
}
