/**
 * Generates src/tokens/tailwind.generated.ts from the installed tailwindcss
 * package's theme.css, so NitroWind's defaults track Tailwind's design tokens.
 *
 *   bun run generate:theme
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { formatColor, type PackedColor, parseColor } from '../src/color'
import type { NitroFontWeight, TokenBoxShadow, TokenDropShadow, Tokens } from '../src/tokens/types'

const ROOT_FONT_SIZE = 16

function evaluate(value: string): number {
  const calc = /^calc\((.+)\)$/.exec(value)
  if (calc) {
    const [a, op, b] = calc[1]!.split(/\s+/)
    const left = evaluate(a!)
    const right = evaluate(b!)
    if (op === '/') return left / right
    if (op === '*') return left * right
    throw new Error(`Unsupported calc: ${value}`)
  }
  if (value.includes('/')) {
    const [a, b] = value.split('/').map((part) => Number(part.trim()))
    return a! / b!
  }
  if (value.endsWith('rem')) return Number(value.slice(0, -3)) * ROOT_FONT_SIZE
  if (value.endsWith('px')) return Number(value.slice(0, -2))
  const number = Number(value)
  if (!Number.isFinite(number)) throw new Error(`Not a number: ${value}`)
  return number
}

function color(value: string): PackedColor {
  const parsed = parseColor(value)
  if (parsed === null) throw new Error(`Unsupported color: ${value}`)
  return parsed
}

/** Tokens under `--<prefix>-*`, excluding nested groups such as `--text-shadow-*` under `--text-*`. */
function group(tokens: Map<string, string>, prefix: string, exclude: string[] = []): [string, string][] {
  return [...tokens]
    .filter(([name]) => name.startsWith(`${prefix}-`) && !name.includes('--'))
    .filter(([name]) => !exclude.some((nested) => name.startsWith(`${prefix}-${nested}-`)))
    .map(([name, value]) => [name.slice(prefix.length + 1), value])
}

/** Splits on top-level commas, ignoring commas inside parentheses. */
function splitTopLevel(value: string): string[] {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < value.length; i++) {
    const char = value[i]
    if (char === '(') depth++
    else if (char === ')') depth--
    else if (char === ',' && depth === 0) {
      parts.push(value.slice(start, i).trim())
      start = i + 1
    }
  }
  parts.push(value.slice(start).trim())
  return parts
}

function parseShadowLayer(layer: string): { inset: boolean; lengths: number[]; color: PackedColor } {
  const colorStart = layer.search(/(rgb|oklch|hsl|#)/)
  const head = (colorStart === -1 ? layer : layer.slice(0, colorStart)).trim().split(/\s+/)
  const inset = head[0] === 'inset'
  const lengths = head.slice(inset ? 1 : 0).map((length) => (length === '0' ? 0 : evaluate(length)))
  return { inset, lengths, color: color(colorStart === -1 ? 'black' : layer.slice(colorStart)) }
}

function boxShadows(value: string): TokenBoxShadow[] {
  return splitTopLevel(value).map((layer) => {
    const { inset, lengths, color } = parseShadowLayer(layer)
    const [offsetX = 0, offsetY = 0, blurRadius = 0, spreadDistance = 0] = lengths
    return { offsetX, offsetY, blurRadius, spreadDistance, ...(inset ? { inset } : {}), color }
  })
}

function dropShadows(value: string): TokenDropShadow[] {
  return splitTopLevel(value).map((layer) => {
    const { lengths, color } = parseShadowLayer(layer)
    const [offsetX = 0, offsetY = 0, blur = 0] = lengths
    // CSS drop-shadow blur is twice the Gaussian standard deviation.
    return { offsetX, offsetY, standardDeviation: blur / 2, color }
  })
}

const weightMap: Record<string, NitroFontWeight> = {
  thin: 'regular',
  extralight: 'regular',
  light: 'regular',
  normal: 'regular',
  medium: 'medium',
  semibold: 'semibold',
  bold: 'bold',
  extrabold: 'bold',
  black: 'bold',
}

export function extractTokensFromCss(css: string): Tokens {
  const tokens = new Map<string, string>()
  for (const match of css.matchAll(/--([a-z0-9-]+(?:--[a-z-]+)?)\s*:\s*([^;]+);/gi)) {
    tokens.set(match[1]!, match[2]!.trim())
  }

  return {
    spacing: evaluate(tokens.get('spacing')!),
    colors: {
      // Tailwind provides `transparent` as a built-in rather than a theme token.
      transparent: color('transparent'),
      ...Object.fromEntries(group(tokens, 'color').map(([name, value]) => [name, color(value)])),
    },
    fontSize: Object.fromEntries(
      group(tokens, 'text', ['shadow']).map(([name, value]) => {
        const fontSize = evaluate(value)
        const lineHeight = tokens.get(`text-${name}--line-height`)
        return [name, { fontSize, ...(lineHeight ? { lineHeight: round(fontSize * evaluate(lineHeight)) } : {}) }]
      }),
    ),
    fontWeight: Object.fromEntries(group(tokens, 'font-weight').map(([name]) => [name, weightMap[name] ?? 'regular'])),
    leading: Object.fromEntries(group(tokens, 'leading').map(([name, value]) => [name, evaluate(value)])),
    radius: {
      none: 0,
      // Tailwind v4's bare `rounded` is 0.25rem.
      '': 4,
      ...Object.fromEntries(group(tokens, 'radius').map(([name, value]) => [name, evaluate(value)])),
      full: 9999,
    },
    shadow: {
      // Tailwind v4's bare `shadow` is the same as `shadow-sm`.
      '': boxShadows(tokens.get('shadow-sm')!),
      ...Object.fromEntries(group(tokens, 'shadow').map(([name, value]) => [name, boxShadows(value)])),
      none: [],
    },
    insetShadow: {
      ...Object.fromEntries(group(tokens, 'inset-shadow').map(([name, value]) => [name, boxShadows(value)])),
      none: [],
    },
    dropShadow: {
      ...Object.fromEntries(group(tokens, 'drop-shadow').map(([name, value]) => [name, dropShadows(value)])),
      none: [],
    },
    container: Object.fromEntries(group(tokens, 'container').map(([name, value]) => [name, evaluate(value)])),
    aspect: {
      square: 1,
      ...Object.fromEntries(group(tokens, 'aspect').map(([name, value]) => [name, evaluate(value)])),
    },
    breakpoints: Object.fromEntries(group(tokens, 'breakpoint').map(([name, value]) => [name, evaluate(value)])),
  }
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000
}

if (import.meta.main) {
  const require = createRequire(import.meta.url)
  const themePath = require.resolve('tailwindcss/theme.css')
  const { version } = require('tailwindcss/package.json') as { version: string }
  const css = readFileSync(themePath, 'utf8')
  const defaultTokens = extractTokensFromCss(css)

  // Print colors as hex literals so the generated file is reviewable.
  const body = JSON.stringify(defaultTokens, null, 2).replace(
    /"color": (\d+)/g,
    (_, value: string) => `"color": 0x${formatColor(Number(value)).slice(1)}`,
  )
  const colorsBody = Object.entries(defaultTokens.colors)
    .map(([name, value]) =>
      typeof value === 'number'
        ? `    ${JSON.stringify(name)}: 0x${formatColor(value).slice(1)},`
        : `    ${JSON.stringify(name)}: ${JSON.stringify(value)},`,
    )
    .join('\n')
  const output = body.replace(/"colors": \{[^}]*\}/, `"colors": {\n${colorsBody}\n  }`)

  const outPath = join(import.meta.dir, '../src/tokens/tailwind.generated.ts')
  writeFileSync(
    outPath,
    `// Generated by scripts/generate-theme.ts from tailwindcss@${version} theme.css. Do not edit.\n` +
      `// Lengths are in points (1rem = ${ROOT_FONT_SIZE}pt). Colors are packed 0xRRGGBBAA.\n` +
      `import type { Tokens } from './types'\n\n` +
      `export const tailwindTokens: Tokens = ${output}\n`,
  )
  console.log(`Wrote ${outPath} from tailwindcss@${version}`)
}
