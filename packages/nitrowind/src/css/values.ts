import { type PackedColor, parseColor } from '../color'
import { evaluateMathInString, hasMathFunction } from '../math'
import { parseBreakpointLength } from '../tokens'
import type { NitroFontWeight, TokenBoxShadow, TokenDropShadow } from '../tokens/types'

const ROOT_FONT_SIZE = 16
const LENGTH_RE = /^(-?\d*\.?\d+)(px|rem|em|pt)?$/i
const LENGTH_OR_PERCENT_RE = /^(-?\d*\.?\d+)(px|rem|em|pt|%)?$/i
const RATIO_RE = /^(\d*\.?\d+)\s*\/\s*(\d*\.?\d+)$/

const FONT_WEIGHT_KEYWORDS: Record<string, NitroFontWeight> = {
  thin: 'regular',
  extralight: 'regular',
  light: 'regular',
  normal: 'regular',
  regular: 'regular',
  medium: 'medium',
  semibold: 'semibold',
  bold: 'bold',
  extrabold: 'bold',
  black: 'bold',
}

export const MISSING_VIEWPORT = Symbol('missing-viewport')

export type ShadowLengthParser = (raw: string) => number | typeof MISSING_VIEWPORT | null

export function round(n: number): number {
  const rounded = Math.round(n * 1e4) / 1e4
  return rounded === 0 ? 0 : rounded
}

function evalMathIfPresent(raw: string): string | null {
  const trimmed = raw.trim()
  if (!hasMathFunction(trimmed)) return trimmed
  const result = evaluateMathInString(trimmed)
  return result.ok ? result.value : null
}

/** Parses a CSS length (`px`, `pt`, `rem`, `em`, unitless, or `calc()`) into points. */
export function parseCSSLength(raw: string): number | null {
  const evaluated = evalMathIfPresent(raw)
  if (evaluated === null) return null
  const match = LENGTH_RE.exec(evaluated.trim())
  if (!match) return null
  const amount = Number(match[1])
  if (!Number.isFinite(amount)) return null
  const unit = match[2]?.toLowerCase()
  if (unit === 'rem' || unit === 'em') return round(amount * ROOT_FONT_SIZE)
  return round(amount)
}

/** Parses a CSS length into points, or preserves a percentage string like `'50%'`. */
export function parseCSSLengthOrPercent(raw: string): number | string | null {
  const evaluated = evalMathIfPresent(raw)
  if (evaluated === null) return null
  const trimmed = evaluated.trim()
  const match = LENGTH_OR_PERCENT_RE.exec(trimmed)
  if (!match) return null
  const amount = Number(match[1])
  if (!Number.isFinite(amount)) return null
  const unit = match[2]?.toLowerCase()
  if (unit === '%') return `${round(amount)}%`
  if (unit === 'rem' || unit === 'em') return round(amount * ROOT_FONT_SIZE)
  return round(amount)
}

/** Parses a CSS breakpoint length into non-negative points. */
export function parseCSSBreakpoint(raw: string): number | null {
  const evaluated = evalMathIfPresent(raw)
  if (evaluated === null) return null
  return parseBreakpointLength(evaluated)
}

/** Parses a CSS color into a packed `0xRRGGBBAA` number. */
export function parseCSSColor(raw: string): PackedColor | null {
  return parseColor(raw)
}

/** Parses a CSS aspect ratio (`16 / 9`, `1.5`, or `calc(...)`). */
export function parseCSSRatio(raw: string): number | null {
  const evaluated = evalMathIfPresent(raw)
  if (evaluated === null) return null
  const trimmed = evaluated.trim()
  const ratio = RATIO_RE.exec(trimmed)
  if (ratio) {
    const num = Number(ratio[1])
    const den = Number(ratio[2])
    if (!Number.isFinite(num) || !Number.isFinite(den) || num <= 0 || den <= 0) return null
    return num / den
  }
  const value = Number(trimmed)
  return trimmed !== '' && Number.isFinite(value) && value > 0 ? value : null
}

/** Parses a CSS line-height value: unitless multiplier vs explicit length in points. */
export function parseCSSLineHeight(
  raw: string,
): { readonly kind: 'multiplier' | 'points'; readonly value: number } | null {
  const evaluated = evalMathIfPresent(raw)
  if (evaluated === null) return null
  const trimmed = evaluated.trim()
  const match = LENGTH_RE.exec(trimmed)
  if (!match) return null
  const amount = Number(match[1])
  if (!Number.isFinite(amount)) return null
  const unit = match[2]?.toLowerCase()
  if (!unit) return { kind: 'multiplier', value: round(amount) }
  if (unit === 'rem' || unit === 'em') return { kind: 'points', value: round(amount * ROOT_FONT_SIZE) }
  return { kind: 'points', value: round(amount) }
}

/** Maps a CSS font-weight keyword or numeric weight (`100`..`900`) onto NitroUI's `NitroFontWeight`. */
export function parseCSSFontWeight(raw: string): NitroFontWeight | null {
  const trimmed = raw.trim().toLowerCase()
  const keyword = FONT_WEIGHT_KEYWORDS[trimmed]
  if (keyword !== undefined) return keyword
  if (/^[1-9]00$/.test(trimmed)) {
    const num = Number(trimmed)
    if (num <= 400) return 'regular'
    if (num === 500) return 'medium'
    if (num === 600) return 'semibold'
    return 'bold'
  }
  return null
}

/** Splits a string on top-level commas, ignoring commas inside parentheses. */
export function splitTopLevelCommas(raw: string): string[] {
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

/** Splits a string on top-level whitespace, keeping parenthesized functions like `rgb(0 0 0 / 0.2)` intact. */
export function splitTopLevelSpaces(raw: string): string[] {
  const parts: string[] = []
  let depth = 0
  let start = -1
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]!
    if (ch === '(') {
      if (start === -1) start = i
      depth++
    } else if (ch === ')') {
      depth = Math.max(0, depth - 1)
    } else if ((ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') && depth === 0) {
      if (start !== -1) {
        parts.push(raw.slice(start, i))
        start = -1
      }
    } else if (start === -1) {
      start = i
    }
  }
  if (start !== -1) parts.push(raw.slice(start))
  return parts
}

export function parseBoxShadowLayer(
  raw: string,
  forceInset: boolean,
  parseLengthToken: ShadowLengthParser = parseCSSLength,
): TokenBoxShadow | typeof MISSING_VIEWPORT | null {
  const parts = splitTopLevelSpaces(raw.trim())
  if (parts.length < 2) return null
  let isInset = forceInset
  const lengths: number[] = []
  let color: PackedColor | null = null

  for (const part of parts) {
    if (part.toLowerCase() === 'inset') {
      isInset = true
      continue
    }
    const len = parseLengthToken(part)
    if (len === MISSING_VIEWPORT) return MISSING_VIEWPORT
    if (len !== null) {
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

/** Parses a CSS `box-shadow` value into `TokenBoxShadow[]`, or `null` if invalid. */
export function parseCSSBoxShadows(raw: string, forceInset = false): TokenBoxShadow[] | null {
  const trimmed = raw.trim()
  if (trimmed.toLowerCase() === 'none') return []
  const layers = splitTopLevelCommas(trimmed)
  if (layers.length === 0) return null
  const out: TokenBoxShadow[] = []
  for (const layer of layers) {
    const parsed = parseBoxShadowLayer(layer, forceInset)
    if (parsed === null || parsed === MISSING_VIEWPORT) return null
    out.push(parsed)
  }
  return out
}

export function parseDropShadowLayer(
  raw: string,
  parseLengthToken: ShadowLengthParser = parseCSSLength,
): TokenDropShadow | typeof MISSING_VIEWPORT | null {
  const parts = splitTopLevelSpaces(raw.trim())
  if (parts.length < 2) return null
  const lengths: number[] = []
  let color: PackedColor | null = null

  for (const part of parts) {
    const len = parseLengthToken(part)
    if (len === MISSING_VIEWPORT) return MISSING_VIEWPORT
    if (len !== null) {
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

/** Parses a CSS `drop-shadow` value into `TokenDropShadow[]`, or `null` if invalid. */
export function parseCSSDropShadows(raw: string): TokenDropShadow[] | null {
  const trimmed = raw.trim()
  if (trimmed.toLowerCase() === 'none') return []
  const layers = splitTopLevelCommas(trimmed)
  if (layers.length === 0) return null
  const out: TokenDropShadow[] = []
  for (const layer of layers) {
    let inner = layer.trim()
    if (inner.toLowerCase().startsWith('drop-shadow(') && inner.endsWith(')')) {
      inner = inner.slice('drop-shadow('.length, -1).trim()
    }
    const parsed = parseDropShadowLayer(inner)
    if (parsed === null || parsed === MISSING_VIEWPORT) return null
    out.push(parsed)
  }
  return out
}

function unquote(raw: string): string | null {
  if (raw.length < 2) return null
  const quote = raw[0]
  if ((quote !== '"' && quote !== "'") || raw[raw.length - 1] !== quote) return null
  let out = ''
  for (let i = 1; i < raw.length - 1; i++) {
    const ch = raw[i]!
    if (ch === '\\' && i + 1 < raw.length - 1) {
      out += raw[++i]!
    } else {
      out += ch
    }
  }
  return out
}

/** Extracts the specifier string from an `@import` prelude (`'foo'`, `"foo"`, or `url(...)`). */
export function parseImportSpecifier(prelude: string): string | null {
  const trimmed = prelude.trim()
  if (trimmed.length === 0) return null
  const quoted = unquote(trimmed)
  if (quoted !== null) return quoted
  const urlMatch = /^url\(\s*(.+?)\s*\)$/i.exec(trimmed)
  if (urlMatch) {
    const inner = urlMatch[1]!.trim()
    return unquote(inner) ?? inner
  }
  return null
}

/** Pure POSIX-style relative path resolver for cycle tracking when `resolveImport` returns a plain string. */
export function resolveRelativeImportKey(specifier: string, from?: string): string {
  const baseDir = from && from.includes('/') ? from.slice(0, from.lastIndexOf('/')) : ''
  const isAbs = baseDir.startsWith('/')
  const rawParts = [...(baseDir ? baseDir.split('/') : []), ...specifier.split('/')]
  const normalized: string[] = []
  for (const part of rawParts) {
    if (!part || part === '.') continue
    if (part === '..') {
      if (normalized.length > 0 && normalized[normalized.length - 1] !== '..') {
        normalized.pop()
      } else if (!isAbs) {
        normalized.push('..')
      }
    } else {
      normalized.push(part)
    }
  }
  return (isAbs ? '/' : '') + normalized.join('/')
}
