/**
 * Color parsing for NitroWind. NitroUI's native views take colors as packed
 * `0xRRGGBBAA` numbers, so every color a class produces ends up in that form.
 */

/** A packed `0xRRGGBBAA` sRGB color. */
export type PackedColor = number

const NAMED: Record<string, PackedColor> = {
  transparent: 0x00000000,
  black: 0x000000ff,
  white: 0xffffffff,
}

function clampByte(value: number): number {
  return Math.min(255, Math.max(0, Math.round(value)))
}

/** Packs 0-255 channels and a 0-1 alpha into `0xRRGGBBAA`. */
export function packColor(r: number, g: number, b: number, a = 1): PackedColor {
  // `>>> 0` keeps the result an unsigned 32-bit integer.
  return ((clampByte(r) << 24) | (clampByte(g) << 16) | (clampByte(b) << 8) | clampByte(a * 255)) >>> 0
}

/** Replaces the alpha of a packed color. `alpha` is 0-1. */
export function withAlpha(color: PackedColor, alpha: number): PackedColor {
  return ((color & 0xffffff00) | clampByte(alpha * 255)) >>> 0
}

/** Multiplies the existing alpha of a packed color by `alpha` (0-1). */
export function multiplyAlpha(color: PackedColor, alpha: number): PackedColor {
  return withAlpha(color, ((color & 0xff) / 255) * alpha)
}

function parseHex(hex: string): PackedColor | null {
  if (!/^[0-9a-f]+$/i.test(hex)) return null
  switch (hex.length) {
    case 3:
    case 4: {
      const [r, g, b, a = 'f'] = hex
      return parseHex(`${r}${r}${g}${g}${b}${b}${a}${a}`)
    }
    case 6:
      return (Number.parseInt(hex, 16) * 0x100 + 0xff) >>> 0
    case 8:
      return Number.parseInt(hex, 16) >>> 0
    default:
      return null
  }
}

/** Parses a CSS number or percentage. `percentScale` is what 100% maps to. */
function parseComponent(token: string, percentScale: number): number | null {
  if (token === 'none') return 0
  const isPercent = token.endsWith('%')
  const value = Number(isPercent ? token.slice(0, -1) : token)
  if (!Number.isFinite(value)) return null
  return isPercent ? (value / 100) * percentScale : value
}

/** Splits `rgb(1 2 3 / 50%)` or `rgb(1, 2, 3, 0.5)` arguments into channels and alpha. */
function splitArgs(args: string): { channels: string[]; alpha?: string } | null {
  const [main = '', alpha, extra] = args.split('/').map((part) => part.trim())
  if (extra !== undefined) return null
  const channels = main.split(/[\s,]+/).filter(Boolean)
  if (alpha === undefined && channels.length === 4) {
    return { channels: channels.slice(0, 3), alpha: channels[3] }
  }
  if (channels.length !== 3) return null
  return { channels, alpha }
}

function linearToSrgb(channel: number): number {
  const abs = Math.abs(channel)
  const encoded = abs <= 0.0031308 ? abs * 12.92 : 1.055 * abs ** (1 / 2.4) - 0.055
  return Math.sign(channel) * encoded
}

/** Converts OKLCH to 0-255 sRGB channels, clamping colors outside the sRGB gamut. */
export function oklchToRgb(l: number, c: number, h: number): [number, number, number] {
  const hue = (h * Math.PI) / 180
  const a = c * Math.cos(hue)
  const b = c * Math.sin(hue)

  const l_ = l + 0.3963377774 * a + 0.2158037573 * b
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b
  const s_ = l - 0.0894841775 * a - 1.291485548 * b
  const L = l_ ** 3
  const M = m_ ** 3
  const S = s_ ** 3

  const r = 4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S
  const g = -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S
  const bl = -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S
  return [r, g, bl].map((v) => clampByte(linearToSrgb(Math.min(1, Math.max(0, v))) * 255)) as [
    number,
    number,
    number,
  ]
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const k = (n: number) => (n + h / 30) % 12
  const a = s * Math.min(l, 1 - l)
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  return [f(0) * 255, f(8) * 255, f(4) * 255]
}

/**
 * Parses a CSS color into a packed `0xRRGGBBAA` number.
 * Supports hex (3, 4, 6 or 8 digits), `rgb()`/`rgba()`, `hsl()`/`hsla()`,
 * `oklch()`, and the keywords `transparent`, `black` and `white`.
 * Returns `null` when the color can't be parsed.
 */
export function parseColor(input: string): PackedColor | null {
  const color = input.trim().toLowerCase()
  const named = NAMED[color]
  if (named !== undefined) return named
  if (color.startsWith('#')) return parseHex(color.slice(1))

  const fn = /^([a-z]+)\((.*)\)$/.exec(color)
  if (fn === null) return null
  const [, name, rawArgs = ''] = fn
  const args = splitArgs(rawArgs)
  if (args === null) return null
  const alpha = args.alpha === undefined ? 1 : parseComponent(args.alpha, 1)
  if (alpha === null) return null

  switch (name) {
    case 'rgb':
    case 'rgba': {
      const [r, g, b] = args.channels.map((c) => parseComponent(c, 255))
      if (r == null || g == null || b == null) return null
      return packColor(r, g, b, alpha)
    }
    case 'hsl':
    case 'hsla': {
      const [h, s, l] = [
        parseComponent(args.channels[0]!.replace(/deg$/, ''), 360),
        parseComponent(args.channels[1]!, 1),
        parseComponent(args.channels[2]!, 1),
      ]
      if (h == null || s == null || l == null) return null
      // Unitless saturation and lightness are treated as percentages, as in modern CSS.
      const sat = args.channels[1]!.endsWith('%') ? s : s / 100
      const light = args.channels[2]!.endsWith('%') ? l : l / 100
      const [r, g, b] = hslToRgb(((h % 360) + 360) % 360, sat, light)
      return packColor(r, g, b, alpha)
    }
    case 'oklch': {
      const [l, c, h] = [
        parseComponent(args.channels[0]!, 1),
        parseComponent(args.channels[1]!, 0.4),
        parseComponent(args.channels[2]!.replace(/deg$/, ''), 360),
      ]
      if (l == null || c == null || h == null) return null
      const [r, g, b] = oklchToRgb(l, c, h)
      return packColor(r, g, b, alpha)
    }
    default:
      return null
  }
}

/** Formats a packed color as `#rrggbbaa`, mostly for debugging and tests. */
export function formatColor(color: PackedColor): string {
  return `#${color.toString(16).padStart(8, '0')}`
}
