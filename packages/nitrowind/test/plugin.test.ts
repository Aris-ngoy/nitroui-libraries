import { afterEach, describe, expect, test } from 'bun:test'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseColor } from '../src/color'
import { createNitroWind } from '../src/core'
import type { NitroWindCSSConfig } from '../src/css'
import defaultExport, { type BundlerPluginContext, nitroWindPlugin, type PluginContext } from '../src/plugin'

function evalDefaultExport(code: string): NitroWindCSSConfig {
  const match = /^export default ([\s\S]+);\s*$|^export default ([\s\S]+?)\s*$/.exec(code)
  if (!match) {
    throw new Error(`Expected pure "export default <json>" module, got:\n${code}`)
  }
  const expr = (match[1] ?? match[2])!
  return JSON.parse(expr) as NitroWindCSSConfig
}

class PluginBuildError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PluginBuildError'
  }
}

function createMockPluginContext() {
  const watchedFiles: string[] = []
  const warnings: string[] = []
  const errors: string[] = []
  const ctx: PluginContext = {
    addWatchFile(id: string) {
      watchedFiles.push(id)
    },
    warn(message: string) {
      warnings.push(message)
    },
    error(message: string): never {
      errors.push(message)
      throw new PluginBuildError(message)
    },
  }
  return { ctx, watchedFiles, warnings, errors }
}

const tempDirs: string[] = []

function createTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'nitrowind-plugin-test-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

function createBundlerContext(root: string): BundlerPluginContext {
  return {
    root,
    platform: 'ios',
    mode: 'development',
  }
}

describe('nitrowind/plugin', () => {
  test('exports default factory identical to named nitroWindPlugin and ignores non-CSS and virtual IDs', () => {
    expect(defaultExport).toBe(nitroWindPlugin)

    const root = createTempDir()
    const plugin = nitroWindPlugin(createBundlerContext(root))
    expect(plugin.name).toBe('nitrowind')

    const { ctx, watchedFiles, warnings, errors } = createMockPluginContext()
    expect(plugin.load.call(ctx, join(root, 'index.ts'))).toBeNull()
    expect(plugin.load.call(ctx, join(root, 'App.tsx'))).toBeNull()
    expect(plugin.load.call(ctx, join(root, 'styles.scss'))).toBeNull()
    expect(plugin.load.call(ctx, join(root, '.css'))).toBeNull()
    expect(plugin.load.call(ctx, '\0virtual:global.css')).toBeNull()
    expect(watchedFiles).toEqual([])
    expect(warnings).toEqual([])
    expect(errors).toEqual([])
  })

  test('compiles .css files at build time into a pure JS default export usable by createNitroWind', () => {
    const root = createTempDir()
    const cssPath = join(root, 'global.css')
    writeFileSync(
      cssPath,
      `
@import 'tailwindcss';
@import 'nitrowind';

@theme {
  --color-brand: #3b82f6;
  --radius-card: 12px;
}

@layer theme {
  :root {
    @variant light {
      --color-surface: #ffffff;
    }
    @variant dark {
      --color-surface: #111827;
    }
    @variant ocean {
      color-scheme: dark;
      --color-surface: #0f172a;
    }
  }
}
`,
    )

    const plugin = nitroWindPlugin(createBundlerContext(root), { dts: false })
    const { ctx, watchedFiles, warnings, errors } = createMockPluginContext()
    const result = plugin.load.call(ctx, `${cssPath}?import#section`)

    expect(result).not.toBeNull()
    expect(result!.moduleType).toBe('js')
    expect(result!.code.startsWith('export default ')).toBe(true)
    expect(watchedFiles).toEqual([cssPath])
    expect(warnings).toEqual([])
    expect(errors).toEqual([])

    const config = evalDefaultExport(result!.code)
    expect(config.imports).toEqual(['tailwindcss', 'nitrowind'])

    const nw = createNitroWind({ css: config })
    expect(nw.resolve('bg-brand rounded-card').style).toEqual({
      background: parseColor('#3b82f6')!,
      cornerRadius: 12,
    })
    expect(nw.resolve('bg-surface', { theme: 'light', colorScheme: 'light' }).style).toEqual({
      background: parseColor('#ffffff')!,
    })
    expect(nw.resolve('bg-surface', { theme: 'ocean', colorScheme: 'dark' }).style).toEqual({
      background: parseColor('#0f172a')!,
    })
  })

  test('reports missing entry CSS file via this.error', () => {
    const root = createTempDir()
    const missingPath = join(root, 'does-not-exist.css')
    const plugin = nitroWindPlugin(createBundlerContext(root), { dts: false })
    const { ctx, errors } = createMockPluginContext()

    expect(() => plugin.load.call(ctx, missingPath)).toThrow(PluginBuildError)
    expect(errors).toHaveLength(1)
    expect(errors[0]).toContain('does-not-exist.css')
  })

  test('resolves nested relative @imports recursively and registers watch files for every imported file', () => {
    const root = createTempDir()
    mkdirSync(join(root, 'styles/tokens'), { recursive: true })
    mkdirSync(join(root, 'themes'), { recursive: true })

    const sharedPath = join(root, 'styles/tokens/shared.css')
    const tokensPath = join(root, 'styles/tokens/index.css')
    const oceanPath = join(root, 'themes/ocean.css')
    const entryPath = join(root, 'global.css')

    writeFileSync(sharedPath, '@theme { --spacing-gutter: 20px; }\n')
    writeFileSync(
      tokensPath,
      `
@import './shared.css';
@import '../../themes/ocean.css';
@theme {
  --color-accent: #10b981;
}
`,
    )
    writeFileSync(
      oceanPath,
      `
@import '../styles/tokens/shared.css';
@layer theme {
  :root {
    @variant light {
      --color-surface: #f8fafc;
    }
    @variant dark {
      --color-surface: #020617;
    }
    @variant ocean {
      color-scheme: dark;
      --color-surface: #0c4a6e;
    }
  }
}
`,
    )
    writeFileSync(entryPath, `@import 'nitrowind';\n@import './styles/tokens/index.css';\n`)

    const plugin = nitroWindPlugin(createBundlerContext(root), { dts: false })
    const { ctx, watchedFiles, warnings, errors } = createMockPluginContext()
    const result = plugin.load.call(ctx, entryPath)

    expect(result).not.toBeNull()
    expect(warnings).toEqual([])
    expect(errors).toEqual([])
    // Entry + every nested import, deduplicated even though shared.css was imported twice in a diamond.
    expect(watchedFiles).toEqual([entryPath, tokensPath, sharedPath, oceanPath])

    const config = evalDefaultExport(result!.code)
    const nw = createNitroWind({ css: config })
    expect(nw.resolve('p-gutter bg-accent').layout).toEqual({ padding: 20 })
    expect(nw.resolve('bg-accent').style).toEqual({ background: parseColor('#10b981')! })
    expect(nw.resolve('bg-surface', { theme: 'ocean', colorScheme: 'dark' }).style).toEqual({
      background: parseColor('#0c4a6e')!,
    })
  })

  test('reports circular @imports via this.error', () => {
    const root = createTempDir()
    const aPath = join(root, 'a.css')
    const bPath = join(root, 'b.css')
    writeFileSync(aPath, "@import './b.css';\n")
    writeFileSync(bPath, "@import './a.css';\n")

    const plugin = nitroWindPlugin(createBundlerContext(root), { dts: false })
    const { ctx, errors } = createMockPluginContext()

    expect(() => plugin.load.call(ctx, aPath)).toThrow(PluginBuildError)
    expect(errors).toHaveLength(1)
    expect(errors[0]).toContain('Circular @import')
  })

  test('reports missing @import target via this.error', () => {
    const root = createTempDir()
    const entryPath = join(root, 'global.css')
    writeFileSync(entryPath, "@import './missing.css';\n")

    const plugin = nitroWindPlugin(createBundlerContext(root), { dts: false })
    const { ctx, errors } = createMockPluginContext()

    expect(() => plugin.load.call(ctx, entryPath)).toThrow(PluginBuildError)
    expect(errors).toHaveLength(1)
    expect(errors[0]).toContain('./missing.css')
  })

  test('forwards parse warnings with file:line:col via this.warn and escalates them in strict mode', () => {
    const root = createTempDir()
    const cssPath = join(root, 'global.css')
    writeFileSync(
      cssPath,
      `
@theme {
  --color-brand: #3b82f6;
}
.btn:hover {
  cursor: pointer;
}
`,
    )

    // Non-strict: warns and still emits compiled module.
    const lenientPlugin = nitroWindPlugin(createBundlerContext(root), { dts: false })
    const lenient = createMockPluginContext()
    const result = lenientPlugin.load.call(lenient.ctx, cssPath)
    expect(result).not.toBeNull()
    expect(lenient.errors).toEqual([])
    expect(lenient.warnings.length).toBeGreaterThan(0)
    expect(lenient.warnings[0]).toContain(cssPath)
    expect(lenient.warnings[0]).toMatch(/:\d+:\d+/)

    // Strict: escalates warning to this.error without emitting duplicate this.warn.
    const strictPlugin = nitroWindPlugin(createBundlerContext(root), { dts: false, strict: true })
    const strict = createMockPluginContext()
    expect(() => strictPlugin.load.call(strict.ctx, cssPath)).toThrow(PluginBuildError)
    expect(strict.warnings).toEqual([])
    expect(strict.errors).toHaveLength(1)
    expect(strict.errors[0]).toContain(cssPath)
  })

  test('forwards CSSParseError hard failures via this.error', () => {
    const root = createTempDir()
    const cssPath = join(root, 'broken.css')
    writeFileSync(
      cssPath,
      `
@layer theme {
  :root {
    @variant neon {
      color-scheme: rainbow;
      --color-brand: #ff00ff;
    }
  }
}
`,
    )

    const plugin = nitroWindPlugin(createBundlerContext(root), { dts: false })
    const { ctx, errors } = createMockPluginContext()

    expect(() => plugin.load.call(ctx, cssPath)).toThrow(PluginBuildError)
    expect(errors).toHaveLength(1)
    expect(errors[0]).toContain('color-scheme')
    expect(errors[0]).toContain(cssPath)
  })

  test('generates deterministic nitrowind.d.ts at context.root by default', () => {
    const root = createTempDir()
    const cssPath = join(root, 'global.css')
    writeFileSync(
      cssPath,
      `
@theme {
  --color-zebra: #111111;
  --color-alpha: #222222;
}

@layer theme {
  :root {
    --radius-card: 12px;
    @variant light {
      --color-surface: #ffffff;
    }
    @variant dark {
      --color-surface: #09090b;
    }
    @variant sunset {
      color-scheme: light;
      --color-surface: #fff7ed;
    }
    @variant high-contrast {
      color-scheme: dark;
      --color-surface: #000000;
    }
  }
}
`,
    )

    const plugin = nitroWindPlugin(createBundlerContext(root))
    const { ctx } = createMockPluginContext()
    plugin.load.call(ctx, cssPath)

    const dtsPath = join(root, 'nitrowind.d.ts')
    expect(existsSync(dtsPath)).toBe(true)
    const content = readFileSync(dtsPath, 'utf8')
    expect(content).toBe(
      [
        '/// <reference types="nitrowind/css" />',
        '// Auto-generated by nitrowind/plugin. Do not edit manually.',
        'export {}',
        '',
        "declare module 'nitrowind' {",
        '  interface NitroWindThemes {',
        "    'high-contrast': true",
        '    sunset: true',
        '  }',
        '  interface NitroWindVariables {',
        "    '--color-alpha': string",
        "    '--color-surface': string",
        "    '--color-zebra': string",
        "    '--radius-card': string",
        '  }',
        '}',
        '',
      ].join('\n'),
    )
  })

  test('supports custom nested dts path and dts: false', () => {
    const root = createTempDir()
    const cssPath = join(root, 'global.css')
    writeFileSync(cssPath, '@theme { --color-brand: #3b82f6; }\n')

    // dts: false writes nothing.
    const disabledPlugin = nitroWindPlugin(createBundlerContext(root), { dts: false })
    disabledPlugin.load.call(createMockPluginContext().ctx, cssPath)
    expect(existsSync(join(root, 'nitrowind.d.ts'))).toBe(false)

    // Nested custom path creates parent directories.
    const nestedPlugin = nitroWindPlugin(createBundlerContext(root), { dts: 'src/types/nitrowind.d.ts' })
    nestedPlugin.load.call(createMockPluginContext().ctx, cssPath)
    const nestedDtsPath = join(root, 'src/types/nitrowind.d.ts')
    expect(existsSync(nestedDtsPath)).toBe(true)
    expect(readFileSync(nestedDtsPath, 'utf8')).toContain("'--color-brand': string")
  })

  test('skips rewriting .d.ts when generated content is unchanged (idempotent) and merges multiple CSS files', () => {
    const root = createTempDir()
    const tokensPath = join(root, 'tokens.css')
    const themesPath = join(root, 'themes.css')
    writeFileSync(tokensPath, '@theme { --color-brand: #3b82f6; }\n')
    writeFileSync(
      themesPath,
      `
@layer theme {
  :root {
    @variant light { --color-bg: #ffffff; }
    @variant dark { --color-bg: #000000; }
    @variant ocean {
      color-scheme: dark;
      --color-bg: #0f172a;
    }
  }
}
`,
    )

    const plugin = nitroWindPlugin(createBundlerContext(root))
    const dtsPath = join(root, 'nitrowind.d.ts')

    // First load writes tokens.css declarations.
    plugin.load.call(createMockPluginContext().ctx, tokensPath)
    const pastTime = new Date('2020-01-01T00:00:00.000Z')
    utimesSync(dtsPath, pastTime, pastTime)
    const mtimeBefore = statSync(dtsPath).mtimeMs

    // Reloading tokens.css with only a comment change produces identical .d.ts -> skip write!
    writeFileSync(tokensPath, '/* unchanged declarations */\n@theme { --color-brand: #2563eb; }\n')
    plugin.load.call(createMockPluginContext().ctx, tokensPath)
    expect(statSync(dtsPath).mtimeMs).toBe(mtimeBefore)

    // Loading a second CSS file merges themes & variables without clobbering tokens.css.
    plugin.load.call(createMockPluginContext().ctx, themesPath)
    const merged = readFileSync(dtsPath, 'utf8')
    expect(merged).toContain('ocean: true')
    expect(merged).toContain("'--color-brand': string")
    expect(merged).toContain("'--color-bg': string")

    // Removing ocean from themes.css updates .d.ts while preserving tokens.css variables.
    writeFileSync(
      themesPath,
      '@layer theme { :root { @variant light { --color-bg: #fff; } @variant dark { --color-bg: #000; } } }\n',
    )
    plugin.load.call(createMockPluginContext().ctx, themesPath)
    const updated = readFileSync(dtsPath, 'utf8')
    expect(updated).not.toContain('ocean: true')
    expect(updated).toContain("'--color-brand': string")
    expect(updated).toContain("'--color-bg': string")
  })

  test('generated .d.ts typechecks cleanly against nitrowind types and *.css imports', () => {
    const root = createTempDir()
    const cssPath = join(root, 'global.css')
    writeFileSync(
      cssPath,
      `
@theme {
  --color-brand: #3b82f6;
}
@layer theme {
  :root {
    @variant light { --color-surface: #ffffff; }
    @variant dark { --color-surface: #09090b; }
    @variant ocean {
      color-scheme: dark;
      --color-surface: #0f172a;
    }
    @variant high-contrast {
      color-scheme: dark;
      --color-surface: #000000;
    }
  }
}
`,
    )

    const plugin = nitroWindPlugin(createBundlerContext(root))
    plugin.load.call(createMockPluginContext().ctx, cssPath)

    // Wire a temp consumer project against the workspace node_modules (resolving nitrowind/css via exports).
    const packageDir = resolve(import.meta.dir, '..')
    const repoRoot = resolve(packageDir, '../..')
    symlinkSync(join(repoRoot, 'node_modules'), join(root, 'node_modules'), 'dir')
    writeFileSync(
      join(root, 'app.ts'),
      `
import globalCss from './global.css'
import { configure, getCSSVariable, setTheme, updateCSSVariables, type NitroWindCSSConfig } from 'nitrowind'

const cfg: NitroWindCSSConfig = globalCss
configure({ css: globalCss, initialTheme: 'ocean' })
void setTheme('ocean')
void setTheme('high-contrast')
void setTheme('light')
void setTheme('dark')
void setTheme('system')
// @ts-expect-error unregistered theme name must be rejected
void setTheme('nonexistent')

const brand: string | undefined = getCSSVariable('--color-brand')
const surface: string | undefined = getCSSVariable('--color-surface')
updateCSSVariables({ '--color-brand': '#1d4ed8', '--color-surface': '#111827' }, { theme: 'ocean' })
void cfg
void brand
void surface
`,
    )
    writeFileSync(
      join(root, 'tsconfig.json'),
      JSON.stringify(
        {
          compilerOptions: {
            target: 'ESNext',
            module: 'ESNext',
            moduleResolution: 'Bundler',
            jsx: 'react-jsx',
            strict: true,
            noEmit: true,
            skipLibCheck: true,
            verbatimModuleSyntax: true,
            types: [],
            paths: {
              nitrowind: [join(packageDir, 'src/index.ts')],
            },
          },
          include: ['nitrowind.d.ts', 'app.ts'],
        },
        null,
        2,
      ),
    )

    const tscBin = join(repoRoot, 'node_modules/.bin/tsc')
    const result = Bun.spawnSync([tscBin, '-p', join(root, 'tsconfig.json')])
    if (result.exitCode !== 0) {
      throw new Error(`tsc failed:\n${result.stdout.toString()}\n${result.stderr.toString()}`)
    }
    expect(result.exitCode).toBe(0)
  })

  test('omits empty module augmentation when CSS declares no custom themes or variables, and supports absolute dts paths', () => {
    const root = createTempDir()
    const outDir = createTempDir()
    const cssPath = join(root, 'empty.css')
    writeFileSync(cssPath, "@import 'tailwindcss';\n")

    const absDtsPath = join(outDir, 'generated', 'nitrowind.d.ts')
    const plugin = nitroWindPlugin(createBundlerContext(root), { dts: absDtsPath })
    plugin.load.call(createMockPluginContext().ctx, 'empty.css')

    expect(existsSync(absDtsPath)).toBe(true)
    expect(readFileSync(absDtsPath, 'utf8')).toBe(
      [
        '/// <reference types="nitrowind/css" />',
        '// Auto-generated by nitrowind/plugin. Do not edit manually.',
        'export {}',
        '',
      ].join('\n'),
    )
  })

  test('reports unsupported non-relative @imports via this.error', () => {
    const root = createTempDir()
    const cssPath = join(root, 'global.css')
    writeFileSync(cssPath, "@import 'some-unknown-pkg';\n")

    const plugin = nitroWindPlugin(createBundlerContext(root), { dts: false })
    const { ctx, errors } = createMockPluginContext()

    expect(() => plugin.load.call(ctx, cssPath)).toThrow(PluginBuildError)
    expect(errors).toHaveLength(1)
    expect(errors[0]).toContain('some-unknown-pkg')
  })
})
