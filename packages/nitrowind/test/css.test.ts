import { describe, expect, spyOn, test } from 'bun:test'
import { cn, configure, createNitroWind, getCSSVariable, setTheme, tw } from '../src/core'
import { CSSParseError, type CSSWarning, parseCSS, parseStylesheet } from '../src/css'
import { createTokens } from '../src/tokens'

describe('Tokens spacingScale and var-backed namespaces', () => {
  test('spacingScale overrides numeric and named spacing utilities before falling back to n * spacing', () => {
    const nw = createNitroWind({
      tokens: {
        extend: {
          spacingScale: {
            1: 6,
            4: 20,
            card: 24,
          },
        },
      },
    })

    expect(nw.resolve('p-1').layout).toEqual({ padding: 6 })
    expect(nw.resolve('p-4').layout).toEqual({ padding: 20 })
    expect(nw.resolve('m-2').layout).toEqual({ margin: 8 })
    expect(nw.resolve('gap-1').layout).toEqual({ gap: 6 })
    expect(nw.resolve('w-4').layout).toEqual({ width: 20 })
    expect(nw.resolve('p-card').layout).toEqual({ padding: 24 })
    expect(nw.resolve('-mt-4').layout).toEqual({ marginTop: -20 })
  })

  test('var-backed spacing and spacingScale resolve live and track variable dependencies', () => {
    const nw = createNitroWind({
      tokens: {
        extend: {
          spacing: 'var(--spacing)',
          spacingScale: {
            4: 'var(--spacing-4)',
            gutter: 'var(--spacing-gutter)',
          },
        },
      },
      variables: {
        '--spacing': '5px',
        '--spacing-4': '18px',
        '--spacing-gutter': '24px',
      },
    })

    expect(nw.resolve('p-2 p-4 gap-gutter').layout).toEqual({ padding: 18, gap: 24 })
    expect(nw.resolve('m-2').layout).toEqual({ margin: 10 })
    expect(nw.dependencies('p-4 gap-gutter m-2').variables).toEqual(['--spacing', '--spacing-4', '--spacing-gutter'])

    nw.updateCSSVariables({ '--spacing': '6px', '--spacing-4': '22px' })
    expect(nw.resolve('p-4 m-2').layout).toEqual({ padding: 22, margin: 12 })
  })

  test('var-backed fontSize with lineHeight, insetShadow, dropShadow, container, and aspect resolve live', () => {
    const nw = createNitroWind({
      tokens: {
        extend: {
          fontSize: {
            lead: { fontSize: 'var(--text-lead)', lineHeight: 'var(--text-lead--line-height)' },
          },
          insetShadow: {
            soft: 'var(--inset-shadow-soft)',
          },
          dropShadow: {
            glow: 'var(--drop-shadow-glow)',
          },
          container: {
            sheet: 'var(--container-sheet)',
          },
          aspect: {
            card: 'var(--aspect-card)',
          },
        },
      },
      variables: {
        '--text-lead': '18px',
        '--text-lead--line-height': '26px',
        '--inset-shadow-soft': 'inset 0 2px 4px rgb(0 0 0 / 0.1)',
        '--drop-shadow-glow': '0 4px 8px rgb(0 0 0 / 0.25)',
        '--container-sheet': '420px',
        '--aspect-card': '4 / 3',
      },
    })

    expect(nw.resolve('text-lead').text).toEqual({ fontSize: 18, lineHeight: 26 })
    expect(nw.dependencies('text-lead').variables).toEqual(['--text-lead', '--text-lead--line-height'])
    expect(nw.resolve('inset-shadow-soft').style?.boxShadow).toEqual([
      { offsetX: 0, offsetY: 2, blurRadius: 4, spreadDistance: 0, inset: true, color: 0x0000001a },
    ])
    expect(nw.resolve('drop-shadow-glow').style?.filter).toEqual([
      { dropShadow: { offsetX: 0, offsetY: 4, standardDeviation: 4, color: 0x00000040 } },
    ])
    expect(nw.resolve('max-w-sheet').layout).toEqual({ maxWidth: 420 })
    expect(nw.resolve('aspect-card').layout?.aspectRatio).toBeCloseTo(4 / 3, 5)
    expect(nw.dependencies('inset-shadow-soft drop-shadow-glow max-w-sheet aspect-card').variables).toEqual([
      '--aspect-card',
      '--container-sheet',
      '--drop-shadow-glow',
      '--inset-shadow-soft',
    ])
  })

  test('createTokens merges spacingScale under extend and replaces when set directly', () => {
    const base = createTokens({ extend: { spacingScale: { 1: 4, 2: 8 } } })
    const extended = createTokens({ extend: { spacingScale: { 2: 10, 3: 12 } } }, base)
    expect(extended.spacingScale).toEqual({ 1: 4, 2: 10, 3: 12 })

    const replaced = createTokens({ spacingScale: { 4: 16 } }, base)
    expect(replaced.spacingScale).toEqual({ 4: 16 })
  })
})

describe('CSS tokenizer and AST parser', () => {
  test('parses nested at-rules, rules, declarations, comments, and quoted strings with line/column locations', () => {
    const css = [
      '/* header comment',
      '   second line */',
      `@import 'tailwindcss';`,
      '@theme /* note */ inline {',
      '  --color-brand: /* blue */ #3b82f6;',
      `  --note: "has ; and { } and /* not a comment */ and \\"quote\\"";`,
      '}',
      '@layer theme {',
      '  :root {',
      '    @variant dark {',
      '      --color-bg: #09090b',
      '    }',
      '  }',
      '}',
    ].join('\n')

    const ast = parseStylesheet(css, { filename: 'global.css' })
    expect(ast.kind).toBe('stylesheet')
    expect(ast.nodes).toHaveLength(3)

    const importNode = ast.nodes[0]!
    expect(importNode).toMatchObject({
      kind: 'at-rule',
      name: 'import',
      prelude: "'tailwindcss'",
      location: { line: 3, column: 1, file: 'global.css' },
    })

    const themeNode = ast.nodes[1]!
    expect(themeNode.kind).toBe('at-rule')
    if (themeNode.kind === 'at-rule') {
      expect(themeNode.name).toBe('theme')
      expect(themeNode.prelude).toBe('inline')
      expect(themeNode.location).toEqual({ line: 4, column: 1, file: 'global.css' })
      expect(themeNode.nodes).toHaveLength(2)
      expect(themeNode.nodes![0]).toMatchObject({
        kind: 'declaration',
        property: '--color-brand',
        value: '#3b82f6',
        important: false,
        location: { line: 5, column: 3, file: 'global.css' },
      })
      expect(themeNode.nodes![1]).toMatchObject({
        kind: 'declaration',
        property: '--note',
        value: `"has ; and { } and /* not a comment */ and \\"quote\\""`,
        location: { line: 6, column: 3, file: 'global.css' },
      })
    }

    const layerNode = ast.nodes[2]!
    expect(layerNode.kind).toBe('at-rule')
    if (layerNode.kind === 'at-rule') {
      expect(layerNode.name).toBe('layer')
      expect(layerNode.prelude).toBe('theme')
      const rootNode = layerNode.nodes![0]!
      expect(rootNode).toMatchObject({
        kind: 'rule',
        selector: ':root',
        location: { line: 9, column: 3, file: 'global.css' },
      })
      if (rootNode.kind === 'rule') {
        const variantNode = rootNode.nodes[0]!
        expect(variantNode).toMatchObject({
          kind: 'at-rule',
          name: 'variant',
          prelude: 'dark',
          location: { line: 10, column: 5, file: 'global.css' },
        })
        if (variantNode.kind === 'at-rule') {
          expect(variantNode.nodes![0]).toMatchObject({
            kind: 'declaration',
            property: '--color-bg',
            value: '#09090b',
            location: { line: 11, column: 7, file: 'global.css' },
          })
        }
      }
    }
  })

  test('reports accurate line and column in CSSParseError for unclosed blocks, strings, comments, and stray braces', () => {
    try {
      parseStylesheet('\n  @theme {\n    --a: 1;\n')
      expect.unreachable('should throw')
    } catch (error) {
      expect(error).toBeInstanceOf(CSSParseError)
      expect((error as CSSParseError).line).toBe(2)
      expect((error as CSSParseError).column).toBe(3)
    }

    try {
      parseStylesheet('\n\n  }')
      expect.unreachable('should throw')
    } catch (error) {
      expect(error).toBeInstanceOf(CSSParseError)
      expect((error as CSSParseError).line).toBe(3)
      expect((error as CSSParseError).column).toBe(3)
    }

    try {
      parseStylesheet(`@import 'unterminated`)
      expect.unreachable('should throw')
    } catch (error) {
      expect(error).toBeInstanceOf(CSSParseError)
      expect((error as CSSParseError).line).toBe(1)
      expect((error as CSSParseError).column).toBe(9)
    }

    try {
      parseStylesheet('/* unclosed\ncomment')
      expect.unreachable('should throw')
    } catch (error) {
      expect(error).toBeInstanceOf(CSSParseError)
      expect((error as CSSParseError).line).toBe(1)
      expect((error as CSSParseError).column).toBe(1)
    }
  })

  test('parseCSS emits warnings via onWarning with line/column and throws in strict mode', () => {
    const warnings: CSSWarning[] = []
    const css = [`@import 'tailwindcss';`, '@media (hover: hover) {', '  .btn:hover { opacity: 0.8; }', '}'].join('\n')

    const parsed = parseCSS(css, {
      filename: 'app.css',
      onWarning: (warning) => warnings.push(warning),
    })

    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toMatchObject({
      code: 'unsupported-at-rule',
      line: 2,
      column: 1,
      file: 'app.css',
    })
    expect(parsed.warnings).toEqual(warnings)

    expect(() => parseCSS(css, { strict: true, filename: 'app.css' })).toThrow(CSSParseError)
  })
})

describe('CSS @import handling', () => {
  test('recognizes tailwindcss, nitrowind, and uniwind preset imports without warnings', () => {
    const css = `
      @import 'tailwindcss';
      @import "nitrowind";
      @import 'uniwind';
      @import url("tailwindcss");
    `
    const parsed = parseCSS(css)
    expect(parsed.imports).toEqual(['tailwindcss', 'nitrowind', 'uniwind', 'tailwindcss'])
    expect(parsed.warnings).toEqual([])
  })

  test('resolves relative @import recursively with 1-arg and 2-arg resolveImport and preserves cascade order', () => {
    const files: Record<string, string> = {
      './base.css': `
        @import './palette.css';
        @theme {
          --color-brand: #111111;
          --radius-card: 8px;
        }
      `,
      './palette.css': `
        @theme {
          --color-brand: #000000;
          --color-accent: #22c55e;
        }
      `,
    }

    const parsed = parseCSS(
      `
      @import 'nitrowind';
      @import './base.css';
      @theme {
        --color-brand: #3b82f6;
      }
      `,
      {
        resolveImport: (specifier) => {
          const content = files[specifier]
          if (content === undefined) throw new Error(`Missing ${specifier}`)
          return content
        },
      },
    )

    expect(parsed.warnings).toEqual([])
    expect(parsed.variables['--color-brand']).toBe('#3b82f6')
    expect(parsed.variables['--color-accent']).toBe('#22c55e')
    expect(parsed.variables['--radius-card']).toBe('8px')
    expect(parsed.tokens.extend?.colors).toEqual({
      brand: 'var(--color-brand)',
      accent: 'var(--color-accent)',
    })
  })

  test('passes current filename to resolveImport and allows diamond imports while throwing on cycles', () => {
    const seenFrom: Array<[string, string | undefined]> = []
    const tree: Record<string, string> = {
      '/app/src/a.css': `@import './shared.css'; @theme { --color-a: #111; }`,
      '/app/src/b.css': `@import './shared.css'; @theme { --color-b: #222; }`,
      '/app/src/shared.css': `@theme { --color-shared: #333; }`,
    }

    const diamond = parseCSS(`@import './a.css'; @import './b.css';`, {
      filename: '/app/src/global.css',
      resolveImport: (specifier, from) => {
        seenFrom.push([specifier, from])
        const dir = from ? from.slice(0, from.lastIndexOf('/')) : '/app/src'
        const resolved = `${dir}/${specifier.slice(2)}`
        return { css: tree[resolved]!, filename: resolved }
      },
    })

    expect(seenFrom).toEqual([
      ['./a.css', '/app/src/global.css'],
      ['./shared.css', '/app/src/a.css'],
      ['./b.css', '/app/src/global.css'],
      ['./shared.css', '/app/src/b.css'],
    ])
    expect(diamond.variables).toEqual({
      '--color-shared': '#333',
      '--color-a': '#111',
      '--color-b': '#222',
    })

    const cyclic: Record<string, string> = {
      '/app/src/a.css': `@import './b.css';`,
      '/app/src/b.css': `@import './a.css';`,
    }
    expect(() =>
      parseCSS(`@import './a.css';`, {
        filename: '/app/src/global.css',
        resolveImport: (specifier, from) => {
          const dir = from ? from.slice(0, from.lastIndexOf('/')) : '/app/src'
          const resolved = `${dir}/${specifier.slice(2)}`
          return { css: cyclic[resolved]!, filename: resolved }
        },
      }),
    ).toThrow(CSSParseError)
  })

  test('warns when relative @import is encountered without resolveImport and throws in strict mode', () => {
    const warnings: CSSWarning[] = []
    const parsed = parseCSS(`@import './tokens.css';`, {
      onWarning: (w) => warnings.push(w),
    })

    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toMatchObject({
      code: 'unresolved-import',
      line: 1,
      column: 1,
    })
    expect(parsed.warnings).toHaveLength(1)

    expect(() => parseCSS(`@import './tokens.css';`, { strict: true })).toThrow(CSSParseError)
  })
})

describe('CSS @theme, @theme inline, and initial resets', () => {
  test('@theme registers all Tailwind token namespaces backed by var() and populates shared variables', () => {
    const parsed = parseCSS(`
      @theme {
        --color-primary: #3b82f6;
        --text-base: 15px;
        --text-base--line-height: 22px;
        --text-hero: 32px;
        --radius-card: 12px;
        --spacing: 5px;
        --spacing-1: 4px;
        --spacing-4: 18px;
        --shadow-card: 0 4px 12px rgb(0 0 0 / 0.15);
        --inset-shadow-well: inset 0 2px 4px rgb(0 0 0 / 0.1);
        --drop-shadow-badge: 0 2px 4px rgb(0 0 0 / 0.2);
        --font-weight-display: semibold;
        --leading-copy: 1.45;
        --breakpoint-xs: 30rem;
        --container-sheet: 400px;
        --aspect-card: 4 / 3;
        --custom-flag: 1;
      }
    `)

    expect(parsed.warnings).toEqual([])
    expect(parsed.tokens.extend).toEqual({
      colors: { primary: 'var(--color-primary)' },
      fontSize: {
        base: { fontSize: 'var(--text-base)', lineHeight: 'var(--text-base--line-height)' },
        hero: 'var(--text-hero)',
      },
      radius: { card: 'var(--radius-card)' },
      spacing: 'var(--spacing)',
      spacingScale: { '1': 'var(--spacing-1)', '4': 'var(--spacing-4)' },
      shadow: { card: 'var(--shadow-card)' },
      insetShadow: { well: 'var(--inset-shadow-well)' },
      dropShadow: { badge: 'var(--drop-shadow-badge)' },
      fontWeight: { display: 'var(--font-weight-display)' },
      leading: { copy: 'var(--leading-copy)' },
      breakpoints: { xs: 480 },
      container: { sheet: 'var(--container-sheet)' },
      aspect: { card: 'var(--aspect-card)' },
    })
    expect(parsed.variables).toEqual({
      '--color-primary': '#3b82f6',
      '--text-base': '15px',
      '--text-base--line-height': '22px',
      '--text-hero': '32px',
      '--radius-card': '12px',
      '--spacing': '5px',
      '--spacing-1': '4px',
      '--spacing-4': '18px',
      '--shadow-card': '0 4px 12px rgb(0 0 0 / 0.15)',
      '--inset-shadow-well': 'inset 0 2px 4px rgb(0 0 0 / 0.1)',
      '--drop-shadow-badge': '0 2px 4px rgb(0 0 0 / 0.2)',
      '--font-weight-display': 'semibold',
      '--leading-copy': '1.45',
      '--breakpoint-xs': '30rem',
      '--container-sheet': '400px',
      '--aspect-card': '4 / 3',
      '--custom-flag': '1',
    })
  })

  test('@theme inline bakes static resolved values directly into tokens without populating shared variables', () => {
    const parsed = parseCSS(`
      @theme inline {
        --color-primary: #3b82f6;
        --color-aliased: var(--brand);
        --text-base--line-height: 1.5;
        --text-base: 16px;
        --text-caption: 12px;
        --text-caption--line-height: 18px;
        --radius-card: 0.75rem;
        --spacing: 0.25rem;
        --spacing-4: 20px;
        --shadow-card: 0 4px 12px rgb(0 0 0 / 0.2);
        --inset-shadow-well: 0 2px 4px rgb(0 0 0 / 0.1);
        --drop-shadow-badge: 0 2px 6px rgb(0 0 0 / 0.2);
        --font-weight-display: 600;
        --leading-copy: 1.4;
        --breakpoint-xs: 480px;
        --container-sheet: 25rem;
        --aspect-card: 4 / 3;
      }
    `)

    expect(parsed.warnings).toEqual([])
    expect(parsed.variables).toEqual({})
    expect(parsed.tokens.extend).toEqual({
      colors: { primary: 0x3b82f6ff, aliased: 'var(--brand)' },
      fontSize: {
        base: { fontSize: 16, lineHeight: 24 },
        caption: { fontSize: 12, lineHeight: 18 },
      },
      radius: { card: 12 },
      spacing: 4,
      spacingScale: { '4': 20 },
      shadow: {
        card: [{ offsetX: 0, offsetY: 4, blurRadius: 12, spreadDistance: 0, color: 0x00000033 }],
      },
      insetShadow: {
        well: [{ offsetX: 0, offsetY: 2, blurRadius: 4, spreadDistance: 0, inset: true, color: 0x0000001a }],
      },
      dropShadow: {
        badge: [{ offsetX: 0, offsetY: 2, standardDeviation: 3, color: 0x00000033 }],
      },
      fontWeight: { display: 'semibold' },
      leading: { copy: 1.4 },
      breakpoints: { xs: 480 },
      container: { sheet: 400 },
      aspect: { card: 4 / 3 },
    })
  })

  test('supports initial resets for whole namespaces, prefixes, and individual keys in source order', () => {
    const parsed = parseCSS(`
      @theme {
        --color-dropped: #000;
        --color-*: initial;
        --color-brand: #3b82f6;
        --radius-md: initial;
        --breakpoint-2xl: initial;
        --shadow-sm: initial;
      }
    `)

    expect(parsed.warnings).toEqual([])
    expect(parsed.tokenResets).toEqual({
      namespaces: ['colors'],
      keys: {
        radius: ['md'],
        breakpoints: ['2xl'],
        shadow: ['sm'],
      },
    })
    expect(parsed.tokens.extend?.colors).toEqual({ brand: 'var(--color-brand)' })
    expect(parsed.variables['--color-dropped']).toBeUndefined()
  })

  test('warns on invalid static values in @theme inline while keeping valid declarations', () => {
    const warnings: CSSWarning[] = []
    const parsed = parseCSS(
      `
      @theme inline {
        --color-bad: not-a-color;
        --color-good: #10b981;
      }
      `,
      { onWarning: (w) => warnings.push(w) },
    )

    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toMatchObject({ code: 'invalid-token-value', line: 3 })
    expect(parsed.tokens.extend?.colors).toEqual({ good: 0x10b981ff })
  })
})

describe('CSS @layer theme, :root, @variant, auto-tokens, and parity', () => {
  test('parses @layer theme { :root { @variant ... } }, infers built-in schemes, reads color-scheme, and auto-registers tokens', () => {
    const parsed = parseCSS(`
      @layer theme {
        :root {
          --radius-card: 12px;
          @variant light {
            --color-background: #ffffff;
            --color-foreground: #111827;
            --spacing-gutter: 16px;
          }
          @variant dark {
            --color-background: #09090b;
            --color-foreground: #fafafa;
            --spacing-gutter: 20px;
          }
          @variant premium {
            color-scheme: dark;
            --color-background: #140f1f;
            --color-foreground: #f5f3ff;
            --spacing-gutter: 24px;
          }
        }
      }
    `)

    expect(parsed.warnings).toEqual([])
    expect(parsed.variables).toEqual({ '--radius-card': '12px' })
    expect(parsed.themes.light).toMatchObject({
      colorScheme: 'light',
      variables: {
        '--color-background': '#ffffff',
        '--color-foreground': '#111827',
        '--spacing-gutter': '16px',
      },
    })
    expect(parsed.themes.dark).toMatchObject({
      colorScheme: 'dark',
      variables: {
        '--color-background': '#09090b',
        '--color-foreground': '#fafafa',
        '--spacing-gutter': '20px',
      },
    })
    expect(parsed.themes.premium).toMatchObject({
      colorScheme: 'dark',
      variables: {
        '--color-background': '#140f1f',
        '--color-foreground': '#f5f3ff',
        '--spacing-gutter': '24px',
      },
    })
    expect(parsed.tokens.extend).toEqual({
      radius: { card: 'var(--radius-card)' },
      colors: {
        background: 'var(--color-background)',
        foreground: 'var(--color-foreground)',
      },
      spacingScale: {
        gutter: 'var(--spacing-gutter)',
      },
    })
  })

  test('supports top-level :root, direct @variant blocks, and merges multiple blocks for the same theme', () => {
    const parsed = parseCSS(`
      :root {
        --color-surface: #ffffff;
      }
      @variant ocean {
        color-scheme: dark;
        --color-surface: #082f49;
      }
      @layer theme {
        @variant ocean {
          --color-accent: #38bdf8;
        }
        @variant light {
          --color-accent: #0284c7;
        }
        @variant dark {
          --color-accent: #7dd3fc;
        }
      }
    `)

    expect(parsed.warnings).toEqual([])
    expect(parsed.variables).toEqual({ '--color-surface': '#ffffff' })
    expect(parsed.themes.ocean).toMatchObject({
      colorScheme: 'dark',
      variables: {
        '--color-surface': '#082f49',
        '--color-accent': '#38bdf8',
      },
    })
  })

  test('validates color-scheme values and records location when custom @variant omits color-scheme', () => {
    expect(() =>
      parseCSS(`
        @layer theme {
          :root {
            @variant light {
              color-scheme: dark;
            }
          }
        }
      `),
    ).toThrow(CSSParseError)

    expect(() =>
      parseCSS(`
        @variant custom {
          color-scheme: light dark;
        }
      `),
    ).toThrow(CSSParseError)

    const omitted = parseCSS(
      ['@layer theme {', '  :root {', '    @variant solar {', '      --color-bg: #fdf6e3;', '    }', '  }', '}'].join(
        '\n',
      ),
      { filename: 'themes.css' },
    )

    expect(omitted.themes.solar?.colorScheme).toBeUndefined()
    expect(omitted.themes.solar?.location).toEqual({ line: 3, column: 5, file: 'themes.css' })
  })

  test('allows partial @variant overrides when :root or @theme provides a fallback, and warns on missing theme parity', () => {
    const partialOk = parseCSS(`
      @theme {
        --color-brand: #3b82f6;
      }
      @layer theme {
        :root {
          --color-surface: #ffffff;
          @variant dark {
            --color-brand: #60a5fa;
            --color-surface: #18181b;
          }
        }
      }
    `)
    expect(partialOk.warnings).toEqual([])

    const warnings: CSSWarning[] = []
    parseCSS(
      [
        '@layer theme {',
        '  :root {',
        '    @variant dark {',
        '      --color-only-dark: #111111;',
        '    }',
        '  }',
        '}',
      ].join('\n'),
      { onWarning: (w) => warnings.push(w) },
    )

    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toMatchObject({
      code: 'variable-parity',
      line: 4,
      column: 7,
    })
    expect(warnings[0]!.message).toContain('--color-only-dark')
    expect(warnings[0]!.message).toContain('light')
  })

  test('warns and skips unsupported declarations inside :root and @variant while keeping valid variables', () => {
    const warnings: CSSWarning[] = []
    const parsed = parseCSS(
      `
      @layer theme {
        :root {
          cursor: pointer;
          --color-surface: #ffffff;
          @variant dark {
            display: grid;
            --color-surface: #09090b;
          }
        }
      }
      `,
      { onWarning: (w) => warnings.push(w) },
    )

    expect(warnings).toHaveLength(2)
    expect(warnings[0]!.code).toBe('unsupported-declaration')
    expect(warnings[1]!.code).toBe('unsupported-declaration')
    expect(parsed.variables).toEqual({ '--color-surface': '#ffffff' })
    expect(parsed.themes.dark?.variables).toEqual({ '--color-surface': '#09090b' })
  })
})

describe('createNitroWind({ css }) and configure({ css }) integration', () => {
  const fullStylesheet = `
    @import 'tailwindcss';
    @import 'nitrowind';

    @theme {
      --color-brand: #3b82f6;
      --text-body: 15px;
      --text-body--line-height: 22px;
      --spacing-1: 6px;
      --spacing-4: 20px;
      --radius-card: 12px;
      --breakpoint-xs: 30rem;
    }

    @layer theme {
      :root {
        @variant light {
          --color-background: #ffffff;
          --color-foreground: #111827;
        }
        @variant dark {
          --color-background: #09090b;
          --color-foreground: #fafafa;
          --color-brand: #60a5fa;
        }
        @variant premium {
          color-scheme: dark;
          --color-background: #140f1f;
          --color-foreground: #f5f3ff;
          --color-brand: #a855f7;
        }
      }
    }
  `

  test('resolves @theme tokens, --spacing-* overrides, @variant themes, ADR-0001 scheme matching, and live updates from CSS string', () => {
    const nw = createNitroWind({ css: fullStylesheet, unknownClasses: 'throw' })

    expect(
      nw.resolve('bg-background text-foreground bg-brand p-1 p-4 m-2 rounded-card text-body', { theme: 'light' }),
    ).toEqual({
      layout: { padding: 20, margin: 8 },
      style: { background: 0x3b82f6ff, cornerRadius: 12 },
      text: { color: 0x111827ff, fontSize: 15, lineHeight: 22 },
    })

    expect(nw.resolve('p-1', { theme: 'light' }).layout).toEqual({ padding: 6 })
    expect(nw.resolve('bg-background', { theme: 'light' }).style).toEqual({ background: 0xffffffff })
    expect(nw.resolve('bg-background', { theme: 'dark' }).style).toEqual({ background: 0x09090bff })
    expect(nw.resolve('bg-brand', { theme: 'dark' }).style).toEqual({ background: 0x60a5faff })

    // ADR-0001: premium has colorScheme 'dark', so dark: matches and premium: wins over dark:
    expect(nw.resolve('bg-white dark:bg-zinc-900', { theme: 'premium' }).style).toEqual({
      background: nw.tokens.colors['zinc-900'],
    })
    expect(nw.resolve('premium:bg-brand dark:bg-zinc-900', { theme: 'premium' }).style).toEqual({
      background: 0xa855f7ff,
    })

    // Custom breakpoint from @theme
    expect(nw.resolve('xs:p-4', { viewport: { width: 480, height: 800 } }).layout).toEqual({ padding: 20 })
    expect(nw.resolve('xs:p-4', { viewport: { width: 479, height: 800 } }).layout).toBeUndefined()

    // Live updateCSSVariables updates @theme var-backed token
    nw.updateCSSVariables({ '--color-brand': '#10b981' })
    expect(nw.resolve('bg-brand', { theme: 'light' }).style).toEqual({ background: 0x10b981ff })
  })

  test('accepts JSON-round-tripped pre-parsed NitroWindCSSConfig (bundler plugin format)', () => {
    const preParsed = JSON.parse(JSON.stringify(parseCSS(fullStylesheet)))
    const nw = createNitroWind({ css: preParsed, unknownClasses: 'throw' })

    expect(nw.resolve('bg-background text-body', { theme: 'premium' })).toEqual({
      style: { background: 0x140f1fff },
      text: { fontSize: 15, lineHeight: 22 },
    })
    expect(nw.getCSSVariable('--color-brand', 'premium')).toBe('#a855f7')
  })

  test('throws with line/column when custom @variant omits color-scheme and JS themes does not supply it, but succeeds with JS fallback', () => {
    const css = [
      '@layer theme {',
      '  :root {',
      '    @variant solar {',
      '      --color-bg: #fdf6e3;',
      '    }',
      '    @variant light { --color-bg: #ffffff; }',
      '    @variant dark { --color-bg: #000000; }',
      '  }',
      '}',
    ].join('\n')

    expect(() => createNitroWind({ css })).toThrow(/solar.*3:5/)

    const nw = createNitroWind({
      css,
      themes: {
        solar: { colorScheme: 'light' },
      },
    })
    expect(nw.themes.solar?.colorScheme).toBe('light')
    expect(nw.resolve('bg-bg', { theme: 'solar' }).style).toEqual({ background: 0xfdf6e3ff })
  })

  test('enforces merge precedence tailwindDefaults -> css -> explicit JS and applies initial resets before JS tokens', () => {
    const css = `
      @theme {
        --color-*: initial;
        --color-brand: #3b82f6;
        --color-secondary: #64748b;
        --breakpoint-2xl: initial;
      }
      @layer theme {
        :root {
          --shared-pad: 12px;
          @variant dark {
            --color-brand: #60a5fa;
            --color-secondary: #94a3b8;
          }
        }
      }
    `

    const nw = createNitroWind({
      css,
      tokens: {
        extend: {
          colors: {
            accent: '#f97316',
            brand: '#ef4444',
          },
        },
      },
      variables: {
        '--shared-pad': '20px',
      },
      themes: {
        dark: {
          colorScheme: 'dark',
          variables: {
            '--color-secondary': '#cbd5e1',
          },
        },
      },
      unknownClasses: 'throw',
    })

    // Default Tailwind red-500 was cleared by CSS `--color-*: initial;` and stays cleared
    expect(nw.tokens.colors['red-500']).toBeUndefined()
    expect(() => nw.resolve('bg-red-500')).toThrow()
    // Default Tailwind 2xl breakpoint was cleared by CSS `--breakpoint-2xl: initial;`
    expect(nw.tokens.breakpoints['2xl']).toBeUndefined()
    expect(nw.tokens.breakpoints.md).toBe(768)

    // JS token `brand` beats CSS `@theme --color-brand`; JS `accent` extends CSS `secondary`
    expect(nw.resolve('bg-brand').style).toEqual({ background: 0xef4444ff })
    expect(nw.resolve('bg-accent').style).toEqual({ background: 0xf97316ff })
    expect(nw.resolve('bg-secondary', { theme: 'light' }).style).toEqual({ background: 0x64748bff })
    // JS dark CSS variable overrides CSS dark @variant variable
    expect(nw.resolve('bg-secondary', { theme: 'dark' }).style).toEqual({ background: 0xcbd5e1ff })
    // JS shared variable overrides CSS :root variable
    expect(nw.getCSSVariable('--shared-pad')).toBe('20px')
  })

  test('applies prefix initial resets (--color-red-*: initial;) before JS tokens', () => {
    const nw = createNitroWind({
      css: `
        @theme {
          --color-red-*: initial;
        }
      `,
    })

    expect(nw.tokens.colors['red-500']).toBeUndefined()
    expect(nw.tokens.colors['red-100']).toBeUndefined()
    expect(nw.tokens.colors['blue-500']).toBeDefined()
  })

  test('does not double-warn on variable parity in createNitroWind and suppresses warning when JS variables provide fallback', () => {
    const warnSpy = spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const css = `
        @layer theme {
          :root {
            @variant dark {
              --color-only-dark: #111111;
            }
          }
        }
      `
      createNitroWind({ css })
      expect(warnSpy).toHaveBeenCalledTimes(1)

      warnSpy.mockClear()
      createNitroWind({ css, variables: { '--color-only-dark': '#ffffff' } })
      expect(warnSpy).toHaveBeenCalledTimes(0)
    } finally {
      warnSpy.mockRestore()
    }
  })

  test('configure({ css }) wires global tw, getCSSVariable, setTheme, and cn with CSS-defined tokens', async () => {
    try {
      configure({ css: fullStylesheet })
      expect(tw('bg-brand p-4').style).toEqual({ background: 0x3b82f6ff })
      expect(tw('p-4').layout).toEqual({ padding: 20 })
      expect(getCSSVariable('--color-background')).toBe('#ffffff')
      await setTheme('dark')
      expect(getCSSVariable('--color-background')).toBe('#09090b')
      expect(cn('bg-background bg-brand')).toBe('bg-brand')
    } finally {
      configure({})
    }
  })

  test('supports standalone --text-*--line-height override, unitless var line-height, and --*: initial reset', () => {
    const nw = createNitroWind({
      css: `
        @theme {
          --text-base--line-height: 1.5;
        }
      `,
    })
    expect(nw.resolve('text-base').text).toEqual({ fontSize: 16, lineHeight: 24 })
    nw.updateCSSVariables({ '--text-base--line-height': '28px' })
    expect(nw.resolve('text-base').text).toEqual({ fontSize: 16, lineHeight: 28 })

    const cleared = createNitroWind({
      css: `
        @theme {
          --*: initial;
          --color-only: #123456;
        }
      `,
    })
    expect(Object.keys(cleared.tokens.colors)).toEqual(['only'])
    expect(Object.keys(cleared.tokens.radius)).toEqual([])
    expect(Object.keys(cleared.tokens.breakpoints)).toEqual([])
  })

  test('resolves length-based and unitless --leading-* consistently in @theme inline and @theme', () => {
    const inlineCss = `
      @theme inline {
        --leading-tight: 20px;
        --leading-roomy: 1.5rem;
        --leading-exact: 18pt;
        --leading-snug: 1.375;
      }
    `
    const varCss = `
      @theme {
        --leading-tight: 20px;
        --leading-roomy: 1.5rem;
        --leading-exact: 18pt;
        --leading-snug: 1.375;
      }
    `

    const parsedInline = JSON.parse(JSON.stringify(parseCSS(inlineCss)))
    expect(parsedInline.warnings).toEqual([])
    expect(parsedInline.tokens.extend?.leading).toEqual({
      tight: { points: 20 },
      roomy: { points: 24 },
      exact: { points: 18 },
      snug: 1.375,
    })

    const inlineNw = createNitroWind({ css: parsedInline, unknownClasses: 'throw' })
    const varNw = createNitroWind({ css: varCss, unknownClasses: 'throw' })

    for (const nw of [inlineNw, varNw]) {
      expect(nw.resolve('text-base leading-tight').text).toEqual({ fontSize: 16, lineHeight: 20 })
      expect(nw.resolve('text-base leading-roomy').text).toEqual({ fontSize: 16, lineHeight: 24 })
      expect(nw.resolve('text-base leading-exact').text).toEqual({ fontSize: 16, lineHeight: 18 })
      expect(nw.resolve('text-base leading-snug').text).toEqual({ fontSize: 16, lineHeight: 22 })
      expect(nw.resolve('text-base/tight').text).toEqual({ fontSize: 16, lineHeight: 20 })
      expect(nw.resolve('text-base/snug').text).toEqual({ fontSize: 16, lineHeight: 22 })
      expect(nw.resolve('leading-tight').text).toEqual({ lineHeight: 20 })
    }
  })
})
