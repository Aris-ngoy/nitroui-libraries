import { type PackedColor, parseColor } from '../color'
import { hasVarCall } from '../variables'
import { tailwindTokens } from './tailwind.generated'
import type {
  BreakpointInput,
  ColorInput,
  ColorScaleInput,
  TokenLineHeight,
  Tokens,
  TokensConfig,
  TokensInput,
} from './types'

export * from './types'
export { tailwindTokens }

const ROOT_FONT_SIZE = 16
const BREAKPOINT_LENGTH_RE = /^(\d+(?:\.\d+)?|\.\d+)(rem|px|pt)?$/

/** Parses a breakpoint length (`rem`, `px`, `pt`, or points) into points, or `null` if invalid. */
export function parseBreakpointLength(value: number | string): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? value : null
  }
  const trimmed = value.trim()
  const match = BREAKPOINT_LENGTH_RE.exec(trimmed)
  if (!match) return null
  const amount = Number(match[1])
  if (!Number.isFinite(amount) || amount < 0) return null
  return match[2] === 'rem' ? amount * ROOT_FONT_SIZE : amount
}

function applyBreakpoints(
  base: Record<string, number>,
  input: Record<string, BreakpointInput>,
  replace: boolean,
): Record<string, number> {
  const next: Record<string, number> = replace ? {} : { ...base }
  for (const [name, raw] of Object.entries(input)) {
    if (raw === 'initial') {
      delete next[name]
      continue
    }
    const parsed = parseBreakpointLength(raw)
    if (parsed === null) {
      throw new Error(`[nitrowind] Invalid breakpoint "${String(raw)}" for "${name}".`)
    }
    next[name] = parsed
  }
  return next
}

function toColor(value: ColorInput, name: string): PackedColor {
  if (typeof value === 'number') return value >>> 0
  const parsed = parseColor(value)
  if (parsed === null) throw new Error(`[nitrowind] Invalid color "${value}" for token color "${name}".`)
  return parsed
}

function toColorToken(value: ColorInput, name: string): PackedColor | string {
  if (typeof value === 'string' && hasVarCall(value)) return value.trim()
  return toColor(value, name)
}

/** Flattens `{ brand: { 500: '#33f', DEFAULT: '#33f' } }` into `brand-500` and `brand`. */
function flattenColors(colors: Record<string, ColorScaleInput>): Record<string, PackedColor | string> {
  const flat: Record<string, PackedColor | string> = {}
  for (const [name, value] of Object.entries(colors)) {
    if (typeof value === 'object') {
      for (const [shade, shadeValue] of Object.entries(value)) {
        const key = shade === 'DEFAULT' ? name : `${name}-${shade}`
        flat[key] = toColorToken(shadeValue, key)
      }
    } else {
      flat[name] = toColorToken(value, name)
    }
  }
  return flat
}

function normalizeVarOrNumber(
  group: Record<string, number | string>,
  groupName: string,
): Record<string, number | string> {
  const out: Record<string, number | string> = {}
  for (const [key, value] of Object.entries(group)) {
    if (typeof value === 'string') {
      if (!hasVarCall(value)) {
        throw new Error(`[nitrowind] Invalid ${groupName} token "${value}" for "${key}".`)
      }
      out[key] = value.trim()
    } else {
      out[key] = value
    }
  }
  return out
}

const PERCENT_RE = /^-?\d*\.?\d+%$/

function normalizeLeading(group: Record<string, TokenLineHeight>): Record<string, TokenLineHeight> {
  const out: Record<string, TokenLineHeight> = {}
  for (const [key, value] of Object.entries(group)) {
    if (typeof value === 'string') {
      if (!hasVarCall(value)) {
        throw new Error(`[nitrowind] Invalid leading token "${value}" for "${key}".`)
      }
      out[key] = value.trim()
    } else if (typeof value === 'number') {
      out[key] = value
    } else if (
      typeof value === 'object' &&
      value !== null &&
      typeof value.points === 'number' &&
      Number.isFinite(value.points)
    ) {
      out[key] = { points: value.points }
    } else {
      throw new Error(`[nitrowind] Invalid leading token "${String(value)}" for "${key}".`)
    }
  }
  return out
}

function normalizeSpacingScale(group: Record<string, number | string>): Record<string, number | string> {
  const out: Record<string, number | string> = {}
  for (const [key, value] of Object.entries(group)) {
    if (typeof value === 'string') {
      const trimmed = value.trim()
      if (!hasVarCall(trimmed) && !PERCENT_RE.test(trimmed)) {
        throw new Error(`[nitrowind] Invalid spacingScale token "${value}" for "${key}".`)
      }
      out[key] = trimmed
    } else {
      out[key] = value
    }
  }
  return out
}

function normalize(input: TokensInput): Partial<Tokens> {
  const out: Partial<Tokens> = {}
  if (input.spacing !== undefined) {
    if (typeof input.spacing === 'string') {
      if (!hasVarCall(input.spacing)) {
        throw new Error(`[nitrowind] Invalid spacing token "${input.spacing}".`)
      }
      out.spacing = input.spacing.trim()
    } else {
      out.spacing = input.spacing
    }
  }
  if (input.spacingScale) out.spacingScale = normalizeSpacingScale(input.spacingScale)
  if (input.colors) out.colors = flattenColors(input.colors)
  if (input.fontSize) {
    out.fontSize = Object.fromEntries(
      Object.entries(input.fontSize).map(([k, v]) => {
        if (typeof v === 'string') {
          if (!hasVarCall(v)) {
            throw new Error(`[nitrowind] Invalid fontSize token "${v}" for "${k}".`)
          }
          return [k, v.trim()]
        }
        if (typeof v === 'number') return [k, { fontSize: v }]
        const fontSize = typeof v.fontSize === 'string' ? v.fontSize.trim() : v.fontSize
        if (typeof fontSize === 'string' && !hasVarCall(fontSize)) {
          throw new Error(`[nitrowind] Invalid fontSize token "${v.fontSize}" for "${k}".`)
        }
        if (v.lineHeight !== undefined) {
          const lineHeight = typeof v.lineHeight === 'string' ? v.lineHeight.trim() : v.lineHeight
          if (typeof lineHeight === 'string' && !hasVarCall(lineHeight)) {
            throw new Error(`[nitrowind] Invalid fontSize lineHeight "${v.lineHeight}" for "${k}".`)
          }
          return [k, { fontSize, lineHeight }]
        }
        return [k, { fontSize }]
      }),
    )
  }
  if (input.fontWeight) {
    out.fontWeight = Object.fromEntries(
      Object.entries(input.fontWeight).map(([k, v]) => [k, hasVarCall(v) ? v.trim() : v]),
    )
  }
  if (input.leading) out.leading = normalizeLeading(input.leading)
  if (input.radius) out.radius = normalizeVarOrNumber(input.radius, 'radius')
  if (input.container) out.container = normalizeVarOrNumber(input.container, 'container')
  if (input.aspect) out.aspect = normalizeVarOrNumber(input.aspect, 'aspect')
  if (input.shadow) {
    out.shadow = Object.fromEntries(
      Object.entries(input.shadow).map(([name, layers]) => {
        if (typeof layers === 'string') {
          if (!hasVarCall(layers)) {
            throw new Error(`[nitrowind] Invalid shadow token "${layers}" for "${name}".`)
          }
          return [name, layers.trim()]
        }
        return [name, layers.map((layer) => ({ ...layer, color: toColor(layer.color, `shadow.${name}`) }))]
      }),
    )
  }
  for (const key of ['insetShadow', 'dropShadow'] as const) {
    const group = input[key]
    if (!group) continue
    out[key] = Object.fromEntries(
      Object.entries(group).map(([name, layers]) => {
        if (typeof layers === 'string') {
          if (!hasVarCall(layers)) {
            throw new Error(`[nitrowind] Invalid ${key} token "${layers}" for "${name}".`)
          }
          return [name, layers.trim()]
        }
        return [
          name,
          (layers as { color: ColorInput }[]).map((layer) => ({
            ...layer,
            color: toColor(layer.color, `${key}.${name}`),
          })),
        ]
      }),
    ) as never
  }
  return out
}

/**
 * Builds design tokens from Tailwind's defaults. Groups set directly on `config`
 * replace the default group; groups under `config.extend` are merged into it.
 */
export function createTokens(config: TokensConfig = {}, base: Tokens = tailwindTokens): Tokens {
  const { extend, ...overrides } = config
  const replaced = normalize(overrides)
  const extended = normalize(extend ?? {})
  const tokens = { ...base, ...replaced } as Tokens
  if (overrides.breakpoints) {
    tokens.breakpoints = applyBreakpoints(base.breakpoints, overrides.breakpoints, true)
  }
  for (const key of Object.keys(extended) as (keyof Tokens)[]) {
    const value = extended[key]
    if (key === 'spacing') {
      tokens.spacing = value as number | string
    } else if (key === 'spacingScale') {
      tokens.spacingScale = { ...tokens.spacingScale, ...(value as Record<string, number | string>) }
    } else {
      ;(tokens as unknown as Record<string, object>)[key] = { ...(tokens[key] as object), ...(value as object) }
    }
  }
  if (extend?.breakpoints) {
    tokens.breakpoints = applyBreakpoints(tokens.breakpoints, extend.breakpoints, false)
  }
  return tokens
}
