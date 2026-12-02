import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { extractTokensFromCss } from '../scripts/generate-theme'
import { tailwindTokens } from '../src/tokens'

const require = createRequire(import.meta.url)

describe('theme generator', () => {
  test('extracts --breakpoint-* defaults from tailwindcss theme.css at 1rem = 16pt', () => {
    const css = readFileSync(require.resolve('tailwindcss/theme.css'), 'utf8')
    const extracted = extractTokensFromCss(css)
    const expected = {
      sm: 640,
      md: 768,
      lg: 1024,
      xl: 1280,
      '2xl': 1536,
    }

    expect(extracted.breakpoints).toEqual(expected)
    expect(tailwindTokens.breakpoints).toEqual(expected)
  })
})
