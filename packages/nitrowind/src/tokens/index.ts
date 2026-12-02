import { parseColor, type PackedColor } from '../color'
import { tailwindTokens } from './tailwind.generated'
import type { BreakpointInput, ColorInput, ColorScaleInput, Tokens, TokensConfig, TokensInput } from './types'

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

/** Flattens `{ brand: { 500: '#33f', DEFAULT: '#33f' } }` into `brand-500` and `brand`. */
function flattenColors(colors: Record<string, ColorScaleInput>): Record<string, PackedColor> {
  const flat: Record<string, PackedColor> = {}
  for (const [name, value] of Object.entries(colors)) {
    if (typeof value === 'object') {
      for (const [shade, shadeValue] of Object.entries(value)) {
        const key = shade === 'DEFAULT' ? name : `${name}-${shade}`
        flat[key] = toColor(shadeValue, key)
      }
    } else {
      flat[name] = toColor(value, name)
    }
  }
  return flat
}

function normalize(input: TokensInput): Partial<Tokens> {
  const out: Partial<Tokens> = {}
  if (input.spacing !== undefined) out.spacing = input.spacing
  if (input.colors) out.colors = flattenColors(input.colors)
  if (input.fontSize) {
    out.fontSize = Object.fromEntries(
      Object.entries(input.fontSize).map(([k, v]) => [k, typeof v === 'number' ? { fontSize: v } : v]),
    )
  }
  if (input.fontWeight) out.fontWeight = input.fontWeight
  if (input.leading) out.leading = input.leading
  if (input.radius) out.radius = input.radius
  if (input.container) out.container = input.container
  if (input.aspect) out.aspect = input.aspect
  for (const key of ['shadow', 'insetShadow', 'dropShadow'] as const) {
    const group = input[key]
    if (!group) continue
    out[key] = Object.fromEntries(
      Object.entries(group).map(([name, layers]) => [
        name,
        (layers as { color: ColorInput }[]).map((layer) => ({ ...layer, color: toColor(layer.color, `${key}.${name}`) })),
      ]),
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
      tokens.spacing = value as number
    } else {
      ;(tokens as unknown as Record<string, object>)[key] = { ...(tokens[key] as object), ...(value as object) }
    }
  }
  if (extend?.breakpoints) {
    tokens.breakpoints = applyBreakpoints(tokens.breakpoints, extend.breakpoints, false)
  }
  return tokens
}
