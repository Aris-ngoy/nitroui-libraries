/**
 * The table of Tailwind utilities NitroWind understands, and how each one maps
 * onto NitroUI's `layout`, `style` and `Text` props.
 */
import type { Corner } from 'nitro-ui-renderer'
import { multiplyAlpha, parseColor, withAlpha, type PackedColor } from './color'
import type { NitroFontWeight, TokenBoxShadow, TokenDropShadow, Tokens } from './tokens/types'
import type { LayoutLength } from './types'
import { extractVariableNames, hasCalc, hasVarCall, parseDynamicValue, type TypeHint } from './variables'

type Bag = Record<string, unknown>

export interface VariableError {
  readonly kind: 'missing' | 'cycle' | 'calc' | 'invalid'
  readonly variable?: string
  readonly value?: string
  readonly expected?: string
}

export interface VariableResolver {
  expand(expr: string): { readonly value: string; readonly variables: readonly string[] } | null
  /**
   * Looks up a single CSS variable by name if it is currently defined.
   * Returns `null` without reporting an error when the variable does not exist;
   * reports cycle/calc errors if it exists and fails to expand.
   */
  tryVariable(name: string): { readonly value: string; readonly variables: readonly string[] } | null
  reportError(error: VariableError): void
  hasError(): boolean
}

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

type Handler = (value: string, draft: Draft, tokens: Tokens, negative: boolean, vars?: VariableResolver) => boolean

// ---------------------------------------------------------------------------
// Values

interface ResolvedDynamic {
  readonly raw: string
  readonly hint: TypeHint | null
  readonly isVar: boolean
  readonly variable?: string
}

/** Resolves `(--x)`, `(color:--x)`, `(length:--x)`, `[var(--x)]`, or `[...]` values. */
function resolveDynamic(value: string, vars?: VariableResolver): ResolvedDynamic | null {
  const parsed = parseDynamicValue(value)
  if (parsed === null) return null
  if (vars !== undefined) {
    if (parsed.isVar || hasCalc(parsed.expr)) {
      const expanded = vars.expand(parsed.expr)
      if (expanded === null) return null
      return {
        raw: expanded.value,
        hint: parsed.hint,
        isVar: parsed.isVar,
        variable: expanded.variables[0],
      }
    }
  } else if (parsed.isVar) {
    return null
  }
  return { raw: parsed.expr, hint: parsed.hint, isVar: false }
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

/** Resolves a spacing-scale value: `4`, `px`, `full`, `1/2`, `[13px]`, `(--space)`, `md`. */
function spacingValue(
  value: string,
  tokens: Tokens,
  negative: boolean,
  options: SpacingOptions = {},
  vars?: VariableResolver,
): LayoutLength | null {
  const dyn = resolveDynamic(value, vars)
  if (vars?.hasError()) return null
  if (dyn !== null) {
    if (dyn.hint === 'color') return null
    const length = parseLength(dyn.raw)
    if (length === null) {
      if (dyn.isVar) vars?.reportError({ kind: 'invalid', variable: dyn.variable, value: dyn.raw, expected: 'length' })
      return null
    }
    return negate(length, negative)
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

/** Splits `red-500/50` into the color and its opacity modifier, ignoring `/` inside brackets or parentheses. */
function splitModifier(value: string): [string, string | undefined] {
  let bracketDepth = 0
  let parenDepth = 0
  for (let i = value.length - 1; i >= 0; i--) {
    const char = value[i]
    if (char === ']') bracketDepth++
    else if (char === '[') bracketDepth--
    else if (char === ')') parenDepth++
    else if (char === '(') parenDepth--
    else if (char === '/' && bracketDepth === 0 && parenDepth === 0) {
      return [value.slice(0, i), value.slice(i + 1)]
    }
  }
  return [value, undefined]
}

function parseAlpha(modifier: string, vars?: VariableResolver): number | null {
  const dyn = resolveDynamic(modifier, vars)
  if (vars?.hasError()) return null
  if (dyn !== null) {
    const raw = dyn.raw.trim()
    const value = raw.endsWith('%') ? Number(raw.slice(0, -1)) / 100 : Number(raw)
    if (raw === '' || !Number.isFinite(value)) {
      if (dyn.isVar) vars?.reportError({ kind: 'invalid', variable: dyn.variable, value: dyn.raw, expected: 'opacity' })
      return null
    }
    return value
  }
  return isNumeric(modifier) ? Number(modifier) / 100 : null
}

interface ColorValue {
  color: PackedColor
  explicitAlpha: boolean
}

function own<T>(record: Record<string, T>, key: string): T | undefined {
  return Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined
}

function isValidTokenSuffix(suffix: string): boolean {
  return suffix.length > 0 && !/[\s,()[\]/]/.test(suffix)
}

const NITRO_FONT_WEIGHTS = new Set<NitroFontWeight>(['regular', 'medium', 'semibold', 'bold'])

function parseFontWeightValue(raw: string, tokens: Tokens): NitroFontWeight | number | null {
  const trimmed = raw.trim()
  if (NITRO_FONT_WEIGHTS.has(trimmed as NitroFontWeight)) return trimmed as NitroFontWeight
  const mapped = own(tokens.fontWeight, trimmed)
  if (mapped !== undefined && !hasVarCall(mapped)) return mapped as NitroFontWeight
  if (/^[1-9]00$/.test(trimmed)) return Number(trimmed)
  return null
}

function parseLeadingRaw(raw: string): Leading | null {
  const trimmed = raw.trim()
  const length = parseLength(trimmed)
  // A unitless value is a multiplier, as in CSS: `leading-[1.3]` or `--leading-copy: 1.5`.
  if (typeof length === 'number') return /\d$/.test(trimmed) ? { multiplier: length } : { points: length }
  return null
}

/** Resolves `red-500`, `red-500/50`, `[#ff0]`, `(--brand)/(--o)`, `[rgb(0_0_0)]/25`, `brand`. */
function colorValue(value: string, tokens: Tokens, vars?: VariableResolver): ColorValue | null {
  const [base, modifier] = splitModifier(value)
  const dyn = resolveDynamic(base, vars)
  if (vars?.hasError()) return null
  let color: PackedColor | null | undefined
  if (dyn !== null) {
    if (dyn.hint === 'length') return null
    color = parseColor(dyn.raw)
    if (color === null && dyn.isVar) {
      vars?.reportError({ kind: 'invalid', variable: dyn.variable, value: dyn.raw, expected: 'color' })
      return null
    }
  } else {
    const token = own(tokens.colors, base)
    if (token !== undefined) {
      if (typeof token === 'number') {
        color = token
      } else {
        const expanded = vars?.expand(token)
        if (!expanded) return null
        color = parseColor(expanded.value)
        if (color === null) {
          vars?.reportError({ kind: 'invalid', variable: expanded.variables[0], value: expanded.value, expected: 'color' })
          return null
        }
      }
    } else if (isValidTokenSuffix(base)) {
      const varName = `--color-${base}`
      const ns = vars?.tryVariable(varName)
      if (vars?.hasError()) return null
      if (ns) {
        color = parseColor(ns.value)
        if (color === null) {
          vars?.reportError({ kind: 'invalid', variable: ns.variables[0] ?? varName, value: ns.value, expected: 'color' })
          return null
        }
      }
    }
  }
  if (color == null) return null
  if (modifier === undefined) return { color, explicitAlpha: false }
  const alpha = parseAlpha(modifier, vars)
  if (alpha === null) return null
  return { color: multiplyAlpha(color, alpha), explicitAlpha: true }
}

function numberValue(value: string, vars?: VariableResolver): number | null {
  const dyn = resolveDynamic(value, vars)
  if (vars?.hasError()) return null
  if (dyn !== null) {
    const raw = dyn.raw.trim()
    const number = Number(raw.replace(/deg$/, ''))
    if (raw === '' || !Number.isFinite(number)) {
      if (dyn.isVar) vars?.reportError({ kind: 'invalid', variable: dyn.variable, value: dyn.raw, expected: 'number' })
      return null
    }
    return number
  }
  const number = Number(value.replace(/deg$/, ''))
  return value !== '' && Number.isFinite(number) ? number : null
}

// ---------------------------------------------------------------------------
// Handler factories

function spacingProps(target: 'layout', keys: string[], options?: SpacingOptions & { auto?: boolean }): Handler {
  return (value, draft, tokens, negative, vars) => {
    const length = options?.auto && value === 'auto' ? 'auto' : spacingValue(value, tokens, negative, options, vars)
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
  return (value, draft, tokens, _negative, vars) => {
    const dyn = resolveDynamic(value, vars)
    if (vars?.hasError()) return false
    let radius: LayoutLength | undefined | null
    if (dyn !== null) {
      if (dyn.hint === 'color') return false
      radius = parseLength(dyn.raw)
      if (typeof radius !== 'number') {
        if (dyn.isVar) {
          vars?.reportError({ kind: 'invalid', variable: dyn.variable, value: dyn.raw, expected: 'length' })
        }
        return false
      }
    } else {
      const token = own(tokens.radius, value)
      if (token !== undefined) {
        if (typeof token === 'number') {
          radius = token
        } else {
          const expanded = vars?.expand(token)
          if (!expanded) return false
          radius = parseLength(expanded.value)
          if (typeof radius !== 'number') {
            vars?.reportError({ kind: 'invalid', variable: expanded.variables[0], value: expanded.value, expected: 'length' })
            return false
          }
        }
      } else if (isValidTokenSuffix(value)) {
        const varName = `--radius-${value}`
        const ns = vars?.tryVariable(varName)
        if (vars?.hasError()) return false
        if (ns) {
          radius = parseLength(ns.value)
          if (typeof radius !== 'number') {
            vars?.reportError({ kind: 'invalid', variable: ns.variables[0] ?? varName, value: ns.value, expected: 'length' })
            return false
          }
        }
      }
    }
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
  return (value, draft, _tokens, negative, vars) => {
    const number = numberValue(value, vars)
    if (number === null) return false
    const result = scale(number)
    draft.style[key] = negative ? -result : result
    return true
  }
}

function translate(keys: string[]): Handler {
  return (value, draft, tokens, negative, vars) => {
    const length = spacingValue(value, tokens, negative, { fraction: false }, vars)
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

const linearGradient: Handler = (value, draft, _tokens, negative, vars) => {
  let points = value.startsWith('to-') ? GRADIENT_DIRECTIONS[value.slice(3)] : undefined
  if (!points) {
    // `bg-linear-45` / `bg-linear-[30deg]`: CSS angles, 0deg points up, clockwise.
    const angle = numberValue(value, vars)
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
  return (value, draft, tokens, _negative, vars) => {
    const color = colorValue(value, tokens, vars)
    if (color === null) return false
    draft.gradient = { ...draft.gradient, [stop]: color.color }
    return true
  }
}

function shadowHandler(kind: 'shadow' | 'insetShadow'): Handler {
  return (value, draft, tokens, _negative, vars) => {
    if (kind === 'shadow') {
      const token = own(tokens.shadow, value)
      if (token !== undefined) {
        if (typeof token === 'string') {
          const expanded = vars?.expand(token)
          if (!expanded) return false
          const parsed = parseShadowList(expanded.value, false)
          if (parsed === null) {
            vars?.reportError({ kind: 'invalid', variable: expanded.variables[0], value: expanded.value, expected: 'shadow' })
            return false
          }
          draft.shadow = parsed
          return true
        }
        draft.shadow = token
        return true
      }
    } else {
      const layers = own(tokens.insetShadow, value)
      if (layers) {
        draft.insetShadow = layers
        return true
      }
    }
    const [base, modifier] = splitModifier(value)
    const parsedDyn = parseDynamicValue(base)
    if (parsedDyn !== null && parsedDyn.hint !== 'color') {
      const dyn = resolveDynamic(value, vars)
      if (vars?.hasError()) return false
      if (dyn !== null) {
        // `shadow-[0_4px_12px_rgb(0_0_0/0.2)]` or `shadow-(--my-shadow)`
        const parsed = parseShadowList(dyn.raw, kind === 'insetShadow')
        if (parsed !== null) {
          draft[kind] = parsed
          return true
        }
        if (dyn.hint === 'length') {
          if (dyn.isVar) {
            vars?.reportError({ kind: 'invalid', variable: dyn.variable, value: dyn.raw, expected: 'shadow' })
          }
          return false
        }
      }
    } else if (kind === 'shadow' && parsedDyn === null && modifier === undefined && isValidTokenSuffix(value)) {
      const varName = `--shadow-${value}`
      const ns = vars?.tryVariable(varName)
      if (vars?.hasError()) return false
      if (ns) {
        const parsed = parseShadowList(ns.value, false)
        if (parsed === null) {
          vars?.reportError({ kind: 'invalid', variable: ns.variables[0] ?? varName, value: ns.value, expected: 'shadow' })
          return false
        }
        draft.shadow = parsed
        return true
      }
    }
    const color = colorValue(value, tokens, vars)
    if (color === null) return false
    draft[kind === 'shadow' ? 'shadowColor' : 'insetShadowColor'] = color
    return true
  }
}

function splitTopLevelCommas(raw: string): string[] {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]
    if (ch === '(') depth++
    else if (ch === ')') depth = Math.max(0, depth - 1)
    else if (ch === ',' && depth === 0) {
      parts.push(raw.slice(start, i).trim())
      start = i + 1
    }
  }
  parts.push(raw.slice(start).trim())
  return parts.filter(Boolean)
}

function parseShadowList(raw: string, inset: boolean): TokenBoxShadow[] | null {
  const trimmed = raw.trim()
  if (trimmed === 'none') return []
  const parts = splitTopLevelCommas(trimmed)
  if (parts.length === 0) return null
  const out: TokenBoxShadow[] = []
  for (const part of parts) {
    const layer = parseShadow(part, inset)
    if (layer === null) return null
    out.push(layer)
  }
  return out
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
  return (value, draft, tokens, _negative, vars) => {
    const color = colorValue(value, tokens, vars)
    if (color === null) return false
    draft[target][key] = color.color
    return true
  }
}

const textUtility: Handler = (value, draft, tokens, _negative, vars) => {
  // `text-lg`, `text-lg/7`, `text-[15px]`, `text-(length:--size)`, `text-(color:--ink)`, `text-(--x)` (color default).
  const [size, leadingModifier] = splitModifier(value)
  const parsedDyn = parseDynamicValue(size)
  if (parsedDyn !== null) {
    if (parsedDyn.hint === 'color' || (parsedDyn.hint === null && parsedDyn.isVar)) {
      return colorProp('text', 'color')(value, draft, tokens, false, vars)
    }
    const dyn = resolveDynamic(size, vars)
    if (vars?.hasError()) return false
    if (dyn !== null) {
      const rawLength = parseLength(dyn.raw)
      if (typeof rawLength === 'number') {
        draft.text.fontSize = rawLength
        draft.sizeLineHeight = undefined
        if (leadingModifier !== undefined) {
          const result = leadingValue(leadingModifier, tokens, vars)
          if (result === null) return false
          draft.leading = result
        }
        return true
      }
      if (dyn.hint === 'length') {
        if (dyn.isVar) {
          vars?.reportError({ kind: 'invalid', variable: dyn.variable, value: dyn.raw, expected: 'length' })
        }
        return false
      }
    }
    return colorProp('text', 'color')(value, draft, tokens, false, vars)
  }
  const tokenSize = own(tokens.fontSize, size)
  if (tokenSize !== undefined) {
    if (typeof tokenSize === 'string') {
      const expanded = vars?.expand(tokenSize)
      if (!expanded) return false
      const rawLength = parseLength(expanded.value)
      if (typeof rawLength !== 'number') {
        vars?.reportError({ kind: 'invalid', variable: expanded.variables[0], value: expanded.value, expected: 'length' })
        return false
      }
      draft.text.fontSize = rawLength
      draft.sizeLineHeight = undefined
    } else {
      draft.text.fontSize = tokenSize.fontSize
      draft.sizeLineHeight = tokenSize.lineHeight
    }
    if (leadingModifier !== undefined) {
      const result = leadingValue(leadingModifier, tokens, vars)
      if (result === null) return false
      draft.leading = result
    }
    return true
  }
  if (isValidTokenSuffix(size)) {
    const varName = `--text-${size}`
    const ns = vars?.tryVariable(varName)
    if (vars?.hasError()) return false
    if (ns) {
      const rawLength = parseLength(ns.value)
      if (typeof rawLength !== 'number') {
        vars?.reportError({ kind: 'invalid', variable: ns.variables[0] ?? varName, value: ns.value, expected: 'length' })
        return false
      }
      draft.text.fontSize = rawLength
      draft.sizeLineHeight = undefined
      if (leadingModifier !== undefined) {
        const result = leadingValue(leadingModifier, tokens, vars)
        if (result === null) return false
        draft.leading = result
      }
      return true
    }
  }
  return colorProp('text', 'color')(value, draft, tokens, false, vars)
}

export type Leading = { points: number } | { multiplier: number }

function leadingValue(value: string, tokens: Tokens, vars?: VariableResolver): Leading | null {
  const named = own(tokens.leading, value)
  if (named !== undefined) {
    if (typeof named === 'number') return { multiplier: named }
    const expanded = vars?.expand(named)
    if (!expanded) return null
    const parsed = parseLeadingRaw(expanded.value)
    if (parsed === null) {
      vars?.reportError({ kind: 'invalid', variable: expanded.variables[0], value: expanded.value, expected: 'length' })
      return null
    }
    return parsed
  }
  if (value === 'none') return { multiplier: 1 }
  if (isNumeric(value)) return { points: Number(value) * tokens.spacing }
  const dyn = resolveDynamic(value, vars)
  if (vars?.hasError()) return null
  if (dyn !== null) {
    if (dyn.hint === 'color') return null
    const parsed = parseLeadingRaw(dyn.raw)
    if (parsed !== null) return parsed
    if (dyn.isVar) vars?.reportError({ kind: 'invalid', variable: dyn.variable, value: dyn.raw, expected: 'length' })
    return null
  }
  if (isValidTokenSuffix(value)) {
    const varName = `--leading-${value}`
    const ns = vars?.tryVariable(varName)
    if (vars?.hasError()) return null
    if (ns) {
      const parsed = parseLeadingRaw(ns.value)
      if (parsed !== null) return parsed
      vars?.reportError({ kind: 'invalid', variable: ns.variables[0] ?? varName, value: ns.value, expected: 'length' })
      return null
    }
  }
  return null
}

const leading: Handler = (value, draft, tokens, _negative, vars) => {
  const result = leadingValue(value, tokens, vars)
  if (result === null) return false
  draft.leading = result
  return true
}

const border: Handler = (value, draft, tokens, _negative, vars) => {
  const [base] = splitModifier(value)
  const parsedDyn = parseDynamicValue(base)
  if (parsedDyn !== null) {
    if (parsedDyn.hint === 'color' || (parsedDyn.hint === null && parsedDyn.isVar)) {
      return colorProp('style', 'borderColor')(value, draft, tokens, false, vars)
    }
    const dyn = resolveDynamic(value, vars)
    if (vars?.hasError()) return false
    if (dyn !== null) {
      const width = parseLength(dyn.raw)
      if (typeof width === 'number') {
        draft.layout.borderWidth = width
        return true
      }
      if (dyn.hint === 'length') {
        if (dyn.isVar) {
          vars?.reportError({ kind: 'invalid', variable: dyn.variable, value: dyn.raw, expected: 'length' })
        }
        return false
      }
    }
    return colorProp('style', 'borderColor')(value, draft, tokens, false, vars)
  }
  if (isNumeric(value)) {
    draft.layout.borderWidth = Number(value)
    return true
  }
  return colorProp('style', 'borderColor')(value, draft, tokens, false, vars)
}

function numberProp(target: 'layout' | 'style' | 'text', key: string, scale = (n: number) => n): Handler {
  return (value, draft, _tokens, _negative, vars) => {
    const number = numberValue(value, vars)
    if (number === null) return false
    draft[target][key] = scale(number)
    return true
  }
}

const opacityHandler: Handler = (value, draft, _tokens, _negative, vars) => {
  if (parseDynamicValue(value) !== null) {
    const alpha = parseAlpha(value, vars)
    if (alpha === null) return false
    draft.style.opacity = alpha
    return true
  }
  const number = numberValue(value, vars)
  if (number === null) return false
  draft.style.opacity = number / 100
  return true
}

const aspect: Handler = (value, draft, tokens, _negative, vars) => {
  const named = tokens.aspect[value]
  if (named !== undefined) {
    draft.layout.aspectRatio = named
    return true
  }
  const dyn = resolveDynamic(value, vars)
  if (vars?.hasError()) return false
  const raw = dyn !== null ? dyn.raw.trim() : value
  const ratio = /^(\d*\.?\d+)\s*\/\s*(\d*\.?\d+)$/.exec(raw)
  const result = ratio ? Number(ratio[1]) / Number(ratio[2]) : Number(raw)
  if (raw === '' || !Number.isFinite(result)) {
    if (dyn?.isVar) {
      vars?.reportError({ kind: 'invalid', variable: dyn.variable, value: dyn.raw, expected: 'aspect ratio' })
    }
    return false
  }
  draft.layout.aspectRatio = result
  return true
}

const fontWeight: Handler = (value, draft, tokens, _negative, vars) => {
  const weight = own(tokens.fontWeight, value)
  if (weight !== undefined) {
    if (!hasVarCall(weight)) {
      draft.text.fontWeight = weight
      return true
    }
    const expanded = vars?.expand(weight)
    if (!expanded) return false
    const parsed = parseFontWeightValue(expanded.value, tokens)
    if (parsed === null) {
      vars?.reportError({ kind: 'invalid', variable: expanded.variables[0], value: expanded.value, expected: 'fontWeight' })
      return false
    }
    draft.text.fontWeight = parsed
    return true
  }
  const dyn = resolveDynamic(value, vars)
  if (vars?.hasError()) return false
  if (dyn !== null) {
    const parsed = parseFontWeightValue(dyn.raw, tokens)
    if (parsed !== null) {
      draft.text.fontWeight = parsed
      return true
    }
    if (dyn.isVar) {
      vars?.reportError({ kind: 'invalid', variable: dyn.variable, value: dyn.raw, expected: 'fontWeight' })
    }
    return false
  }
  if (isValidTokenSuffix(value)) {
    const varName = `--font-weight-${value}`
    const ns = vars?.tryVariable(varName)
    if (vars?.hasError()) return false
    if (ns) {
      const parsed = parseFontWeightValue(ns.value, tokens)
      if (parsed !== null) {
        draft.text.fontWeight = parsed
        return true
      }
      vars?.reportError({ kind: 'invalid', variable: ns.variables[0] ?? varName, value: ns.value, expected: 'fontWeight' })
      return false
    }
  }
  return false
}

const lineClamp: Handler = (value, draft, _tokens, _negative, vars) => {
  if (value === 'none') {
    draft.text.numberOfLines = 0
    return true
  }
  const lines = numberValue(value, vars)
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
  bg: (value, draft, tokens, negative, vars) => {
    if (value.startsWith('linear-')) return linearGradient(value.slice(7), draft, tokens, negative, vars)
    // Tailwind v3 spelling.
    if (value.startsWith('gradient-')) return linearGradient(value.slice(9), draft, tokens, negative, vars)
    return colorProp('style', 'background')(value, draft, tokens, negative, vars)
  },
  from: gradientStop('from'),
  via: gradientStop('via'),
  to: gradientStop('to'),

  // Effects
  opacity: opacityHandler,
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
 * Extracts all CSS variable names a utility depends on:
 * - explicit `var(--x)` / `(--x)` references (including opacity/leading modifiers),
 * - variables referenced by matching config tokens (e.g. `tokens.extend.colors.primary = 'var(--x)'`),
 * - implicit namespace variables (`--color-*`, `--radius-*`, `--text-*`, `--font-weight-*`,
 *   `--leading-*`, `--shadow-*`) when a token lookup finds nothing in `tokens`.
 */
export function extractUtilityVariableNames(utility: string, tokens: Tokens): string[] {
  const names = new Set<string>(extractVariableNames(utility))
  const addFromExpr = (expr: string): void => {
    for (const v of extractVariableNames(expr)) names.add(v)
  }
  const addTokenOrNamespace = (tokenValue: unknown, namespacePrefix: string, suffix: string): void => {
    if (tokenValue !== undefined) {
      if (typeof tokenValue === 'string' && hasVarCall(tokenValue)) addFromExpr(tokenValue)
      return
    }
    if (isValidTokenSuffix(suffix)) names.add(`${namespacePrefix}${suffix}`)
  }
  const addLeadingDep = (modifier: string): void => {
    if (parseDynamicValue(modifier) !== null || modifier === 'none' || isNumeric(modifier)) return
    addTokenOrNamespace(own(tokens.leading, modifier), '--leading-', modifier)
  }

  const negative = utility.startsWith('-')
  const name = negative ? utility.slice(1) : utility
  if (!negative && own(staticUtilities, name) !== undefined) return [...names]

  const bare = own(BARE_DEFAULTS, name)
  if (bare !== undefined) {
    if (name === 'rounded' || name.startsWith('rounded-')) {
      const token = own(tokens.radius, '')
      if (typeof token === 'string' && hasVarCall(token)) addFromExpr(token)
    } else if (name === 'shadow') {
      const token = own(tokens.shadow, '')
      if (typeof token === 'string' && hasVarCall(token)) addFromExpr(token)
    }
    return [...names]
  }

  const bracket = name.indexOf('[')
  const paren = name.indexOf('(')
  const searchEnd =
    bracket === -1
      ? paren === -1
        ? name.length
        : paren
      : paren === -1
        ? bracket
        : Math.min(bracket, paren)

  let prefix: string | undefined
  let value = ''
  for (let i = searchEnd - 1; i > 0; i--) {
    if (name[i] !== '-') continue
    const candidate = name.slice(0, i)
    if (own(functionalUtilities, candidate) !== undefined) {
      prefix = candidate
      value = name.slice(i + 1)
      break
    }
  }
  if (prefix === undefined) return [...names]

  if (prefix === 'bg') {
    if (value.startsWith('linear-') || value.startsWith('gradient-')) return [...names]
    const [base] = splitModifier(value)
    if (parseDynamicValue(base) === null) addTokenOrNamespace(own(tokens.colors, base), '--color-', base)
  } else if (prefix === 'from' || prefix === 'via' || prefix === 'to' || prefix === 'tint') {
    const [base] = splitModifier(value)
    if (parseDynamicValue(base) === null) addTokenOrNamespace(own(tokens.colors, base), '--color-', base)
  } else if (prefix === 'border') {
    const [base] = splitModifier(value)
    if (parseDynamicValue(base) === null && !isNumeric(value)) {
      addTokenOrNamespace(own(tokens.colors, base), '--color-', base)
    }
  } else if (prefix === 'rounded' || prefix.startsWith('rounded-')) {
    if (parseDynamicValue(value) === null) addTokenOrNamespace(own(tokens.radius, value), '--radius-', value)
  } else if (prefix === 'font') {
    if (parseDynamicValue(value) === null) addTokenOrNamespace(own(tokens.fontWeight, value), '--font-weight-', value)
  } else if (prefix === 'leading') {
    addLeadingDep(value)
  } else if (prefix === 'text') {
    const [base, modifier] = splitModifier(value)
    if (parseDynamicValue(base) === null) {
      const fontSizeToken = own(tokens.fontSize, base)
      if (fontSizeToken !== undefined) {
        if (typeof fontSizeToken === 'string' && hasVarCall(fontSizeToken)) addFromExpr(fontSizeToken)
        if (modifier !== undefined) addLeadingDep(modifier)
      } else {
        const colorToken = own(tokens.colors, base)
        if (colorToken !== undefined) {
          if (typeof colorToken === 'string' && hasVarCall(colorToken)) addFromExpr(colorToken)
        } else if (isValidTokenSuffix(base)) {
          names.add(`--text-${base}`)
          names.add(`--color-${base}`)
          if (modifier !== undefined) addLeadingDep(modifier)
        }
      }
    } else if (modifier !== undefined) {
      addLeadingDep(modifier)
    }
  } else if (prefix === 'shadow') {
    const [base, modifier] = splitModifier(value)
    if (parseDynamicValue(base) === null) {
      const shadowToken = own(tokens.shadow, value)
      if (shadowToken !== undefined) {
        if (typeof shadowToken === 'string' && hasVarCall(shadowToken)) addFromExpr(shadowToken)
      } else {
        const colorToken = own(tokens.colors, base)
        if (colorToken !== undefined) {
          if (typeof colorToken === 'string' && hasVarCall(colorToken)) addFromExpr(colorToken)
        } else {
          if (modifier === undefined && isValidTokenSuffix(value)) names.add(`--shadow-${value}`)
          if (isValidTokenSuffix(base)) names.add(`--color-${base}`)
        }
      }
    }
  } else if (prefix === 'inset-shadow') {
    const [base] = splitModifier(value)
    if (parseDynamicValue(base) === null && own(tokens.insetShadow, value) === undefined) {
      addTokenOrNamespace(own(tokens.colors, base), '--color-', base)
    }
  }

  return [...names]
}

/**
 * Applies one utility (no variants) to the draft. Returns false when the class is unknown.
 */
export function applyUtility(utility: string, draft: Draft, tokens: Tokens, vars?: VariableResolver): boolean {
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
  if (bare !== undefined) return functionalUtilities[name]!(bare, draft, tokens, negative, vars)

  // Try the longest prefix first, splitting only before an arbitrary `[...]` or `(...)` value.
  const bracket = name.indexOf('[')
  const paren = name.indexOf('(')
  const searchEnd =
    bracket === -1
      ? paren === -1
        ? name.length
        : paren
      : paren === -1
        ? bracket
        : Math.min(bracket, paren)
  for (let i = searchEnd - 1; i > 0; i--) {
    if (name[i] !== '-') continue
    const handler = functionalUtilities[name.slice(0, i)]
    if (handler) {
      if (handler(name.slice(i + 1), draft, tokens, negative, vars)) return true
      if (vars?.hasError()) return false
    }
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
