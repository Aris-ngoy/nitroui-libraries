import type { PackedColor } from '../color'

/** The system font weights a NitroUI `Text` can render. */
export type NitroFontWeight = 'regular' | 'medium' | 'semibold' | 'bold'

/** A view shadow, matching NitroUI's `style.boxShadow` entries. */
export interface ThemeBoxShadow {
  offsetX: number
  offsetY: number
  blurRadius?: number
  spreadDistance?: number
  inset?: boolean
  color: PackedColor
}

/** An image shadow, matching NitroUI's `Image` `style.filter[].dropShadow`. */
export interface ThemeDropShadow {
  offsetX: number
  offsetY: number
  standardDeviation?: number
  color: PackedColor
}

export interface ThemeFontSize {
  /** Font size in points. */
  fontSize: number
  /** Line height in points. */
  lineHeight?: number
}

/**
 * Design tokens NitroWind resolves classes against. All lengths are in points.
 * The defaults come from Tailwind CSS v4's `theme.css`, with `1rem = 16pt`.
 */
export interface Theme {
  /** Points per spacing step. `p-4` is `4 * spacing`. */
  spacing: number
  /** Flat color map: `red-500`, `black`, `brand`. Values are packed `0xRRGGBBAA`. */
  colors: Record<string, PackedColor>
  /** `text-*` sizes. */
  fontSize: Record<string, ThemeFontSize>
  /** `font-*` weights mapped onto NitroUI's system weights. */
  fontWeight: Record<string, NitroFontWeight>
  /** `leading-*` multipliers of the font size. */
  leading: Record<string, number>
  /** `rounded-*` radii. The empty key is plain `rounded`. */
  radius: Record<string, number>
  /** `shadow-*` box shadows. The empty key is plain `shadow`. */
  shadow: Record<string, ThemeBoxShadow[]>
  /** `inset-shadow-*` box shadows. */
  insetShadow: Record<string, ThemeBoxShadow[]>
  /** `drop-shadow-*` image shadows. */
  dropShadow: Record<string, ThemeDropShadow[]>
  /** Named widths used by `max-w-*`, `w-*` and friends, such as `md` or `7xl`. */
  container: Record<string, number>
  /** `aspect-*` ratios (width / height). */
  aspect: Record<string, number>
}

/** A CSS color string or a packed `0xRRGGBBAA` number. */
export type ColorInput = string | number

/** A color, or a scale of shades such as `{ 50: '#eef', 500: '#33f', DEFAULT: '#33f' }`. */
export type ColorScaleInput = ColorInput | { [shade: string]: ColorInput }

type WithColorInput<T> = Omit<T, 'color'> & { color: ColorInput }

/** Theme tokens as users write them. Colors may be CSS strings. */
export interface ThemeInput {
  spacing?: number
  colors?: Record<string, ColorScaleInput>
  /** A size in points, or a size with a line height. */
  fontSize?: Record<string, number | ThemeFontSize>
  fontWeight?: Record<string, NitroFontWeight>
  leading?: Record<string, number>
  radius?: Record<string, number>
  shadow?: Record<string, WithColorInput<ThemeBoxShadow>[]>
  insetShadow?: Record<string, WithColorInput<ThemeBoxShadow>[]>
  dropShadow?: Record<string, WithColorInput<ThemeDropShadow>[]>
  container?: Record<string, number>
  aspect?: Record<string, number>
}

/** Keys set directly on `theme` replace that whole group; keys under `extend` add to it. */
export interface ThemeConfig extends ThemeInput {
  extend?: ThemeInput
}
