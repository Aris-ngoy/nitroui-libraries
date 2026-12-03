import { describe, expect, it } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createNitroWind } from '../src/core'
import { parseCSS } from '../src/css'
import { nitroWindPlugin, type PluginContext } from '../src/plugin'

const REPO_ROOT = path.resolve(import.meta.dir, '../../..')
const EXAMPLE_CSS_PATH = path.join(REPO_ROOT, 'apps/NitroWindExample/src/global.css')
const EXAMPLE_THEME_TS_PATH = path.join(REPO_ROOT, 'apps/NitroWindExample/src/theme.ts')

describe('NitroWindExample global.css', () => {
  it('parses cleanly in strict mode with zero warnings', () => {
    const css = readFileSync(EXAMPLE_CSS_PATH, 'utf8')
    const config = parseCSS(css, { filename: EXAMPLE_CSS_PATH, strict: true })

    expect(config.warnings).toEqual([])
    expect(config.imports).toEqual(['tailwindcss', 'nitrowind'])
    expect(Object.keys(config.themes).sort()).toEqual(['dark', 'ocean', 'premium'])
    expect(config.themes.premium?.colorScheme).toBe('dark')
    expect(config.themes.ocean?.colorScheme).toBe('light')
  })

  it('stays byte-for-byte in sync with apps/NitroWindExample/src/theme.ts', () => {
    const css = readFileSync(EXAMPLE_CSS_PATH, 'utf8')
    const themeTs = readFileSync(EXAMPLE_THEME_TS_PATH, 'utf8')
    const match = /export const globalCSS = `([\s\S]*)`\s*$/.exec(themeTs)

    expect(match).not.toBeNull()
    expect(match?.[1]).toBe(css)
  })

  it('compiles through nitrowind/plugin and emits theme and variable types', () => {
    const tempDir = mkdtempSync(path.join(tmpdir(), 'nitrowind-example-plugin-'))
    try {
      const dtsPath = path.join(tempDir, 'nitrowind.d.ts')
      const plugin = nitroWindPlugin(
        { root: path.join(REPO_ROOT, 'apps/NitroWindExample'), platform: 'ios', mode: 'development' },
        { dts: dtsPath, strict: true },
      )

      const watched: string[] = []
      const warnings: string[] = []
      const ctx: PluginContext = {
        addWatchFile: (id) => watched.push(id),
        warn: (msg) => warnings.push(msg),
        error: (msg) => {
          throw new Error(msg)
        },
      }

      const result = plugin.load.call(ctx, EXAMPLE_CSS_PATH)
      expect(result).not.toBeNull()
      expect(result?.moduleType).toBe('js')
      expect(warnings).toEqual([])
      expect(watched).toEqual([EXAMPLE_CSS_PATH])

      const dts = readFileSync(dtsPath, 'utf8')
      expect(dts).toContain('/// <reference types="nitrowind/css" />')
      expect(dts).toContain('ocean: true')
      expect(dts).toContain('premium: true')
      expect(dts).toContain("'--color-primary': string")
      expect(dts).toContain("'--radius-card': string")
      expect(dts).toContain("'--alpha-tint': string")
    } finally {
      rmSync(tempDir, { recursive: true, force: true })
    }
  })

  it('resolves example tokens, variables, and themes identically to JS configuration', () => {
    const css = readFileSync(EXAMPLE_CSS_PATH, 'utf8')
    const nw = createNitroWind({ css })

    expect(nw.getCSSVariable('--color-primary')).toBe('#4f46e5')
    expect(nw.getCSSVariable('--accent-alias', 'light')).toBe('#4f46e5')
    expect(nw.getCSSVariable('--accent-alias', 'premium')).toBe('#f59e0b')
    expect(nw.getCSSVariable('--surface', 'ocean')).toBe('#f0fdfa')

    const lightCard = nw.resolve('bg-primary rounded-card rounded-chip bg-(--brand)/(--alpha-tint)', {
      theme: 'light',
      colorScheme: 'light',
    })
    expect(lightCard.style?.cornerRadius).toBe(10)
    expect(lightCard.style?.background).toBe(0x4f46e533)

    const premiumCard = nw.resolve('rounded-card bg-(--surface)', { theme: 'premium', colorScheme: 'dark' })
    expect(premiumCard.style?.cornerRadius).toBe(16)
    expect(premiumCard.style?.background).toBe(0x1c1917ff)
  })
})
