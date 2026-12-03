/**
 * The table of Tailwind utilities NitroWind understands, and how each one maps
 * onto NitroUI's `layout`, `style` and `Text` props.
 */
import type { Corner } from 'nitro-ui-renderer'
import { multiplyAlpha, type PackedColor, parseColor, withAlpha } from './color'
import { hasMathFunction, hasViewportUnit, isMathExpression } from './math'
import type { NitroFontWeight, TokenBoxShadow, TokenDropShadow, Tokens } from './tokens/types'
import type { LayoutLength, ViewportSize } from './types'
import { extractVariableNames, hasVarCall, parseDynamicValue, type TypeHint } from './variables'

type Bag = Record<string, unknown>

const MISSING_VIEWPORT = Symbol('missing-viewport')
type ParsedLength = LayoutLength | typeof MISSING_VIEWPORT | null

export interface VariableError {
  readonly kind: 'missing' | 'cycle' | 'calc' | 'invalid'
  readonly variable?: string
  readonly value?: string
  readonly expected?: string
  readonly reason?: string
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
  isMissingViewport?(): boolean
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

type Handler = (
  value: string,
  draft: Draft,
  tokens: Tokens,
  negative: boolean,
  vars?: VariableResolver,
  viewport?: ViewportSize,
) => boolean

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
    if (parsed.isVar || hasMathFunction(parsed.expr)) {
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

function roundPoints(n: number): number {
  const rounded = Math.round(n * 1e4) / 1e4
  return rounded === 0 ? 0 : rounded
}

/** Parses a CSS length into points or a percentage. */
function parseLength(raw: string, viewport?: ViewportSize): ParsedLength {
  const match = /^(-?\d*\.?\d+)(px|rem|em|pt|vw|vh|%)?$/.exec(raw.trim())
  if (!match) return null
  const value = Number(match[1])
  switch (match[2]) {
    case '%':
      return `${value}%`
    case 'rem':
    case 'em':
      return value * 16
    case 'vw':
      return viewport === undefined ? MISSING_VIEWPORT : roundPoints((value / 100) * viewport.width)
    case 'vh':
      return viewport === undefined ? MISSING_VIEWPORT : roundPoints((value / 100) * viewport.height)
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
  /** Accept `screen` resolved against viewport width or height. */
  screen?: 'width' | 'height'
}

function resolveBaseSpacing(
  spacing: number | string,
  vars?: VariableResolver,
  viewport?: ViewportSize,
): number | typeof MISSING_VIEWPORT | null {
  if (typeof spacing === 'number') return spacing
  const expanded = vars?.expand(spacing)
  if (vars?.hasError()) return null
  if (vars?.isMissingViewport?.()) return MISSING_VIEWPORT
  if (!expanded) return null
  const length = parseLength(expanded.value, viewport)
  if (length === MISSING_VIEWPORT) return MISSING_VIEWPORT
  if (typeof length !== 'number') {
    vars?.reportError({
      kind: 'invalid',
      variable: expanded.variables[0],
      value: expanded.value,
      expected: 'length',
    })
    return null
  }
  return length
}

/** Resolves a spacing-scale value: `4`, `px`, `full`, `screen`, `1/2`, `[13px]`, `(--space)`, `md`, or `--spacing-*`. */
function spacingValue(
  value: string,
  tokens: Tokens,
  negative: boolean,
  options: SpacingOptions = {},
  vars?: VariableResolver,
  viewport?: ViewportSize,
): ParsedLength {
  const dyn = resolveDynamic(value, vars)
  if (vars?.hasError()) return null
  if (vars?.isMissingViewport?.()) return MISSING_VIEWPORT
  if (dyn !== null) {
    if (dyn.hint === 'color') return null
    const length = parseLength(dyn.raw, viewport)
    if (length === MISSING_VIEWPORT) return MISSING_VIEWPORT
    if (length === null) {
      if (dyn.isVar) vars?.reportError({ kind: 'invalid', variable: dyn.variable, value: dyn.raw, expected: 'length' })
      return null
    }
    return negate(length, negative)
  }
  const scaleOverride = tokens.spacingScale !== undefined ? own(tokens.spacingScale, value) : undefined
  if (scaleOverride !== undefined) {
    if (typeof scaleOverride === 'number') return negate(scaleOverride, negative)
    if (hasVarCall(scaleOverride)) {
      const expanded = vars?.expand(scaleOverride)
      if (vars?.hasError()) return null
      if (vars?.isMissingViewport?.()) return MISSING_VIEWPORT
      if (!expanded) return null
      const length = parseLength(expanded.value, viewport)
      if (length === MISSING_VIEWPORT) return MISSING_VIEWPORT
      if (length === null) {
        vars?.reportError({
          kind: 'invalid',
          variable: expanded.variables[0],
          value: expanded.value,
          expected: 'length',
        })
        return null
      }
      return negate(length, negative)
    }
    const length = parseLength(scaleOverride, viewport)
    if (length === MISSING_VIEWPORT) return MISSING_VIEWPORT
    return length === null ? null : negate(length, negative)
  }
  if (value === 'px') return negate(1, negative)
  if (value === '0') return 0
  if (isNumeric(value)) {
    const step = resolveBaseSpacing(tokens.spacing, vars, viewport)
    if (step === MISSING_VIEWPORT) return MISSING_VIEWPORT
    if (step === null) return null
    return negate(Number(value) * step, negative)
  }
  if (value === 'full') return negate('100%', negative)
  if (options.screen !== undefined && value === 'screen') {
    if (viewport === undefined) return MISSING_VIEWPORT
    return negate(viewport[options.screen], negative)
  }
  if (options.fraction !== false) {
    const fraction = /^(\d+)\/(\d+)$/.exec(value)
    if (fraction) {
      const percent = (Number(fraction[1]) / Number(fraction[2])) * 100
      return negate(`${Math.round(percent * 1e4) / 1e4}%`, negative)
    }
  }
  if (options.container) {
    const size = own(tokens.container, value)
    if (size !== undefined) {
      if (typeof size === 'number') return size
      const expanded = vars?.expand(size)
      if (vars?.hasError()) return null
      if (vars?.isMissingViewport?.()) return MISSING_VIEWPORT
      if (!expanded) return null
      const length = parseLength(expanded.value, viewport)
      if (length === MISSING_VIEWPORT) return MISSING_VIEWPORT
      if (length === null) {
        vars?.reportError({
          kind: 'invalid',
          variable: expanded.variables[0],
          value: expanded.value,
          expected: 'length',
        })
        return null
      }
      return length
    }
  }
  if (isValidTokenSuffix(value)) {
    const varName = `--spacing-${value}`
    const ns = vars?.tryVariable(varName)
    if (vars?.hasError()) return null
    if (vars?.isMissingViewport?.()) return MISSING_VIEWPORT
    if (ns) {
      const length = parseLength(ns.value, viewport)
      if (length === MISSING_VIEWPORT) return MISSING_VIEWPORT
      if (length === null) {
        vars?.reportError({
          kind: 'invalid',
          variable: ns.variables[0] ?? varName,
          value: ns.value,
          expected: 'length',
        })
        return null
      }
      return negate(length, negative)
    }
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

function parseLeadingRaw(raw: string, viewport?: ViewportSize): Leading | typeof MISSING_VIEWPORT | null {
  const trimmed = raw.trim()
  const length = parseLength(trimmed, viewport)
  if (length === MISSING_VIEWPORT) return MISSING_VIEWPORT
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
          vars?.reportError({
            kind: 'invalid',
            variable: expanded.variables[0],
            value: expanded.value,
            expected: 'color',
          })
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
          vars?.reportError({
            kind: 'invalid',
            variable: ns.variables[0] ?? varName,
            value: ns.value,
            expected: 'color',
          })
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

function spacingProps(
  target: 'layout',
  keys: string[],
  options?: SpacingOptions & { auto?: boolean; clears?: readonly string[] },
): Handler {
  return (value, draft, tokens, negative, vars, viewport) => {
    const length =
      options?.auto && value === 'auto' ? 'auto' : spacingValue(value, tokens, negative, options, vars, viewport)
    if (length === MISSING_VIEWPORT) return true
    if (length === null) return false
    if (options?.clears) {
      for (const key of options.clears) delete draft[target][key]
    }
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
  return (value, draft, tokens, _negative, vars, viewport) => {
    const dyn = resolveDynamic(value, vars)
    if (vars?.hasError()) return false
    if (vars?.isMissingViewport?.()) return true
    let radius: ParsedLength | undefined
    if (dyn !== null) {
      if (dyn.hint === 'color') return false
      radius = parseLength(dyn.raw, viewport)
      if (radius === MISSING_VIEWPORT) return true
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
          if (vars?.isMissingViewport?.()) return true
          if (!expanded) return false
          radius = parseLength(expanded.value, viewport)
          if (radius === MISSING_VIEWPORT) return true
          if (typeof radius !== 'number') {
            vars?.reportError({
              kind: 'invalid',
              variable: expanded.variables[0],
              value: expanded.value,
              expected: 'length',
            })
            return false
          }
        }
      } else if (isValidTokenSuffix(value)) {
        const varName = `--radius-${value}`
        const ns = vars?.tryVariable(varName)
        if (vars?.hasError()) return false
        if (vars?.isMissingViewport?.()) return true
        if (ns) {
          radius = parseLength(ns.value, viewport)
          if (radius === MISSING_VIEWPORT) return true
          if (typeof radius !== 'number') {
            vars?.reportError({
              kind: 'invalid',
              variable: ns.variables[0] ?? varName,
              value: ns.value,
              expected: 'length',
            })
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

function transformNumber(key: string, scale: (n: number) => number, clears?: readonly string[]): Handler {
  return (value, draft, _tokens, negative, vars) => {
    const number = numberValue(value, vars)
    if (number === null) return false
    if (clears) {
      for (const cleared of clears) delete draft.style[cleared]
    }
    const result = scale(number)
    draft.style[key] = negative ? -result : result
    return true
  }
}

function translate(keys: string[]): Handler {
  return (value, draft, tokens, negative, vars, viewport) => {
    const length = spacingValue(value, tokens, negative, { fraction: false }, vars, viewport)
    if (length === MISSING_VIEWPORT) return true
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
  return (value, draft, tokens, _negative, vars, viewport) => {
    if (kind === 'shadow') {
      const token = own(tokens.shadow, value)
      if (token !== undefined) {
        if (typeof token === 'string') {
          const expanded = vars?.expand(token)
          if (vars?.isMissingViewport?.()) return true
          if (!expanded) return false
          const parsed = parseShadowList(expanded.value, false, viewport)
          if (parsed === MISSING_VIEWPORT) return true
          if (parsed === null) {
            vars?.reportError({
              kind: 'invalid',
              variable: expanded.variables[0],
              value: expanded.value,
              expected: 'shadow',
            })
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
      if (layers !== undefined) {
        if (typeof layers === 'string') {
          const expanded = vars?.expand(layers)
          if (vars?.isMissingViewport?.()) return true
          if (!expanded) return false
          const parsed = parseShadowList(expanded.value, true, viewport)
          if (parsed === MISSING_VIEWPORT) return true
          if (parsed === null) {
            vars?.reportError({
              kind: 'invalid',
              variable: expanded.variables[0],
              value: expanded.value,
              expected: 'shadow',
            })
            return false
          }
          draft.insetShadow = parsed
          return true
        }
        draft.insetShadow = layers
        return true
      }
    }
    const [base, modifier] = splitModifier(value)
    const parsedDyn = parseDynamicValue(base)
    if (parsedDyn !== null && parsedDyn.hint !== 'color') {
      const dyn = resolveDynamic(value, vars)
      if (vars?.hasError()) return false
      if (vars?.isMissingViewport?.()) return true
      if (dyn !== null) {
        // `shadow-[0_4px_12px_rgb(0_0_0/0.2)]` or `shadow-(--my-shadow)`
        const parsed = parseShadowList(dyn.raw, kind === 'insetShadow', viewport)
        if (parsed === MISSING_VIEWPORT) return true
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
    } else if (parsedDyn === null && modifier === undefined && isValidTokenSuffix(value)) {
      const varName = kind === 'shadow' ? `--shadow-${value}` : `--inset-shadow-${value}`
      const ns = vars?.tryVariable(varName)
      if (vars?.hasError()) return false
      if (vars?.isMissingViewport?.()) return true
      if (ns) {
        const parsed = parseShadowList(ns.value, kind === 'insetShadow', viewport)
        if (parsed === MISSING_VIEWPORT) return true
        if (parsed === null) {
          vars?.reportError({
            kind: 'invalid',
            variable: ns.variables[0] ?? varName,
            value: ns.value,
            expected: 'shadow',
          })
          return false
        }
        draft[kind] = parsed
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

function parseShadowList(
  raw: string,
  inset: boolean,
  viewport?: ViewportSize,
): TokenBoxShadow[] | typeof MISSING_VIEWPORT | null {
  const trimmed = raw.trim()
  if (trimmed === 'none') return []
  const parts = splitTopLevelCommas(trimmed)
  if (parts.length === 0) return null
  const out: TokenBoxShadow[] = []
  for (const part of parts) {
    const layer = parseShadow(part, inset, viewport)
    if (layer === MISSING_VIEWPORT) return MISSING_VIEWPORT
    if (layer === null) return null
    out.push(layer)
  }
  return out
}

function parseShadow(
  raw: string,
  inset: boolean,
  viewport?: ViewportSize,
): TokenBoxShadow | typeof MISSING_VIEWPORT | null {
  const colorStart = raw.search(/(rgb|hsl|oklch|#|black|white|transparent)/)
  const head = (colorStart === -1 ? raw : raw.slice(0, colorStart)).trim().split(/\s+/).filter(Boolean)
  const isInset = head[0] === 'inset'
  const lengths = head.slice(isInset ? 1 : 0).map((part) => parseLength(part, viewport))
  if (lengths.some((length) => length === MISSING_VIEWPORT)) return MISSING_VIEWPORT
  if (lengths.length < 2 || lengths.some((length) => typeof length !== 'number')) return null
  const [offsetX, offsetY, blurRadius = 0, spreadDistance = 0] = lengths as number[]
  const color = colorStart === -1 ? 0x00000040 : parseColor(raw.slice(colorStart))
  if (color === null) return null
  return { offsetX: offsetX!, offsetY: offsetY!, blurRadius, spreadDistance, inset: inset || isInset, color }
}

function parseDropShadow(raw: string, viewport?: ViewportSize): TokenDropShadow | typeof MISSING_VIEWPORT | null {
  let inner = raw.trim()
  if (inner.toLowerCase().startsWith('drop-shadow(') && inner.endsWith(')')) {
    inner = inner.slice('drop-shadow('.length, -1).trim()
  }
  const colorStart = inner.search(/(rgb|hsl|oklch|#|black|white|transparent)/)
  const head = (colorStart === -1 ? inner : inner.slice(0, colorStart)).trim().split(/\s+/).filter(Boolean)
  const lengths = head.map((part) => parseLength(part, viewport))
  if (lengths.some((length) => length === MISSING_VIEWPORT)) return MISSING_VIEWPORT
  if (lengths.length < 2 || lengths.length > 3 || lengths.some((length) => typeof length !== 'number')) return null
  const [offsetX, offsetY, blur = 0] = lengths as number[]
  const color = colorStart === -1 ? 0x00000040 : parseColor(inner.slice(colorStart))
  if (color === null) return null
  // CSS drop-shadow blur is twice the Gaussian standard deviation.
  return { offsetX: offsetX!, offsetY: offsetY!, standardDeviation: blur / 2, color }
}

function parseDropShadowList(raw: string, viewport?: ViewportSize): TokenDropShadow[] | typeof MISSING_VIEWPORT | null {
  const trimmed = raw.trim()
  if (trimmed === 'none') return []
  const parts = splitTopLevelCommas(trimmed)
  if (parts.length === 0) return null
  const out: TokenDropShadow[] = []
  for (const part of parts) {
    const layer = parseDropShadow(part, viewport)
    if (layer === MISSING_VIEWPORT) return MISSING_VIEWPORT
    if (layer === null) return null
    out.push(layer)
  }
  return out
}

const dropShadow: Handler = (value, draft, tokens, _negative, vars, viewport) => {
  const layers = own(tokens.dropShadow, value)
  if (layers !== undefined) {
    if (typeof layers === 'string') {
      const expanded = vars?.expand(layers)
      if (vars?.isMissingViewport?.()) return true
      if (!expanded) return false
      const parsed = parseDropShadowList(expanded.value, viewport)
      if (parsed === MISSING_VIEWPORT) return true
      if (parsed === null) {
        vars?.reportError({
          kind: 'invalid',
          variable: expanded.variables[0],
          value: expanded.value,
          expected: 'drop-shadow',
        })
        return false
      }
      draft.dropShadow = parsed
      return true
    }
    draft.dropShadow = layers
    return true
  }
  const dyn = resolveDynamic(value, vars)
  if (vars?.hasError()) return false
  if (vars?.isMissingViewport?.()) return true
  if (dyn !== null) {
    if (dyn.hint === 'color') return false
    const parsed = parseDropShadowList(dyn.raw, viewport)
    if (parsed === MISSING_VIEWPORT) return true
    if (parsed !== null) {
      draft.dropShadow = parsed
      return true
    }
    if (dyn.isVar) {
      vars?.reportError({ kind: 'invalid', variable: dyn.variable, value: dyn.raw, expected: 'drop-shadow' })
    }
    return false
  }
  if (isValidTokenSuffix(value)) {
    const varName = `--drop-shadow-${value}`
    const ns = vars?.tryVariable(varName)
    if (vars?.hasError()) return false
    if (vars?.isMissingViewport?.()) return true
    if (ns) {
      const parsed = parseDropShadowList(ns.value, viewport)
      if (parsed === MISSING_VIEWPORT) return true
      if (parsed === null) {
        vars?.reportError({
          kind: 'invalid',
          variable: ns.variables[0] ?? varName,
          value: ns.value,
          expected: 'drop-shadow',
        })
        return false
      }
      draft.dropShadow = parsed
      return true
    }
  }
  return false
}

function colorProp(target: 'style' | 'text', key: string): Handler {
  return (value, draft, tokens, _negative, vars) => {
    const color = colorValue(value, tokens, vars)
    if (color === null) return false
    draft[target][key] = color.color
    return true
  }
}

function applyFontSize(
  draft: Draft,
  fontSize: number,
  sizeLineHeight: number | undefined,
  leadingModifier: string | undefined,
  tokens: Tokens,
  vars?: VariableResolver,
  viewport?: ViewportSize,
): boolean {
  if (leadingModifier !== undefined) {
    const result = leadingValue(leadingModifier, tokens, vars, viewport)
    if (result === MISSING_VIEWPORT) {
      draft.text.fontSize = fontSize
      draft.sizeLineHeight = sizeLineHeight
      return true
    }
    if (result === null) return false
    draft.text.fontSize = fontSize
    draft.sizeLineHeight = sizeLineHeight
    draft.leading = result
    return true
  }
  draft.text.fontSize = fontSize
  draft.sizeLineHeight = sizeLineHeight
  delete draft.leading
  return true
}

const textUtility: Handler = (value, draft, tokens, _negative, vars, viewport) => {
  // `text-lg`, `text-lg/7`, `text-[15px]`, `text-(length:--size)`, `text-(color:--ink)`, `text-(--x)` (color default).
  const [size, leadingModifier] = splitModifier(value)
  const parsedDyn = parseDynamicValue(size)
  if (parsedDyn !== null) {
    if (
      parsedDyn.hint === 'color' ||
      (parsedDyn.hint === null && parsedDyn.isVar && !isMathExpression(parsedDyn.expr))
    ) {
      return colorProp('text', 'color')(value, draft, tokens, false, vars, viewport)
    }
    const dyn = resolveDynamic(size, vars)
    if (vars?.hasError()) return false
    if (vars?.isMissingViewport?.()) return true
    if (dyn !== null) {
      const rawLength = parseLength(dyn.raw, viewport)
      if (rawLength === MISSING_VIEWPORT) return true
      if (typeof rawLength === 'number') {
        return applyFontSize(draft, rawLength, undefined, leadingModifier, tokens, vars, viewport)
      }
      if (dyn.hint === 'length') {
        if (dyn.isVar) {
          vars?.reportError({ kind: 'invalid', variable: dyn.variable, value: dyn.raw, expected: 'length' })
        }
        return false
      }
    }
    return colorProp('text', 'color')(value, draft, tokens, false, vars, viewport)
  }
  const tokenSize = own(tokens.fontSize, size)
  if (tokenSize !== undefined) {
    if (typeof tokenSize === 'string') {
      const expanded = vars?.expand(tokenSize)
      if (vars?.isMissingViewport?.()) return true
      if (!expanded) return false
      const rawLength = parseLength(expanded.value, viewport)
      if (rawLength === MISSING_VIEWPORT) return true
      if (typeof rawLength !== 'number') {
        vars?.reportError({
          kind: 'invalid',
          variable: expanded.variables[0],
          value: expanded.value,
          expected: 'length',
        })
        return false
      }
      return applyFontSize(draft, rawLength, undefined, leadingModifier, tokens, vars, viewport)
    }
    let resolvedFontSize: number
    if (typeof tokenSize.fontSize === 'string') {
      const expanded = vars?.expand(tokenSize.fontSize)
      if (vars?.isMissingViewport?.()) return true
      if (!expanded) return false
      const rawLength = parseLength(expanded.value, viewport)
      if (rawLength === MISSING_VIEWPORT) return true
      if (typeof rawLength !== 'number') {
        vars?.reportError({
          kind: 'invalid',
          variable: expanded.variables[0],
          value: expanded.value,
          expected: 'length',
        })
        return false
      }
      resolvedFontSize = rawLength
    } else {
      resolvedFontSize = tokenSize.fontSize
    }
    let resolvedLineHeight: number | undefined
    if (leadingModifier === undefined && tokenSize.lineHeight !== undefined) {
      if (typeof tokenSize.lineHeight === 'string') {
        const expanded = vars?.expand(tokenSize.lineHeight)
        if (vars?.isMissingViewport?.()) return true
        if (!expanded) return false
        const parsed = parseLeadingRaw(expanded.value, viewport)
        if (parsed === MISSING_VIEWPORT) return true
        if (parsed === null) {
          vars?.reportError({
            kind: 'invalid',
            variable: expanded.variables[0],
            value: expanded.value,
            expected: 'length',
          })
          return false
        }
        resolvedLineHeight =
          'points' in parsed ? parsed.points : Math.round(resolvedFontSize * parsed.multiplier * 1000) / 1000
      } else {
        resolvedLineHeight = tokenSize.lineHeight
      }
    }
    return applyFontSize(draft, resolvedFontSize, resolvedLineHeight, leadingModifier, tokens, vars, viewport)
  }
  if (isValidTokenSuffix(size)) {
    const varName = `--text-${size}`
    const ns = vars?.tryVariable(varName)
    if (vars?.hasError()) return false
    if (vars?.isMissingViewport?.()) return true
    if (ns) {
      const rawLength = parseLength(ns.value, viewport)
      if (rawLength === MISSING_VIEWPORT) return true
      if (typeof rawLength !== 'number') {
        vars?.reportError({
          kind: 'invalid',
          variable: ns.variables[0] ?? varName,
          value: ns.value,
          expected: 'length',
        })
        return false
      }
      return applyFontSize(draft, rawLength, undefined, leadingModifier, tokens, vars, viewport)
    }
  }
  return colorProp('text', 'color')(value, draft, tokens, false, vars, viewport)
}

export type Leading = { points: number } | { multiplier: number }

function leadingValue(
  value: string,
  tokens: Tokens,
  vars?: VariableResolver,
  viewport?: ViewportSize,
): Leading | typeof MISSING_VIEWPORT | null {
  const named = own(tokens.leading, value)
  if (named !== undefined) {
    if (typeof named === 'number') return { multiplier: named }
    if (typeof named === 'object') return { points: named.points }
    const expanded = vars?.expand(named)
    if (vars?.isMissingViewport?.()) return MISSING_VIEWPORT
    if (!expanded) return null
    const parsed = parseLeadingRaw(expanded.value, viewport)
    if (parsed === MISSING_VIEWPORT) return MISSING_VIEWPORT
    if (parsed === null) {
      vars?.reportError({ kind: 'invalid', variable: expanded.variables[0], value: expanded.value, expected: 'length' })
      return null
    }
    return parsed
  }
  if (value === 'none') return { multiplier: 1 }
  if (isNumeric(value)) {
    const step = resolveBaseSpacing(tokens.spacing, vars, viewport)
    if (step === MISSING_VIEWPORT) return MISSING_VIEWPORT
    if (step === null) return null
    return { points: Number(value) * step }
  }
  const dyn = resolveDynamic(value, vars)
  if (vars?.hasError()) return null
  if (vars?.isMissingViewport?.()) return MISSING_VIEWPORT
  if (dyn !== null) {
    if (dyn.hint === 'color') return null
    const parsed = parseLeadingRaw(dyn.raw, viewport)
    if (parsed === MISSING_VIEWPORT) return MISSING_VIEWPORT
    if (parsed !== null) return parsed
    if (dyn.isVar) vars?.reportError({ kind: 'invalid', variable: dyn.variable, value: dyn.raw, expected: 'length' })
    return null
  }
  if (isValidTokenSuffix(value)) {
    const varName = `--leading-${value}`
    const ns = vars?.tryVariable(varName)
    if (vars?.hasError()) return null
    if (vars?.isMissingViewport?.()) return MISSING_VIEWPORT
    if (ns) {
      const parsed = parseLeadingRaw(ns.value, viewport)
      if (parsed === MISSING_VIEWPORT) return MISSING_VIEWPORT
      if (parsed !== null) return parsed
      vars?.reportError({ kind: 'invalid', variable: ns.variables[0] ?? varName, value: ns.value, expected: 'length' })
      return null
    }
  }
  return null
}

const leading: Handler = (value, draft, tokens, _negative, vars, viewport) => {
  const result = leadingValue(value, tokens, vars, viewport)
  if (result === MISSING_VIEWPORT) return true
  if (result === null) return false
  draft.leading = result
  return true
}

const border: Handler = (value, draft, tokens, _negative, vars, viewport) => {
  const [base] = splitModifier(value)
  const parsedDyn = parseDynamicValue(base)
  if (parsedDyn !== null) {
    if (
      parsedDyn.hint === 'color' ||
      (parsedDyn.hint === null && parsedDyn.isVar && !isMathExpression(parsedDyn.expr))
    ) {
      return colorProp('style', 'borderColor')(value, draft, tokens, false, vars, viewport)
    }
    const dyn = resolveDynamic(value, vars)
    if (vars?.hasError()) return false
    if (vars?.isMissingViewport?.()) return true
    if (dyn !== null) {
      const width = parseLength(dyn.raw, viewport)
      if (width === MISSING_VIEWPORT) return true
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
    return colorProp('style', 'borderColor')(value, draft, tokens, false, vars, viewport)
  }
  if (isNumeric(value)) {
    draft.layout.borderWidth = Number(value)
    return true
  }
  return colorProp('style', 'borderColor')(value, draft, tokens, false, vars, viewport)
}

function numberProp(
  target: 'layout' | 'style' | 'text',
  key: string,
  scale = (n: number) => n,
  clears?: readonly string[],
): Handler {
  return (value, draft, _tokens, _negative, vars) => {
    const number = numberValue(value, vars)
    if (number === null) return false
    if (clears) {
      for (const cleared of clears) delete draft[target][cleared]
    }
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
  const named = own(tokens.aspect, value)
  if (named !== undefined) {
    if (typeof named === 'number') {
      draft.layout.aspectRatio = named
      return true
    }
    const expanded = vars?.expand(named)
    if (!expanded) return false
    const raw = expanded.value.trim()
    const ratio = /^(\d*\.?\d+)\s*\/\s*(\d*\.?\d+)$/.exec(raw)
    const result = ratio ? Number(ratio[1]) / Number(ratio[2]) : Number(raw)
    if (raw === '' || !Number.isFinite(result)) {
      vars?.reportError({
        kind: 'invalid',
        variable: expanded.variables[0],
        value: expanded.value,
        expected: 'aspect ratio',
      })
      return false
    }
    draft.layout.aspectRatio = result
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
      vars?.reportError({
        kind: 'invalid',
        variable: expanded.variables[0],
        value: expanded.value,
        expected: 'fontWeight',
      })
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
      vars?.reportError({
        kind: 'invalid',
        variable: ns.variables[0] ?? varName,
        value: ns.value,
        expected: 'fontWeight',
      })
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
  (target: 'layout' | 'style' | 'text', values: Bag, clears?: readonly string[]): Static =>
  (draft) => {
    if (clears) {
      for (const key of clears) delete draft[target][key]
    }
    Object.assign(draft[target], values)
  }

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
  'flex-auto': set('layout', { flexGrow: 1, flexShrink: 1 }, ['flex']),
  'flex-initial': set('layout', { flexGrow: 0, flexShrink: 1 }, ['flex']),
  'flex-none': set('layout', { flexGrow: 0, flexShrink: 0 }, ['flex']),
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
  p: spacingProps('layout', ['padding'], {
    clears: ['paddingHorizontal', 'paddingVertical', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'],
  }),
  px: spacingProps('layout', ['paddingHorizontal'], { clears: ['paddingLeft', 'paddingRight'] }),
  py: spacingProps('layout', ['paddingVertical'], { clears: ['paddingTop', 'paddingBottom'] }),
  pt: spacingProps('layout', ['paddingTop']),
  pr: spacingProps('layout', ['paddingRight']),
  pb: spacingProps('layout', ['paddingBottom']),
  pl: spacingProps('layout', ['paddingLeft']),
  m: spacingProps('layout', ['margin'], {
    auto: true,
    clears: ['marginHorizontal', 'marginVertical', 'marginTop', 'marginRight', 'marginBottom', 'marginLeft'],
  }),
  mx: spacingProps('layout', ['marginHorizontal'], { auto: true, clears: ['marginLeft', 'marginRight'] }),
  my: spacingProps('layout', ['marginVertical'], { auto: true, clears: ['marginTop', 'marginBottom'] }),
  mt: spacingProps('layout', ['marginTop'], { auto: true }),
  mr: spacingProps('layout', ['marginRight'], { auto: true }),
  mb: spacingProps('layout', ['marginBottom'], { auto: true }),
  ml: spacingProps('layout', ['marginLeft'], { auto: true }),
  gap: spacingProps('layout', ['gap'], { clears: ['columnGap', 'rowGap'] }),
  'gap-x': spacingProps('layout', ['columnGap']),
  'gap-y': spacingProps('layout', ['rowGap']),

  // Sizing
  w: spacingProps('layout', ['width'], { container: true, screen: 'width' }),
  h: spacingProps('layout', ['height'], { screen: 'height' }),
  size: spacingProps('layout', ['width', 'height']),
  'min-w': spacingProps('layout', ['minWidth'], { container: true, screen: 'width' }),
  'min-h': spacingProps('layout', ['minHeight'], { screen: 'height' }),
  'max-w': spacingProps('layout', ['maxWidth'], { container: true, screen: 'width' }),
  'max-h': spacingProps('layout', ['maxHeight'], { screen: 'height' }),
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
  flex: numberProp('layout', 'flex', undefined, ['flexGrow', 'flexShrink']),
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
    if (!colorProp('style', 'background')(value, draft, tokens, negative, vars)) return false
    delete draft.gradient
    return true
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
  scale: transformNumber('scale', (n) => n / 100, ['scaleX', 'scaleY']),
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
    if (parseDynamicValue(modifier) !== null || modifier === 'none') return
    if (isNumeric(modifier)) {
      if (typeof tokens.spacing === 'string' && hasVarCall(tokens.spacing)) addFromExpr(tokens.spacing)
      return
    }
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
    bracket === -1 ? (paren === -1 ? name.length : paren) : paren === -1 ? bracket : Math.min(bracket, paren)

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
        if (typeof fontSizeToken === 'string') {
          if (hasVarCall(fontSizeToken)) addFromExpr(fontSizeToken)
        } else {
          if (typeof fontSizeToken.fontSize === 'string' && hasVarCall(fontSizeToken.fontSize)) {
            addFromExpr(fontSizeToken.fontSize)
          }
          if (
            modifier === undefined &&
            typeof fontSizeToken.lineHeight === 'string' &&
            hasVarCall(fontSizeToken.lineHeight)
          ) {
            addFromExpr(fontSizeToken.lineHeight)
          }
        }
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
    const [base, modifier] = splitModifier(value)
    if (parseDynamicValue(base) === null) {
      const insetShadowToken = own(tokens.insetShadow, value)
      if (insetShadowToken !== undefined) {
        if (typeof insetShadowToken === 'string' && hasVarCall(insetShadowToken)) addFromExpr(insetShadowToken)
      } else {
        const colorToken = own(tokens.colors, base)
        if (colorToken !== undefined) {
          if (typeof colorToken === 'string' && hasVarCall(colorToken)) addFromExpr(colorToken)
        } else {
          if (modifier === undefined && isValidTokenSuffix(value)) names.add(`--inset-shadow-${value}`)
          if (isValidTokenSuffix(base)) names.add(`--color-${base}`)
        }
      }
    }
  } else if (prefix === 'drop-shadow') {
    if (parseDynamicValue(value) === null) addTokenOrNamespace(own(tokens.dropShadow, value), '--drop-shadow-', value)
  } else if (prefix === 'aspect') {
    if (parseDynamicValue(value) === null) {
      const aspectToken = own(tokens.aspect, value)
      if (typeof aspectToken === 'string' && hasVarCall(aspectToken)) addFromExpr(aspectToken)
    }
  } else {
    const spacing = own(SPACING_CONFLICTS, prefix)
    if (spacing !== undefined && parseDynamicValue(value) === null) {
      const scaleOverride = tokens.spacingScale !== undefined ? own(tokens.spacingScale, value) : undefined
      if (scaleOverride !== undefined) {
        if (typeof scaleOverride === 'string' && hasVarCall(scaleOverride)) addFromExpr(scaleOverride)
      } else if (isNumeric(value) && value !== '0') {
        if (typeof tokens.spacing === 'string' && hasVarCall(tokens.spacing)) addFromExpr(tokens.spacing)
      } else if (spacing.options?.container && own(tokens.container, value) !== undefined) {
        const containerToken = own(tokens.container, value)
        if (typeof containerToken === 'string' && hasVarCall(containerToken)) addFromExpr(containerToken)
      } else if (!isSpacingLike(value, tokens, spacing.options) && isValidTokenSuffix(value)) {
        names.add(`--spacing-${value}`)
      }
    }
  }

  return [...names]
}

const SCREEN_UTILITIES = new Set([
  'w-screen',
  'h-screen',
  'min-w-screen',
  'min-h-screen',
  'max-w-screen',
  'max-h-screen',
])

/** Returns true when `utility` directly references viewport dimensions (`*-screen` or `vw`/`vh`). */
export function utilityUsesViewport(utility: string): boolean {
  const name = utility.startsWith('-') ? utility.slice(1) : utility
  if (SCREEN_UTILITIES.has(name)) return true
  const bracket = name.indexOf('[')
  if (bracket === -1) return false
  return hasViewportUnit(name.slice(bracket))
}

/**
 * Applies one utility (no variants) to the draft. Returns false when the class is unknown.
 */
export function applyUtility(
  utility: string,
  draft: Draft,
  tokens: Tokens,
  vars?: VariableResolver,
  viewport?: ViewportSize,
): boolean {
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
  if (bare !== undefined) return functionalUtilities[name]!(bare, draft, tokens, negative, vars, viewport)

  // Try the longest prefix first, splitting only before an arbitrary `[...]` or `(...)` value.
  const bracket = name.indexOf('[')
  const paren = name.indexOf('(')
  const searchEnd =
    bracket === -1 ? (paren === -1 ? name.length : paren) : paren === -1 ? bracket : Math.min(bracket, paren)
  for (let i = searchEnd - 1; i > 0; i--) {
    if (name[i] !== '-') continue
    const handler = functionalUtilities[name.slice(0, i)]
    if (handler) {
      if (handler(name.slice(i + 1), draft, tokens, negative, vars, viewport)) return true
      if (vars?.hasError() || vars?.isMissingViewport?.()) return false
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

// ---------------------------------------------------------------------------
// Conflict classification (for `cn()`)

export interface UtilityConflict {
  readonly group: string
  readonly overrides?: readonly string[]
}

const ROUNDED_SIDE_GROUPS: readonly string[] = Object.keys(SIDE_CORNERS).map((side) => `rounded-${side}`)

const FLEX_CONFLICT: UtilityConflict = { group: 'flex', overrides: ['flex-grow', 'flex-shrink'] }
const ROUNDED_CONFLICT: UtilityConflict = { group: 'rounded', overrides: ROUNDED_SIDE_GROUPS }
const FONT_SIZE_CONFLICT: UtilityConflict = { group: 'font-size', overrides: ['leading'] }
const BG_COLOR_CONFLICT: UtilityConflict = { group: 'bg-color', overrides: ['bg-gradient', 'from', 'via', 'to'] }
const BG_GRADIENT_CONFLICT: UtilityConflict = { group: 'bg-gradient', overrides: ['bg-color'] }

const STATIC_CONFLICTS: Record<string, UtilityConflict> = {
  flex: { group: 'display-flex' },
  'flex-row': { group: 'flex-direction' },
  'flex-row-reverse': { group: 'flex-direction' },
  'flex-col': { group: 'flex-direction' },
  'flex-col-reverse': { group: 'flex-direction' },
  'flex-wrap': { group: 'flex-wrap' },
  'flex-wrap-reverse': { group: 'flex-wrap' },
  'flex-nowrap': { group: 'flex-wrap' },
  'flex-auto': FLEX_CONFLICT,
  'flex-initial': FLEX_CONFLICT,
  'flex-none': FLEX_CONFLICT,
  grow: { group: 'flex-grow' },
  shrink: { group: 'flex-shrink' },

  'justify-start': { group: 'justify-content' },
  'justify-end': { group: 'justify-content' },
  'justify-center': { group: 'justify-content' },
  'justify-between': { group: 'justify-content' },
  'justify-around': { group: 'justify-content' },
  'justify-evenly': { group: 'justify-content' },
  'items-start': { group: 'align-items' },
  'items-end': { group: 'align-items' },
  'items-center': { group: 'align-items' },
  'items-stretch': { group: 'align-items' },
  'items-baseline': { group: 'align-items' },
  'self-auto': { group: 'align-self' },
  'self-start': { group: 'align-self' },
  'self-end': { group: 'align-self' },
  'self-center': { group: 'align-self' },
  'self-stretch': { group: 'align-self' },
  'self-baseline': { group: 'align-self' },

  absolute: { group: 'position' },
  relative: { group: 'position' },
  static: { group: 'position' },
  'overflow-visible': { group: 'overflow' },
  'overflow-hidden': { group: 'overflow' },
  'overflow-clip': { group: 'overflow' },
  'overflow-scroll': { group: 'overflow' },

  'corner-continuous': { group: 'corner-curve' },
  'corner-circular': { group: 'corner-curve' },
  squircle: { group: 'corner-curve' },

  'text-left': { group: 'text-align' },
  'text-start': { group: 'text-align' },
  'text-center': { group: 'text-align' },
  'text-right': { group: 'text-align' },
  'text-end': { group: 'text-align' },
  'text-justify': { group: 'text-align' },
  truncate: { group: 'line-clamp', overrides: ['text-overflow'] },
  'text-ellipsis': { group: 'text-overflow' },
  'text-clip': { group: 'text-overflow' },
}

const SPACING_CONFLICTS: Record<string, { conflict: UtilityConflict; options?: SpacingOptions & { auto?: boolean } }> =
  {
    p: { conflict: { group: 'p', overrides: ['px', 'py', 'pt', 'pr', 'pb', 'pl'] } },
    px: { conflict: { group: 'px', overrides: ['pl', 'pr'] } },
    py: { conflict: { group: 'py', overrides: ['pt', 'pb'] } },
    pt: { conflict: { group: 'pt' } },
    pr: { conflict: { group: 'pr' } },
    pb: { conflict: { group: 'pb' } },
    pl: { conflict: { group: 'pl' } },
    m: { conflict: { group: 'm', overrides: ['mx', 'my', 'mt', 'mr', 'mb', 'ml'] }, options: { auto: true } },
    mx: { conflict: { group: 'mx', overrides: ['ml', 'mr'] }, options: { auto: true } },
    my: { conflict: { group: 'my', overrides: ['mt', 'mb'] }, options: { auto: true } },
    mt: { conflict: { group: 'mt' }, options: { auto: true } },
    mr: { conflict: { group: 'mr' }, options: { auto: true } },
    mb: { conflict: { group: 'mb' }, options: { auto: true } },
    ml: { conflict: { group: 'ml' }, options: { auto: true } },
    gap: { conflict: { group: 'gap', overrides: ['gap-x', 'gap-y'] } },
    'gap-x': { conflict: { group: 'gap-x' } },
    'gap-y': { conflict: { group: 'gap-y' } },
    w: { conflict: { group: 'w' }, options: { container: true, screen: 'width' } },
    h: { conflict: { group: 'h' }, options: { screen: 'height' } },
    size: { conflict: { group: 'size', overrides: ['w', 'h'] } },
    'min-w': { conflict: { group: 'min-w' }, options: { container: true, screen: 'width' } },
    'min-h': { conflict: { group: 'min-h' }, options: { screen: 'height' } },
    'max-w': { conflict: { group: 'max-w' }, options: { container: true, screen: 'width' } },
    'max-h': { conflict: { group: 'max-h' }, options: { screen: 'height' } },
    inset: { conflict: { group: 'inset', overrides: ['inset-x', 'inset-y', 'top', 'right', 'bottom', 'left'] } },
    'inset-x': { conflict: { group: 'inset-x', overrides: ['left', 'right'] } },
    'inset-y': { conflict: { group: 'inset-y', overrides: ['top', 'bottom'] } },
    top: { conflict: { group: 'top' } },
    right: { conflict: { group: 'right' } },
    bottom: { conflict: { group: 'bottom' } },
    left: { conflict: { group: 'left' } },
    translate: {
      conflict: { group: 'translate', overrides: ['translate-x', 'translate-y'] },
      options: { fraction: false },
    },
    'translate-x': { conflict: { group: 'translate-x' }, options: { fraction: false } },
    'translate-y': { conflict: { group: 'translate-y' }, options: { fraction: false } },
    'translate-z': { conflict: { group: 'translate-z' }, options: { fraction: false } },
  }

function isSpacingLike(value: string, tokens: Tokens, options?: SpacingOptions & { auto?: boolean }): boolean {
  const dyn = parseDynamicValue(value)
  if (dyn !== null) return dyn.hint !== 'color'
  if (tokens.spacingScale !== undefined && own(tokens.spacingScale, value) !== undefined) return true
  if (options?.auto && value === 'auto') return true
  if (options?.screen !== undefined && value === 'screen') return true
  if (value === 'px' || value === '0' || value === 'full' || isNumeric(value)) return true
  if (options?.fraction !== false && /^\d+\/\d+$/.test(value)) return true
  if (options?.container && own(tokens.container, value) !== undefined) return true
  return false
}

function isNumberLike(value: string): boolean {
  if (parseDynamicValue(value) !== null) return true
  const stripped = value.replace(/deg$/, '')
  return stripped !== '' && Number.isFinite(Number(stripped))
}

function isColorLike(value: string, tokens: Tokens): boolean {
  const [base, modifier] = splitModifier(value)
  if (modifier !== undefined && parseDynamicValue(modifier) === null && !isNumeric(modifier)) return false
  const dyn = parseDynamicValue(base)
  if (dyn !== null) {
    if (dyn.hint === 'length') return false
    if (dyn.isVar || dyn.hint === 'color') return true
    return parseColor(dyn.expr) !== null
  }
  return own(tokens.colors, base) !== undefined
}

/**
 * Classifies one utility (without variants or `!`) into its conflict group and
 * any sub-groups it overrides, or returns `null` for unknown/unrecognized tokens.
 */
export function classifyUtility(utility: string, tokens: Tokens): UtilityConflict | null {
  const negative = utility.startsWith('-')
  const name = negative ? utility.slice(1) : utility

  if (!negative) {
    const fixed = own(STATIC_CONFLICTS, name)
    if (fixed !== undefined) return fixed
  }

  if (own(BARE_DEFAULTS, name) !== undefined) {
    if (name === 'border') return { group: 'border-width' }
    if (name === 'rounded') return ROUNDED_CONFLICT
    if (name.startsWith('rounded-')) return { group: name }
    if (name === 'shadow') return { group: 'shadow' }
    if (name === 'grow') return { group: 'flex-grow' }
    if (name === 'shrink') return { group: 'flex-shrink' }
  }

  const bracket = name.indexOf('[')
  const paren = name.indexOf('(')
  const searchEnd =
    bracket === -1 ? (paren === -1 ? name.length : paren) : paren === -1 ? bracket : Math.min(bracket, paren)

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
  if (prefix === undefined) return null

  const spacing = own(SPACING_CONFLICTS, prefix)
  if (spacing !== undefined) {
    return isSpacingLike(value, tokens, spacing.options) ? spacing.conflict : null
  }

  switch (prefix) {
    case 'aspect':
      return own(tokens.aspect, value) !== undefined ||
        parseDynamicValue(value) !== null ||
        /^\d*\.?\d+\s*\/\s*\d*\.?\d+$/.test(value) ||
        isNumeric(value)
        ? { group: 'aspect' }
        : null
    case 'flex':
      return isNumberLike(value) ? FLEX_CONFLICT : null
    case 'grow':
      return isNumberLike(value) ? { group: 'flex-grow' } : null
    case 'shrink':
      return isNumberLike(value) ? { group: 'flex-shrink' } : null
    case 'border': {
      if (isNumeric(value)) return { group: 'border-width' }
      const [base] = splitModifier(value)
      const dyn = parseDynamicValue(base)
      if (dyn !== null) {
        if (dyn.hint === 'color' || (dyn.hint === null && dyn.isVar && !isMathExpression(dyn.expr))) {
          return { group: 'border-color' }
        }
        const len = parseLength(dyn.expr)
        if (
          dyn.hint === 'length' ||
          typeof len === 'number' ||
          len === MISSING_VIEWPORT ||
          isMathExpression(dyn.expr)
        ) {
          return { group: 'border-width' }
        }
        return isColorLike(value, tokens) ? { group: 'border-color' } : null
      }
      return isColorLike(value, tokens) ? { group: 'border-color' } : null
    }
    case 'rounded':
      return parseDynamicValue(value) !== null || own(tokens.radius, value) !== undefined ? ROUNDED_CONFLICT : null
    case 'bg': {
      if (value.startsWith('linear-') || value.startsWith('gradient-')) return BG_GRADIENT_CONFLICT
      return isColorLike(value, tokens) ? BG_COLOR_CONFLICT : null
    }
    case 'from':
    case 'via':
    case 'to':
    case 'tint':
      return isColorLike(value, tokens) ? { group: prefix } : null
    case 'opacity':
      return parseDynamicValue(value) !== null || isNumberLike(value) ? { group: 'opacity' } : null
    case 'shadow': {
      if (own(tokens.shadow, value) !== undefined) return { group: 'shadow' }
      const [base] = splitModifier(value)
      const dyn = parseDynamicValue(base)
      if (dyn !== null && dyn.hint !== 'color') {
        if (dyn.hint === 'length' || (!dyn.isVar && parseShadowList(dyn.expr, false) !== null)) {
          return { group: 'shadow' }
        }
      }
      return isColorLike(value, tokens) ? { group: 'shadow-color' } : null
    }
    case 'inset-shadow': {
      if (own(tokens.insetShadow, value) !== undefined) return { group: 'inset-shadow' }
      const [base] = splitModifier(value)
      const dyn = parseDynamicValue(base)
      if (dyn !== null && dyn.hint !== 'color') {
        if (dyn.hint === 'length' || (!dyn.isVar && parseShadowList(dyn.expr, true) !== null)) {
          return { group: 'inset-shadow' }
        }
      }
      return isColorLike(value, tokens) ? { group: 'inset-shadow-color' } : null
    }
    case 'drop-shadow':
      return own(tokens.dropShadow, value) !== undefined || parseDynamicValue(value) !== null
        ? { group: 'drop-shadow' }
        : null
    case 'scale':
      return isNumberLike(value) ? { group: 'scale', overrides: ['scale-x', 'scale-y'] } : null
    case 'scale-x':
    case 'scale-y':
    case 'rotate':
      return isNumberLike(value) ? { group: prefix } : null
    case 'text': {
      const [base] = splitModifier(value)
      const dyn = parseDynamicValue(base)
      if (dyn !== null) {
        if (dyn.hint === 'color' || (dyn.hint === null && dyn.isVar && !isMathExpression(dyn.expr))) {
          return { group: 'text-color' }
        }
        const len = parseLength(dyn.expr)
        if (
          dyn.hint === 'length' ||
          typeof len === 'number' ||
          len === MISSING_VIEWPORT ||
          isMathExpression(dyn.expr)
        ) {
          return FONT_SIZE_CONFLICT
        }
        return isColorLike(value, tokens) ? { group: 'text-color' } : null
      }
      if (own(tokens.fontSize, base) !== undefined) return FONT_SIZE_CONFLICT
      return isColorLike(value, tokens) ? { group: 'text-color' } : null
    }
    case 'font':
      return own(tokens.fontWeight, value) !== undefined || parseDynamicValue(value) !== null
        ? { group: 'font-weight' }
        : null
    case 'leading':
      return own(tokens.leading, value) !== undefined ||
        value === 'none' ||
        isNumeric(value) ||
        parseDynamicValue(value) !== null
        ? { group: 'leading' }
        : null
    case 'line-clamp':
      return value === 'none' || isNumberLike(value) ? { group: 'line-clamp' } : null
    default:
      if (prefix.startsWith('rounded-')) {
        return parseDynamicValue(value) !== null || own(tokens.radius, value) !== undefined ? { group: prefix } : null
      }
      return null
  }
}
