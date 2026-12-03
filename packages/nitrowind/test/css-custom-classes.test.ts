import { afterEach, describe, expect, test } from 'bun:test'
import { createElement, type ReactElement } from 'react'
import { cn, configure, createNitroWind, setTheme, tw, updateCSSVariables } from '../src/core'
import { CSSParseError, type CSSWarning, parseCSS } from '../src/css'
import { ScopedTheme, ScopedVariables } from '../src/scope'
import { createElementTransform } from '../src/transform'
import type { ColorScheme, NitroWindEnvironment, ViewportSize } from '../src/types'
import { act, createTestRoot, type HostNode } from './render'

describe('CSS custom classes — parsing & @apply', () => {
  test('parses top-level .class, @layer components, and @utility with @apply and resolves them', () => {
    const css = `
      .card {
        @apply p-4 rounded-xl bg-white dark:bg-zinc-900;
      }

      @layer components {
        .btn {
          @apply px-4 py-2 rounded-lg bg-blue-500;
        }
      }

      @utility pill {
        @apply px-3 py-1 rounded-full;
      }
    `

    const parsed = parseCSS(css)
    expect(parsed.warnings).toEqual([])
    expect(parsed.customClasses?.card?.rank).toBe('component')
    expect(parsed.customClasses?.btn?.rank).toBe('component')
    expect(parsed.customClasses?.pill?.rank).toBe('utility')

    // Must remain 100% plain JSON-serializable for nitrowind/plugin.
    const roundTripped = JSON.parse(JSON.stringify(parsed))
    const nw = createNitroWind({ css: roundTripped })

    expect(nw.resolve('card', { colorScheme: 'light' })).toEqual({
      layout: { padding: 16 },
      style: { cornerRadius: 12, background: 0xffffffff },
    })
    expect(nw.resolve('card', { colorScheme: 'dark' })).toEqual({
      layout: { padding: 16 },
      style: { cornerRadius: 12, background: 0x18181bff },
    })
    expect(nw.resolve('btn')).toEqual({
      layout: { paddingHorizontal: 16, paddingVertical: 8 },
      style: { cornerRadius: 8, background: 0x2b7fffff },
    })
    expect(nw.resolve('pill')).toEqual({
      layout: { paddingHorizontal: 12, paddingVertical: 4 },
      style: { cornerRadius: 9999 },
    })
  })

  test('supports composing custom classes via @apply and throws CSSParseError on @apply cycles', () => {
    const nw = createNitroWind({
      css: `
        .surface {
          @apply rounded-xl bg-white;
        }
        .card {
          @apply surface p-4;
        }
        .elevated-card {
          @apply card shadow-md;
        }
      `,
    })

    const resolved = nw.resolve('elevated-card')
    expect(resolved.layout).toEqual({ padding: 16 })
    expect(resolved.style?.cornerRadius).toBe(12)
    expect(resolved.style?.background).toBe(0xffffffff)
    expect(resolved.style?.boxShadow).toBeDefined()

    // Direct self-cycle
    expect(() => parseCSS('.a {\n  @apply a;\n}', { filename: 'styles.css' })).toThrow(CSSParseError)

    // Indirect cycle (including through variants)
    try {
      parseCSS('.a {\n  @apply dark:b;\n}\n.b {\n  @apply c;\n}\n.c {\n  @apply md:a;\n}', { filename: 'cycle.css' })
      expect.unreachable('Expected CSSParseError for circular @apply')
    } catch (error) {
      expect(error).toBeInstanceOf(CSSParseError)
      expect((error as CSSParseError).message).toMatch(/circular @apply/i)
      expect((error as CSSParseError).file).toBe('cycle.css')
    }
  })
})

describe('CSS custom classes — raw Layout declarations', () => {
  test('maps padding, margin, sizing, flex, alignment, gap, position, inset, aspect-ratio, overflow, border, and display: flex', () => {
    const css = `
      .pad-1 { padding: 16px; }
      .pad-2 { padding: 8px 16px; }
      .pad-3 { padding: 4px 8px 12px; }
      .pad-4 { padding: 4px 8px 12px 16px; }
      .pad-logical { padding-inline: 1rem; padding-block: 8pt; }
      .pad-sides { padding-top: 2px; padding-right: 4px; padding-bottom: 6px; padding-left: 8px; }

      .margin-all { margin: 12px auto; }
      .margin-logical { margin-inline: auto; margin-block: 4px 8px; }
      .margin-sides { margin-top: 1px; margin-right: 2px; margin-bottom: 3px; margin-left: 4px; }

      .sizing {
        width: 100%;
        height: 48px;
        min-width: 120px;
        max-width: 320px;
        min-height: 2rem;
        max-height: 50%;
        aspect-ratio: 16 / 9;
      }

      .flex-layout {
        display: flex;
        flex: 1;
        flex-direction: row;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: center;
        align-self: stretch;
        gap: 12px;
      }

      .flex-detail {
        flex-grow: 2;
        flex-shrink: 0;
        row-gap: 8px;
        column-gap: 16px;
      }

      .flex-keywords {
        flex: none;
      }

      .positioned {
        position: absolute;
        inset: 4px 8px;
        overflow: hidden;
        border: 2px solid #e4e4e7;
      }

      .trbl {
        position: relative;
        top: 10px;
        right: 20px;
        bottom: 30px;
        left: 40px;
        border-width: 1.5px;
      }
    `

    const parsed = parseCSS(css)
    expect(parsed.warnings).toEqual([])
    const nw = createNitroWind({ css: parsed })

    expect(nw.resolve('pad-1').layout).toEqual({ padding: 16 })
    expect(nw.resolve('pad-2').layout).toEqual({ paddingVertical: 8, paddingHorizontal: 16 })
    expect(nw.resolve('pad-3').layout).toEqual({ paddingTop: 4, paddingHorizontal: 8, paddingBottom: 12 })
    expect(nw.resolve('pad-4').layout).toEqual({
      paddingTop: 4,
      paddingRight: 8,
      paddingBottom: 12,
      paddingLeft: 16,
    })
    expect(nw.resolve('pad-logical').layout).toEqual({ paddingHorizontal: 16, paddingVertical: 8 })
    expect(nw.resolve('pad-sides').layout).toEqual({
      paddingTop: 2,
      paddingRight: 4,
      paddingBottom: 6,
      paddingLeft: 8,
    })

    expect(nw.resolve('margin-all').layout).toEqual({ marginVertical: 12, marginHorizontal: 'auto' })
    expect(nw.resolve('margin-logical').layout).toEqual({
      marginHorizontal: 'auto',
      marginTop: 4,
      marginBottom: 8,
    })
    expect(nw.resolve('margin-sides').layout).toEqual({
      marginTop: 1,
      marginRight: 2,
      marginBottom: 3,
      marginLeft: 4,
    })

    const sizing = nw.resolve('sizing').layout
    expect(sizing?.width).toBe('100%')
    expect(sizing?.height).toBe(48)
    expect(sizing?.minWidth).toBe(120)
    expect(sizing?.maxWidth).toBe(320)
    expect(sizing?.minHeight).toBe(32)
    expect(sizing?.maxHeight).toBe('50%')
    expect(sizing?.aspectRatio).toBeCloseTo(16 / 9, 5)

    expect(nw.resolve('flex-layout').layout).toEqual({
      flex: 1,
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      alignItems: 'center',
      alignSelf: 'stretch',
      gap: 12,
    })
    expect(nw.resolve('flex-detail').layout).toEqual({
      flexGrow: 2,
      flexShrink: 0,
      rowGap: 8,
      columnGap: 16,
    })
    expect(nw.resolve('flex-keywords').layout).toEqual({
      flexGrow: 0,
      flexShrink: 0,
    })

    expect(nw.resolve('positioned')).toEqual({
      layout: {
        position: 'absolute',
        top: 4,
        bottom: 4,
        left: 8,
        right: 8,
        overflow: 'hidden',
        borderWidth: 2,
      },
      style: {
        borderColor: 0xe4e4e7ff,
      },
    })
    expect(nw.resolve('trbl').layout).toEqual({
      position: 'relative',
      top: 10,
      right: 20,
      bottom: 30,
      left: 40,
      borderWidth: 1.5,
    })
  })
})

describe('CSS custom classes — raw Style, Text & source-order mixing', () => {
  test('maps Style properties: background-color, linear-gradient, border-color, opacity, border-radius, box-shadow, drop-shadow, transform', () => {
    const css = `
      .card-style {
        background-color: #1e293b;
        border-color: rgb(255 255 255 / 0.2);
        opacity: 0.9;
        border-radius: 12px;
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.25), inset 0 1px 0 #ffffff;
        filter: drop-shadow(0 2px 8px rgba(0, 0, 0, 0.5));
      }

      .corners-specific {
        border-top-left-radius: 16px;
        border-top-right-radius: 16px;
      }

      .corners-bottom {
        border-bottom-left-radius: 8px;
        border-bottom-right-radius: 8px;
      }

      .corners-shorthand {
        border-radius: 10px 10px 0 0;
      }

      .gradient-dir {
        background-image: linear-gradient(to right, #ef4444, #3b82f6);
      }

      .gradient-angle-stops {
        background-image: linear-gradient(180deg, #000000 0%, #808080 50%, #ffffff 100%);
      }

      .transformed {
        transform: translate(10px, -4px) translateZ(2px) scale(1.1) rotate(45deg);
      }

      .transformed-xy {
        transform: translateX(8px) translateY(12px) scaleX(0.5) scaleY(2) rotate(0.5turn);
      }

      .opacity-pct {
        opacity: 75%;
      }
    `

    const parsed = parseCSS(css)
    expect(parsed.warnings).toEqual([])
    const nw = createNitroWind({ css: parsed })

    expect(nw.resolve('card-style').style).toEqual({
      background: 0x1e293bff,
      borderColor: 0xffffff33,
      opacity: 0.9,
      cornerRadius: 12,
      boxShadow: [
        { offsetX: 0, offsetY: 4, blurRadius: 12, spreadDistance: 0, color: 0x00000040 },
        { offsetX: 0, offsetY: 1, blurRadius: 0, spreadDistance: 0, inset: true, color: 0xffffffff },
      ],
      filter: [{ dropShadow: { offsetX: 0, offsetY: 2, standardDeviation: 4, color: 0x00000080 } }],
    })

    expect(nw.resolve('corners-specific').style).toEqual({
      cornerRadius: 16,
      maskedCorners: ['topLeft', 'topRight'],
    })
    expect(nw.resolve('corners-bottom').style).toEqual({
      cornerRadius: 8,
      maskedCorners: ['bottomLeft', 'bottomRight'],
    })
    expect(nw.resolve('corners-shorthand').style).toEqual({
      cornerRadius: 10,
      maskedCorners: ['topLeft', 'topRight'],
    })

    expect(nw.resolve('gradient-dir').style).toEqual({
      background: {
        type: 'linear-gradient',
        colors: [0xef4444ff, 0x3b82f6ff],
        start: { x: 0, y: 0.5 },
        end: { x: 1, y: 0.5 },
      },
    })
    expect(nw.resolve('gradient-angle-stops').style).toEqual({
      background: {
        type: 'linear-gradient',
        colors: [0x000000ff, 0x808080ff, 0xffffffff],
        locations: [0, 0.5, 1],
        start: { x: 0.5, y: 0 },
        end: { x: 0.5, y: 1 },
      },
    })

    expect(nw.resolve('transformed').style).toEqual({
      translateX: 10,
      translateY: -4,
      translateZ: 2,
      scale: 1.1,
      rotate: 45,
    })
    expect(nw.resolve('transformed-xy').style).toEqual({
      translateX: 8,
      translateY: 12,
      scaleX: 0.5,
      scaleY: 2,
      rotate: 180,
    })
    expect(nw.resolve('opacity-pct').style).toEqual({ opacity: 0.75 })
  })

  test('maps Text properties: color, font-size, font-weight, line-height, text-align', () => {
    const css = `
      .title {
        color: oklch(0.5 0.2 260);
        font-size: 24px;
        font-weight: 700;
        line-height: 1.25;
        text-align: center;
      }

      .body-copy {
        color: #111827;
        font-size: 1rem;
        font-weight: medium;
        line-height: 22px;
        text-align: right;
      }

      .caption {
        line-height: 1.5;
        font-size: 12px;
        font-weight: 600;
        text-align: left;
      }
    `

    const parsed = parseCSS(css)
    expect(parsed.warnings).toEqual([])
    const nw = createNitroWind({ css: parsed })

    const title = nw.resolve('title').text
    expect(title?.fontSize).toBe(24)
    expect(title?.fontWeight).toBe('bold')
    expect(title?.lineHeight).toBe(30)
    expect(title?.textAlign).toBe('center')
    expect(typeof title?.color).toBe('number')

    expect(nw.resolve('body-copy').text).toEqual({
      color: 0x111827ff,
      fontSize: 16,
      fontWeight: 'medium',
      lineHeight: 22,
      textAlign: 'end',
    })

    expect(nw.resolve('caption').text).toEqual({
      fontSize: 12,
      fontWeight: 'semibold',
      lineHeight: 18,
      textAlign: 'start',
    })
  })

  test('preserves source order when mixing @apply and raw declarations inside a custom class', () => {
    const nw = createNitroWind({
      css: `
        .raw-wins {
          @apply p-4 bg-white;
          padding: 20px;
          background-color: #111111;
        }

        .apply-wins {
          padding: 20px;
          background-color: #111111;
          @apply p-4 bg-white;
        }
      `,
    })

    expect(nw.resolve('raw-wins')).toEqual({
      layout: { padding: 20 },
      style: { background: 0x111111ff },
    })
    expect(nw.resolve('apply-wins')).toEqual({
      layout: { padding: 16 },
      style: { background: 0xffffffff },
    })
  })
})

describe('CSS custom classes — dynamic var(), calc(), vw/vh & ClassDependencies', () => {
  test('resolves var(), calc()/min()/max()/clamp(), and vw/vh dynamically in raw declarations and updates live', () => {
    const nw = createNitroWind({
      css: `
        @theme {
          --gutter: 16px;
          --radius-card: 12px;
        }
        @layer theme {
          :root {
            @variant light {
              --surface: #ffffff;
              --ink: #09090b;
              --grad-from: #3b82f6;
              --grad-to: #8b5cf6;
              --shadow-c: rgba(0, 0, 0, 0.1);
            }
            @variant dark {
              --surface: #18181b;
              --ink: #fafafa;
              --grad-from: #1d4ed8;
              --grad-to: #6d28d9;
              --shadow-c: rgba(0, 0, 0, 0.5);
            }
          }
        }
        .dynamic-card {
          padding: calc(var(--gutter) + 4px);
          width: clamp(200px, calc(50vw - var(--gutter)), 400px);
          height: 25vh;
          background-color: var(--surface);
          border-radius: var(--radius-card);
          box-shadow: 0 4px 12px var(--shadow-c);
          color: var(--ink);
          font-size: max(14px, 2vw);
        }
        .dynamic-grad {
          background-image: linear-gradient(to right, var(--grad-from), var(--grad-to));
        }
      `,
    })

    const deps = nw.dependencies('dynamic-card')
    expect(deps.viewport).toBe(true)
    expect(deps.variables).toEqual(['--gutter', '--ink', '--radius-card', '--shadow-c', '--surface'])

    // Without viewport, viewport-dependent properties are silently omitted while others resolve
    const noVp = nw.resolve('dynamic-card', { theme: 'light', colorScheme: 'light' })
    expect(noVp.layout).toEqual({ padding: 20 })
    expect(noVp.style?.background).toBe(0xffffffff)
    expect(noVp.style?.cornerRadius).toBe(12)
    expect(noVp.text).toEqual({ color: 0x09090bff })

    // With viewport 600x800: 50vw = 300, 300 - 16 = 284 (clamped [200, 400] -> 284); 25vh = 200; max(14, 12) = 14
    const light = nw.resolve('dynamic-card', {
      theme: 'light',
      colorScheme: 'light',
      viewport: { width: 600, height: 800 },
    })
    expect(light.layout).toEqual({ padding: 20, width: 284, height: 200 })
    expect(light.style?.background).toBe(0xffffffff)
    expect(light.style?.boxShadow?.[0]?.color).toBe(0x0000001a)
    expect(light.text).toEqual({ color: 0x09090bff, fontSize: 14 })

    // Switch to dark theme and wider viewport 1000x800: 50vw = 500, 500 - 16 = 484 -> clamped to 400; max(14, 20) = 20
    const dark = nw.resolve('dynamic-card', {
      theme: 'dark',
      colorScheme: 'dark',
      viewport: { width: 1000, height: 800 },
    })
    expect(dark.layout).toEqual({ padding: 20, width: 400, height: 200 })
    expect(dark.style?.background).toBe(0x18181bff)
    expect(dark.style?.boxShadow?.[0]?.color).toBe(0x00000080)
    expect(dark.text).toEqual({ color: 0xfafafaff, fontSize: 20 })

    // Runtime updateCSSVariables updates custom class resolution
    nw.updateCSSVariables({ '--gutter': '24px' })
    const updated = nw.resolve('dynamic-card', {
      theme: 'light',
      colorScheme: 'light',
      viewport: { width: 600, height: 800 },
    })
    expect(updated.layout).toEqual({ padding: 28, width: 276, height: 200 })

    // Dynamic linear-gradient with theme variables
    expect(nw.dependencies('dynamic-grad').variables).toEqual(['--grad-from', '--grad-to'])
    expect(nw.resolve('dynamic-grad', { theme: 'dark', colorScheme: 'dark' }).style?.background).toEqual({
      type: 'linear-gradient',
      colors: [0x1d4ed8ff, 0x6d28d9ff],
      start: { x: 0, y: 0.5 },
      end: { x: 1, y: 0.5 },
    })
  })
})

describe('CSS custom classes — nested @variant & outer variants & ADR-0001', () => {
  test('supports arbitrarily nested @variant blocks and tracks all ClassDependencies accurately', () => {
    const nw = createNitroWind({
      css: `
        @layer theme {
          :root {
            @variant premium {
              color-scheme: dark;
            }
          }
        }
        .panel {
          padding: 12px;
          background-color: #ffffff;
          @variant dark {
            background-color: #18181b;
            @variant md {
              padding: 24px;
              @variant ios {
                border-radius: 20px;
              }
            }
          }
          @variant premium {
            background-color: #3b0764;
          }
          @variant motion-reduce {
            opacity: 1;
          }
        }
      `,
    })

    const deps = nw.dependencies('panel')
    expect(deps.colorScheme).toBe(true)
    expect(deps.themes).toEqual(['premium'])
    expect(deps.breakpoints).toEqual([768])
    expect(deps.reducedMotion).toBe(true)

    expect(nw.resolve('panel', { theme: 'light', colorScheme: 'light', platform: 'ios' })).toEqual({
      layout: { padding: 12 },
      style: { background: 0xffffffff },
    })

    expect(
      nw.resolve('panel', {
        theme: 'dark',
        colorScheme: 'dark',
        platform: 'ios',
        viewport: { width: 800, height: 600 },
        reducedMotion: true,
      }),
    ).toEqual({
      layout: { padding: 24 },
      style: { background: 0x18181bff, cornerRadius: 20, opacity: 1 },
    })

    // On android, nested @variant ios does not match
    expect(
      nw.resolve('panel', {
        theme: 'dark',
        colorScheme: 'dark',
        platform: 'android',
        viewport: { width: 800, height: 600 },
      }),
    ).toEqual({
      layout: { padding: 24 },
      style: { background: 0x18181bff },
    })

    // On premium (colorScheme: 'dark'): @variant dark matches (padding 24, radius 20) AND @variant premium wins for background (ADR-0001)!
    expect(
      nw.resolve('panel', {
        theme: 'premium',
        colorScheme: 'dark',
        platform: 'ios',
        viewport: { width: 800, height: 600 },
      }),
    ).toEqual({
      layout: { padding: 24 },
      style: { background: 0x3b0764ff, cornerRadius: 20 },
    })
  })

  test('supports all NitroWind outer variants on custom classes and honors ADR-0001 precedence', () => {
    const nw = createNitroWind({
      css: `
        @layer theme {
          :root {
            @variant premium {
              color-scheme: dark;
            }
          }
        }
        .surface-light { background-color: #ffffff; }
        .surface-dark { background-color: #18181b; }
        .surface-premium { background-color: #3b0764; }
        .wide-pad { padding: 32px; }
        .ios-round { border-radius: 16px; }
        .android-round { border-radius: 4px; }
        .portrait-gap { gap: 8px; }
        .landscape-gap { gap: 24px; }
        .calm { opacity: 0.9; }
      `,
    })

    const cls =
      'light:surface-light premium:surface-premium dark:surface-dark md:wide-pad ios:ios-round android:android-round portrait:portrait-gap landscape:landscape-gap motion-reduce:calm'
    const deps = nw.dependencies(cls)
    expect(deps.colorScheme).toBe(true)
    expect(deps.themes).toEqual(['premium'])
    expect(deps.breakpoints).toEqual([768])
    expect(deps.orientation).toBe(true)
    expect(deps.reducedMotion).toBe(true)

    // ADR-0001: premium:surface-premium wins over dark:surface-dark even though dark: comes after premium:!
    expect(
      nw.resolve(cls, {
        theme: 'premium',
        colorScheme: 'dark',
        platform: 'ios',
        viewport: { width: 800, height: 600 },
        reducedMotion: true,
      }),
    ).toEqual({
      layout: { padding: 32, gap: 24 },
      style: { background: 0x3b0764ff, cornerRadius: 16, opacity: 0.9 },
    })

    // Dark theme (not premium), android, portrait, narrow viewport
    expect(
      nw.resolve(cls, {
        theme: 'dark',
        colorScheme: 'dark',
        platform: 'android',
        viewport: { width: 400, height: 800 },
        reducedMotion: false,
      }),
    ).toEqual({
      layout: { gap: 8 },
      style: { background: 0x18181bff, cornerRadius: 4 },
    })
  })

  test('ADR-0001: @variant <theme> wins over later @variant dark inside a custom class', () => {
    const nw = createNitroWind({
      css: `
        @layer theme {
          :root {
            @variant premium {
              color-scheme: dark;
            }
          }
        }
        .card {
          @variant premium {
            background-color: #3b0764;
          }
          @variant dark {
            background-color: #18181b;
          }
        }
      `,
    })

    expect(nw.resolve('card', { theme: 'premium', colorScheme: 'dark' }).style).toEqual({
      background: 0x3b0764ff,
    })
    expect(nw.resolve('card', { theme: 'dark', colorScheme: 'dark' }).style).toEqual({
      background: 0x18181bff,
    })
  })
})

describe('CSS custom classes — component vs utility precedence in resolver and cn()', () => {
  afterEach(() => {
    configure({})
  })

  test('utilities and @utility always override .class and @layer components regardless of order in resolver and cn()', () => {
    const css = `
      .card {
        padding: 16px;
        background-color: #ffffff;
        @variant dark {
          background-color: #18181b;
        }
      }

      @layer components {
        .btn {
          @apply px-4 py-2 bg-blue-500;
        }
      }

      @utility pad-xl {
        padding: 40px;
      }

      @utility surface-accent {
        background-color: #ef4444;
      }
    `

    configure({ css })

    // Resolver: built-in utility beats .card even when written BEFORE .card!
    expect(tw('p-8 card')).toEqual({
      layout: { padding: 32 },
      style: { background: 0xffffffff },
    })
    expect(tw('card p-8')).toEqual({
      layout: { padding: 32 },
      style: { background: 0xffffffff },
    })

    // Built-in utility beats @layer components .btn even when written before it!
    expect(tw('bg-green-500 btn').style).toEqual({ background: 0x00c950ff })
    expect(tw('px-8 btn').layout).toEqual({ paddingHorizontal: 32, paddingVertical: 8 })

    // Built-in utility beats .card's nested @variant dark too!
    const nw = createNitroWind({ css })
    expect(nw.resolve('bg-green-500 card', { colorScheme: 'dark' }).style).toEqual({
      background: 0x00c950ff,
    })

    // @utility beats component class regardless of order
    expect(tw('pad-xl card')).toEqual({
      layout: { padding: 40 },
      style: { background: 0xffffffff },
    })
    expect(tw('card pad-xl')).toEqual({
      layout: { padding: 40 },
      style: { background: 0xffffffff },
    })

    // @utility vs built-in utility: last class wins!
    expect(tw('p-8 pad-xl').layout).toEqual({ padding: 40 })
    expect(tw('pad-xl p-8').layout).toEqual({ padding: 32 })
    expect(tw('bg-blue-500 surface-accent').style).toEqual({ background: 0xef4444ff })
    expect(tw('surface-accent bg-blue-500').style).toEqual({ background: 0x2b7fffff })

    // cn() enforces component-vs-utility rank ordering!
    expect(cn('p-8 card')).toBe('card p-8')
    expect(cn('p-8', 'card')).toBe('card p-8')
    expect(cn('p-4', 'p-8', 'card')).toBe('card p-8')
    expect(cn('bg-green-500', 'btn')).toBe('btn bg-green-500')
    expect(cn('pad-xl', 'card')).toBe('card pad-xl')
    expect(cn('card', 'p-4', 'card')).toBe('card p-4')
    expect(cn('p-8', 'dark:card')).toBe('dark:card p-8')

    // cn() preserves last-wins between @utility and built-in utilities
    expect(tw(cn('p-8', 'pad-xl')).layout).toEqual({ padding: 40 })
    expect(tw(cn('pad-xl', 'p-8')).layout).toEqual({ padding: 32 })
    expect(tw(cn('p-8', 'card')).layout).toEqual({ padding: 32 })

    // cn() deduplicates single-group @utility against built-in utilities while preserving multi-group @utility when partially overridden
    configure({
      css: `
        @utility pad-only { padding: 24px; }
        @utility pad-box { padding: 24px; border-radius: 12px; }
      `,
    })
    expect(cn('p-4', 'pad-only')).toBe('pad-only')
    expect(cn('pad-only', 'p-4')).toBe('p-4')
    expect(cn('p-4', 'pad-box')).toBe('pad-box')
    expect(cn('pad-box', 'p-4')).toBe('pad-box p-4')
    expect(cn('pad-box', 'p-4', 'rounded-md')).toBe('p-4 rounded-md')
  })

  test('supports comma-separated selectors, forward @apply, and @import custom classes', () => {
    const warnings: CSSWarning[] = []
    const parsed = parseCSS(
      `
        @import './shared.css';
        .elevated {
          @apply card shadow-md;
        }
        .a, .b, .a:hover {
          padding: 12px;
          cursor: pointer;
        }
      `,
      {
        filename: 'main.css',
        resolveImport: (specifier) => {
          if (specifier === './shared.css') {
            return { css: '.card { background-color: #ffffff; border-radius: 8px; }', filename: 'shared.css' }
          }
          throw new Error(`Unexpected import ${specifier}`)
        },
        onWarning: (w) => warnings.push(w),
      },
    )

    // Only 1 warning for `.a:hover` and 1 warning for `cursor: pointer` (not duplicated across .a and .b)
    expect(warnings.map((w) => w.code)).toEqual(['unsupported-rule', 'unsupported-declaration'])

    const nw = createNitroWind({ css: parsed })
    expect(nw.resolve('a').layout).toEqual({ padding: 12 })
    expect(nw.resolve('b').layout).toEqual({ padding: 12 })
    expect(nw.resolve('elevated').style?.background).toBe(0xffffffff)
    expect(nw.resolve('elevated').style?.cornerRadius).toBe(8)
    expect(nw.resolve('elevated').style?.boxShadow).toBeDefined()
  })
})

describe('CSS custom classes — unsupported CSS diagnostics & partial preservation', () => {
  test('emits warnings with accurate line/column for unsupported selectors, at-rules, and properties while preserving supported rules', () => {
    const warnings: CSSWarning[] = []
    const css = [
      '.card {', // line 1
      '  padding: 16px;', // line 2
      '  cursor: pointer;', // line 3 — unsupported
      '  box-sizing: border-box;', // line 4 — unsupported
      '  display: grid;', // line 5 — unsupported value
      '  z-index: 10;', // line 6 — unsupported
      '  letter-spacing: 0.05em;', // line 7 — unsupported
      '  background-color: #ffffff;', // line 8 — supported!
      '}', // line 9
      '.card:hover { opacity: 0.8; }', // line 10 — unsupported selector
      'div > p { color: #000000; }', // line 11 — unsupported combinator
      '#hero { padding: 8px; }', // line 12 — unsupported ID selector
      'div { margin: 4px; }', // line 13 — unsupported element selector
      '@media (hover: hover) { .hover-only { opacity: 0.5; } }', // line 14 — unsupported at-rule
      '.valid-after { border-radius: 8px; }', // line 15 — supported!
    ].join('\n')

    const parsed = parseCSS(css, {
      filename: 'global.css',
      onWarning: (w) => warnings.push(w),
    })

    expect(warnings).toHaveLength(10)
    expect(warnings.map((w) => [w.code, w.line, w.file])).toEqual([
      ['unsupported-declaration', 3, 'global.css'],
      ['unsupported-declaration', 4, 'global.css'],
      ['unsupported-declaration', 5, 'global.css'],
      ['unsupported-declaration', 6, 'global.css'],
      ['unsupported-declaration', 7, 'global.css'],
      ['unsupported-rule', 10, 'global.css'],
      ['unsupported-rule', 11, 'global.css'],
      ['unsupported-rule', 12, 'global.css'],
      ['unsupported-rule', 13, 'global.css'],
      ['unsupported-at-rule', 14, 'global.css'],
    ])
    expect(warnings[0]!.column).toBe(3)
    expect(warnings[5]!.column).toBe(1)

    // Supported rules and declarations are preserved intact!
    const nw = createNitroWind({ css: parsed })
    expect(nw.resolve('card')).toEqual({
      layout: { padding: 16 },
      style: { background: 0xffffffff },
    })
    expect(nw.resolve('valid-after')).toEqual({
      style: { cornerRadius: 8 },
    })

    // strict: true throws CSSParseError at the first warning location
    try {
      parseCSS(css, { filename: 'global.css', strict: true })
      expect.unreachable('Expected CSSParseError in strict mode')
    } catch (error) {
      expect(error).toBeInstanceOf(CSSParseError)
      expect((error as CSSParseError).line).toBe(3)
      expect((error as CSSParseError).column).toBe(3)
      expect((error as CSSParseError).file).toBe('global.css')
    }
  })

  test('warns on unsupported filter, transform, background-image, position, and overflow values while keeping valid siblings', () => {
    const warnings: CSSWarning[] = []
    const css = `
      .mixed {
        padding: 12px;
        filter: blur(8px);
        transform: skewX(10deg);
        background-image: radial-gradient(#fff, #000);
        position: fixed;
        overflow: auto;
        flex-basis: 100px;
        opacity: 0.5;
      }
    `
    const parsed = parseCSS(css, { onWarning: (w) => warnings.push(w) })
    expect(warnings.map((w) => w.code)).toEqual([
      'unsupported-declaration',
      'unsupported-declaration',
      'unsupported-declaration',
      'unsupported-declaration',
      'unsupported-declaration',
      'unsupported-declaration',
    ])

    const nw = createNitroWind({ css: parsed })
    expect(nw.resolve('mixed')).toEqual({
      layout: { padding: 12 },
      style: { opacity: 0.5 },
    })
  })
})

describe('CSS custom classes — react-reconciler render reactivity', () => {
  afterEach(() => {
    configure({})
  })

  function createControllableEnv() {
    let scheme: ColorScheme = 'light'
    let viewport: ViewportSize = { width: 390, height: 844 }
    const schemeListeners = new Set<(s: ColorScheme) => void>()
    const vpListeners = new Set<(v: ViewportSize) => void>()

    const environment: NitroWindEnvironment = {
      platform: 'ios',
      getColorScheme: () => scheme,
      setColorScheme: (next) => {
        if (next === 'light' || next === 'dark') scheme = next
      },
      subscribeColorScheme: (l) => {
        schemeListeners.add(l)
        return () => schemeListeners.delete(l)
      },
      getViewportSize: () => viewport,
      subscribeViewportSize: (l) => {
        vpListeners.add(l)
        return () => vpListeners.delete(l)
      },
    }

    return {
      environment,
      setViewport(next: ViewportSize) {
        viewport = next
        for (const l of vpListeners) l(next)
      },
    }
  }

  const transform = createElementTransform((type, props) => createElement(type, props))
  function host(type: string, props: Record<string, unknown>): ReactElement {
    const [nextType, nextProps] = transform(type, props, false)
    return createElement(nextType as string, nextProps)
  }

  function find(nodes: readonly HostNode[], testID: string): HostNode | undefined {
    for (const node of nodes) {
      if (node.props.testID === testID) return node
      const inner = find(node.children, testID)
      if (inner !== undefined) return inner
    }
    return undefined
  }

  test('renders JSX className with custom classes and re-renders reactively on theme, variable, viewport, and scope changes', () => {
    const env = createControllableEnv()
    configure({
      environment: env.environment,
      unknownClasses: 'throw',
      css: `
        @theme {
          --card-pad: 16px;
        }
        @layer theme {
          :root {
            @variant light {
              --surface: #ffffff;
              --ink: #09090b;
            }
            @variant dark {
              --surface: #18181b;
              --ink: #fafafa;
            }
            @variant premium {
              color-scheme: dark;
              --surface: #2e1065;
              --ink: #f5d0fe;
            }
          }
        }
        @layer components {
          .card {
            padding: var(--card-pad);
            background-color: var(--surface);
            border-radius: 12px;
            @variant md {
              width: 50vw;
            }
          }
          .card-title {
            color: var(--ink);
            font-size: 18px;
            font-weight: 600;
          }
        }
      `,
    })

    function App(): ReactElement {
      return host('View', {
        testID: 'root',
        children: [
          host('View', { key: 'a', testID: 'card', className: 'card' }),
          host('View', { key: 'b', testID: 'override', className: 'p-8 card' }),
          host('Text', { key: 'c', testID: 'title', className: 'card-title' }),
          createElement(
            ScopedTheme,
            { key: 'd', theme: 'premium' as never },
            createElement(
              ScopedVariables,
              { variables: { '--card-pad': '28px' } },
              host('View', { testID: 'scoped-card', className: 'card' }),
            ),
          ),
        ],
      })
    }

    const root = createTestRoot()
    act(() => {
      root.render(createElement(App))
    })

    // Initial light theme, 390px viewport
    expect(find(root.children, 'card')?.props.layout).toEqual({ padding: 16 })
    expect(find(root.children, 'card')?.props.style).toEqual({ background: 0xffffffff, cornerRadius: 12 })
    // Component vs utility precedence in JSX className (`p-8 card` -> `p-8` wins!)
    expect(find(root.children, 'override')?.props.layout).toEqual({ padding: 32 })
    expect(find(root.children, 'title')?.props.color).toBe(0x09090bff)
    expect(find(root.children, 'title')?.props.fontSize).toBe(18)
    expect(find(root.children, 'title')?.props.fontWeight).toBe('semibold')
    // ScopedTheme + ScopedVariables work through custom classes
    expect(find(root.children, 'scoped-card')?.props.layout).toEqual({ padding: 28 })
    expect(find(root.children, 'scoped-card')?.props.style).toEqual({ background: 0x2e1065ff, cornerRadius: 12 })

    // Switch theme to dark
    act(() => {
      void setTheme('dark')
    })
    expect(find(root.children, 'card')?.props.style).toEqual({ background: 0x18181bff, cornerRadius: 12 })
    expect(find(root.children, 'title')?.props.color).toBe(0xfafafaff)

    // Update CSS variable live
    act(() => {
      updateCSSVariables({ '--card-pad': '24px' })
    })
    expect(find(root.children, 'card')?.props.layout).toEqual({ padding: 24 })
    // ScopedVariables inner override still wins
    expect(find(root.children, 'scoped-card')?.props.layout).toEqual({ padding: 28 })

    // Resize viewport across md breakpoint (800px -> 50vw = 400)
    act(() => {
      env.setViewport({ width: 800, height: 600 })
    })
    expect(find(root.children, 'card')?.props.layout).toEqual({ padding: 24, width: 400 })

    act(() => {
      root.unmount()
    })
  })
})
