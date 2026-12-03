import type { PackedColor } from '../color'

/** The system font weights a NitroUI `Text` can render. */
export type NitroFontWeight = 'regular' | 'medium' | 'semibold' | 'bold'

/** A view shadow, matching NitroUI's `style.boxShadow` entries. */
export interface TokenBoxShadow {
  offsetX: number
  offsetY: number
  blurRadius?: number
  spreadDistance?: number
  inset?: boolean
  color: PackedColor
}

/** An image shadow, matching NitroUI's `Image` `style.filter[].dropShadow`. */
export interface TokenDropShadow {
  offsetX: number
  offsetY: number
  standardDeviation?: number
  color: PackedColor
}

export interface TokenFontSize {
  /** Font size in points, or a `var(...)` expression. */
  fontSize: number | string
  /** Line height in points, or a `var(...)` expression. */
  lineHeight?: number | string
}

/** A `leading-*` token value: a unitless multiplier, an explicit point value (`{ points }`), or a `var(...)` expression. */
export type TokenLineHeight = number | { points: number } | string

/**
 * Design tokens NitroWind resolves classes against. All lengths are in points.
 * The defaults come from Tailwind CSS v4's `theme.css`, with `1rem = 16pt`.
 */
export interface Tokens {
  /** Points per spacing step, or a `var(...)` expression. `p-4` is `4 * spacing`. */
  spacing: number | string
  /** Optional named per-key spacing overrides (`--spacing-<key>`), checked before `n * spacing`. */
  spacingScale?: Record<string, number | string>
  /** Flat color map: `red-500`, `black`, `brand`. Values are packed `0xRRGGBBAA` or a `var(...)` expression. */
  colors: Record<string, PackedColor | string>
  /** `text-*` sizes, or a `var(...)` expression. */
  fontSize: Record<string, TokenFontSize | string>
  /** `font-*` weights mapped onto NitroUI's system weights, or a `var(...)` expression. */
  fontWeight: Record<string, NitroFontWeight | string>
  /** `leading-*` multipliers of the font size, explicit point values (`{ points }`), or `var(...)` expressions. */
  leading: Record<string, TokenLineHeight>
  /** `rounded-*` radii, or a `var(...)` expression. The empty key is plain `rounded`. */
  radius: Record<string, number | string>
  /** `shadow-*` box shadows, or a `var(...)` expression. The empty key is plain `shadow`. */
  shadow: Record<string, TokenBoxShadow[] | string>
  /** `inset-shadow-*` box shadows, or a `var(...)` expression. */
  insetShadow: Record<string, TokenBoxShadow[] | string>
  /** `drop-shadow-*` image shadows, or a `var(...)` expression. */
  dropShadow: Record<string, TokenDropShadow[] | string>
  /** Named widths used by `max-w-*`, `w-*` and friends, such as `md` or `7xl`, or a `var(...)` expression. */
  container: Record<string, number | string>
  /** `aspect-*` ratios (width / height), or a `var(...)` expression. */
  aspect: Record<string, number | string>
  /** Minimum viewport widths in points for responsive variants such as `sm:` and `max-md:`. */
  breakpoints: Record<string, number>
}

/** A breakpoint width in points, a CSS length (`rem`, `px`, `pt`), or `'initial'` to remove a default. */
export type BreakpointInput = number | 'initial' | (string & {})

/** A CSS color string or a packed `0xRRGGBBAA` number. */
export type ColorInput = string | number

/** A color, or a scale of shades such as `{ 50: '#eef', 500: '#33f', DEFAULT: '#33f' }`. */
export type ColorScaleInput = ColorInput | { [shade: string]: ColorInput }

type WithColorInput<T> = Omit<T, 'color'> & { color: ColorInput }

/** Design tokens as users write them. Colors may be CSS strings. */
export interface TokensInput {
  spacing?: number | string
  spacingScale?: Record<string, number | string>
  colors?: Record<string, ColorScaleInput>
  /** A size in points, a size with a line height, or a `var(...)` expression. */
  fontSize?: Record<string, number | string | TokenFontSize>
  fontWeight?: Record<string, NitroFontWeight | (string & {})>
  leading?: Record<string, TokenLineHeight>
  radius?: Record<string, number | string>
  shadow?: Record<string, WithColorInput<TokenBoxShadow>[] | string>
  insetShadow?: Record<string, WithColorInput<TokenBoxShadow>[] | string>
  dropShadow?: Record<string, WithColorInput<TokenDropShadow>[] | string>
  container?: Record<string, number | string>
  aspect?: Record<string, number | string>
  breakpoints?: Record<string, BreakpointInput>
}

/** Keys set directly on `tokens` replace that whole group; keys under `extend` add to it. */
export interface TokensConfig extends TokensInput {
  extend?: TokensInput
}
