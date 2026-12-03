import { describe, expect, spyOn, test } from 'bun:test'
import { parseColor } from '../src/color'
import { cn, compareClassPrecedence, createNitroWind } from '../src/core'
import { mergeScopedVariables } from '../src/variables'

const nw = createNitroWind({ unknownClasses: 'throw' })
const resolve = (className: string, context = {}) => nw.resolve(className, context)

describe('layout', () => {
  test('spacing uses the 4pt scale, px, fractions, arbitrary values and negatives', () => {
    expect(resolve('p-4 px-2.5 mt-px -mb-3 mx-auto w-1/3 h-[37px] min-h-[50%] max-w-md').layout).toEqual({
      padding: 16,
      paddingHorizontal: 10,
      marginTop: 1,
      marginBottom: -12,
      marginHorizontal: 'auto',
      width: '33.3333%',
      height: 37,
      minHeight: '50%',
      maxWidth: 448,
    })
  })

  test('size, full, inset and gaps', () => {
    expect(resolve('size-10 absolute inset-0 -top-2 gap-2 gap-x-4 gap-y-[3px] w-full').layout).toEqual({
      width: '100%',
      height: 40,
      position: 'absolute',
      top: -8,
      right: 0,
      bottom: 0,
      left: 0,
      gap: 8,
      columnGap: 16,
      rowGap: 3,
    })
  })

  test('flexbox', () => {
    expect(
      resolve('flex flex-1 flex-row-reverse flex-wrap justify-between items-center self-end grow-0 shrink').layout,
    ).toEqual({
      flex: 1,
      flexDirection: 'row-reverse',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      alignItems: 'center',
      alignSelf: 'flex-end',
      flexGrow: 0,
      flexShrink: 1,
    })
    expect(resolve('flex-none').layout).toEqual({ flexGrow: 0, flexShrink: 0 })
  })

  test('aspect ratios, overflow and border widths', () => {
    expect(resolve('aspect-video overflow-hidden border').layout).toEqual({
      aspectRatio: 16 / 9,
      overflow: 'hidden',
      borderWidth: 1,
    })
    expect(resolve('aspect-[4/3] border-2').layout).toEqual({ aspectRatio: 4 / 3, borderWidth: 2 })
    expect(resolve('aspect-square border-[3px]').layout).toEqual({ aspectRatio: 1, borderWidth: 3 })
  })
})

describe('style', () => {
  test('colors come from Tailwind v4 and accept opacity modifiers', () => {
    expect(resolve('bg-red-500').style).toEqual({ background: 0xfb2c36ff })
    expect(resolve('bg-red-500/50').style).toEqual({ background: 0xfb2c3680 })
    expect(resolve('bg-black/[0.25] border-white').style).toEqual({ background: 0x00000040, borderColor: 0xffffffff })
    expect(resolve('bg-[#0af] bg-transparent').style).toEqual({ background: 0x00000000 })
    expect(resolve('bg-[rgb(255_0_0/50%)]').style).toEqual({ background: 0xff000080 })
  })

  test('opacity and corners', () => {
    expect(resolve('opacity-75 rounded-2xl corner-continuous').style).toEqual({
      opacity: 0.75,
      cornerRadius: 16,
      cornerCurve: 'continuous',
    })
    expect(resolve('rounded').style).toEqual({ cornerRadius: 4 })
    expect(resolve('rounded-full').style).toEqual({ cornerRadius: 9999 })
  })

  test('side-specific radii mask corners', () => {
    expect(resolve('rounded-t-lg rounded-bl-lg').style).toEqual({
      cornerRadius: 8,
      maskedCorners: ['topLeft', 'topRight', 'bottomLeft'],
    })
    // A later plain `rounded-*` rounds every corner again.
    expect(resolve('rounded-t-lg rounded-md').style).toEqual({ cornerRadius: 6 })
  })

  test('transforms', () => {
    expect(resolve('translate-x-4 -translate-y-px scale-150 scale-x-50 -rotate-45').style).toEqual({
      translateX: 16,
      translateY: -1,
      scale: 1.5,
      scaleX: 0.5,
      rotate: -45,
    })
    expect(resolve('rotate-[12.5deg]').style).toEqual({ rotate: 12.5 })
  })

  test('linear gradients', () => {
    expect(resolve('bg-linear-to-r from-red-500 via-white to-blue-600').style).toEqual({
      background: {
        type: 'linear-gradient',
        colors: [0xfb2c36ff, 0xffffffff, 0x155dfcff],
        start: { x: 0, y: 0.5 },
        end: { x: 1, y: 0.5 },
      },
    })
    // Angles follow CSS: 90deg points right.
    const angled = resolve('bg-linear-90 from-black to-white').style?.background as { start: unknown; end: unknown }
    expect(angled.start).toEqual({ x: 0, y: 0.5 })
    expect(angled.end).toEqual({ x: 1, y: 0.5 })
    // A missing end stop fades to transparent.
    expect((resolve('bg-gradient-to-b from-black').style?.background as { colors: number[] }).colors).toEqual([
      0x000000ff, 0x00000000,
    ])
  })

  test('box shadows, shadow colors and inset shadows', () => {
    expect(resolve('shadow-md').style?.boxShadow).toEqual([
      { offsetX: 0, offsetY: 4, blurRadius: 6, spreadDistance: -1, color: 0x0000001a },
      { offsetX: 0, offsetY: 2, blurRadius: 4, spreadDistance: -2, color: 0x0000001a },
    ])
    // Shadow colors keep each layer's alpha unless they set their own.
    expect(resolve('shadow-2xs shadow-red-500').style?.boxShadow).toEqual([
      { offsetX: 0, offsetY: 1, blurRadius: 0, spreadDistance: 0, color: 0xfb2c360d },
    ])
    expect(resolve('shadow-2xs shadow-red-500/50').style?.boxShadow?.[0]?.color).toBe(0xfb2c3680)
    expect(resolve('inset-shadow-xs shadow-xs').style?.boxShadow?.map((s) => s.inset ?? false)).toEqual([true, false])
    expect(resolve('shadow-[0_8px_16px_rgb(0_0_0/0.2)]').style?.boxShadow).toEqual([
      { offsetX: 0, offsetY: 8, blurRadius: 16, spreadDistance: 0, inset: false, color: 0x00000033 },
    ])
    expect(resolve('shadow-md shadow-none').style?.boxShadow).toEqual([])
  })

  test('image tint and drop shadows', () => {
    expect(resolve('tint-blue-600 drop-shadow-md').style).toEqual({
      tintColor: 0x155dfcff,
      filter: [{ dropShadow: { offsetX: 0, offsetY: 3, standardDeviation: 1.5, color: 0x0000001f } }],
    })
  })
})

describe('text', () => {
  test('size, weight, color, alignment', () => {
    expect(resolve('text-lg font-semibold text-zinc-900 text-center').text).toEqual({
      fontSize: 18,
      lineHeight: 28,
      fontWeight: 'semibold',
      color: 0x18181bff,
      textAlign: 'center',
    })
    expect(resolve('font-black text-right').text).toEqual({ fontWeight: 'bold', textAlign: 'end' })
    expect(resolve('font-light').text).toEqual({ fontWeight: 'regular' })
  })

  test('line height from leading overrides text size when placed after it', () => {
    expect(resolve('text-2xl leading-tight').text).toEqual({ fontSize: 24, lineHeight: 30 })
    expect(resolve('text-2xl leading-6').text).toEqual({ fontSize: 24, lineHeight: 24 })
    expect(resolve('text-sm/7').text).toEqual({ fontSize: 14, lineHeight: 28 })
    expect(resolve('text-[15px] leading-[1.2]').text).toEqual({ fontSize: 15, lineHeight: 18 })
    // Without a size, multipliers scale NitroUI's default 17pt text.
    expect(resolve('leading-loose').text).toEqual({ lineHeight: 34 })
  })

  test('truncation', () => {
    expect(resolve('truncate').text).toEqual({ numberOfLines: 1, ellipsizeMode: 'tail' })
    expect(resolve('line-clamp-3 text-clip').text).toEqual({ numberOfLines: 3, ellipsizeMode: 'clip' })
    expect(resolve('line-clamp-none').text).toEqual({ numberOfLines: 0 })
  })
})

describe('variants', () => {
  test('dark and light follow the color scheme', () => {
    const className = 'bg-white dark:bg-black light:p-1'
    expect(resolve(className, { colorScheme: 'light' })).toEqual({
      layout: { padding: 4 },
      style: { background: 0xffffffff },
    })
    expect(resolve(className, { colorScheme: 'dark' })).toEqual({ style: { background: 0x000000ff } })
    expect(nw.dependencies(className)).toEqual({
      colorScheme: true,
      themes: [],
      reducedMotion: false,
      breakpoints: [],
      variables: [],
      orientation: false,
      viewport: false,
    })
    expect(nw.dependencies('bg-white ios:p-2')).toEqual({
      colorScheme: false,
      themes: [],
      reducedMotion: false,
      breakpoints: [],
      variables: [],
      orientation: false,
      viewport: false,
    })
  })

  test('motion-reduce and motion-safe follow reducedMotion', () => {
    const className = 'p-1 motion-safe:p-2 motion-reduce:p-4 dark:motion-reduce:bg-black'
    // Default (omitted) is "no preference": motion-safe matches, motion-reduce never does.
    expect(resolve(className)).toEqual({ layout: { padding: 8 } })
    expect(resolve(className, { reducedMotion: false })).toEqual({ layout: { padding: 8 } })
    expect(resolve(className, { reducedMotion: true })).toEqual({ layout: { padding: 16 } })
    expect(resolve(className, { colorScheme: 'dark', reducedMotion: true })).toEqual({
      layout: { padding: 16 },
      style: { background: 0x000000ff },
    })
    expect(nw.dependencies('motion-reduce:p-4')).toEqual({
      colorScheme: false,
      themes: [],
      reducedMotion: true,
      breakpoints: [],
      variables: [],
      orientation: false,
      viewport: false,
    })
    expect(nw.dependencies('motion-safe:p-2')).toEqual({
      colorScheme: false,
      themes: [],
      reducedMotion: true,
      breakpoints: [],
      variables: [],
      orientation: false,
      viewport: false,
    })
    expect(nw.dependencies(className)).toEqual({
      colorScheme: true,
      themes: [],
      reducedMotion: true,
      breakpoints: [],
      variables: [],
      orientation: false,
      viewport: false,
    })
  })

  test('platform variants and stacking', () => {
    const className = 'p-1 ios:p-2 android:p-3 dark:ios:p-4'
    expect(resolve(className, { platform: 'ios' }).layout).toEqual({ padding: 8 })
    expect(resolve(className, { platform: 'android' }).layout).toEqual({ padding: 12 })
    expect(resolve(className, { platform: 'ios', colorScheme: 'dark' }).layout).toEqual({ padding: 16 })
  })

  test('important modifiers are accepted', () => {
    expect(resolve('!p-2 m-1!').layout).toEqual({ padding: 8, margin: 4 })
  })
})

describe('breakpoints', () => {
  const cases: { name: string; className: string; width?: number; expectedPadding: number }[] = [
    // Named min breakpoints (sm 640, md 768, lg 1024, xl 1280, 2xl 1536)
    {
      name: 'below sm uses base',
      className: 'p-1 sm:p-2 md:p-3 lg:p-4 xl:p-5 2xl:p-6',
      width: 639,
      expectedPadding: 4,
    },
    {
      name: 'exact sm matches sm',
      className: 'p-1 sm:p-2 md:p-3 lg:p-4 xl:p-5 2xl:p-6',
      width: 640,
      expectedPadding: 8,
    },
    {
      name: 'exact md matches md',
      className: 'p-1 sm:p-2 md:p-3 lg:p-4 xl:p-5 2xl:p-6',
      width: 768,
      expectedPadding: 12,
    },
    {
      name: 'exact lg matches lg',
      className: 'p-1 sm:p-2 md:p-3 lg:p-4 xl:p-5 2xl:p-6',
      width: 1024,
      expectedPadding: 16,
    },
    {
      name: 'exact xl matches xl',
      className: 'p-1 sm:p-2 md:p-3 lg:p-4 xl:p-5 2xl:p-6',
      width: 1280,
      expectedPadding: 20,
    },
    {
      name: 'exact 2xl matches 2xl',
      className: 'p-1 sm:p-2 md:p-3 lg:p-4 xl:p-5 2xl:p-6',
      width: 1536,
      expectedPadding: 24,
    },
    { name: 'min-<name> alias', className: 'p-1 min-md:p-4', width: 768, expectedPadding: 16 },

    // max-* uses strict < so md: and max-md: never overlap
    { name: 'max-md matches below 768', className: 'p-1 max-md:p-3', width: 767, expectedPadding: 12 },
    { name: 'max-md does not match at 768', className: 'p-1 max-md:p-3', width: 768, expectedPadding: 4 },

    // Arbitrary min-[v] and max-[v] in rem, px, pt, and bare points
    { name: 'min-[30rem] matches at 480', className: 'p-1 min-[30rem]:p-4', width: 480, expectedPadding: 16 },
    { name: 'min-[30rem] misses at 479', className: 'p-1 min-[30rem]:p-4', width: 479, expectedPadding: 4 },
    { name: 'max-[600px] matches below 600', className: 'p-1 max-[600px]:p-5', width: 599, expectedPadding: 20 },
    { name: 'max-[600px] misses at 600', className: 'p-1 max-[600px]:p-5', width: 600, expectedPadding: 4 },
    { name: 'min-[500pt] matches at 500', className: 'p-1 min-[500pt]:p-3', width: 500, expectedPadding: 12 },

    // Stacked ranges (AND)
    { name: 'md:max-xl misses below md', className: 'p-1 md:max-xl:p-6', width: 767, expectedPadding: 4 },
    { name: 'md:max-xl matches at md', className: 'p-1 md:max-xl:p-6', width: 768, expectedPadding: 24 },
    { name: 'md:max-xl matches below xl', className: 'p-1 md:max-xl:p-6', width: 1279, expectedPadding: 24 },
    { name: 'md:max-xl misses at xl', className: 'p-1 md:max-xl:p-6', width: 1280, expectedPadding: 4 },

    // Ranking regardless of class order
    {
      name: 'breakpoint beats unconditional even when earlier',
      className: 'sm:p-8 p-2',
      width: 700,
      expectedPadding: 32,
    },
    {
      name: 'max-* beats unconditional even when earlier',
      className: 'max-md:p-8 p-2',
      width: 500,
      expectedPadding: 32,
    },
    {
      name: 'larger min beats smaller min regardless of order',
      className: 'lg:p-8 sm:p-4 md:p-6',
      width: 1100,
      expectedPadding: 32,
    },
    { name: 'larger min beats smaller min at md', className: 'lg:p-8 sm:p-4 md:p-6', width: 800, expectedPadding: 24 },
    {
      name: 'smaller max beats larger max regardless of order',
      className: 'max-sm:p-2 max-lg:p-6 max-md:p-4',
      width: 500,
      expectedPadding: 8,
    },
    {
      name: 'smaller max beats larger max at 700',
      className: 'max-sm:p-2 max-lg:p-6 max-md:p-4',
      width: 700,
      expectedPadding: 16,
    },
    { name: 'min beats max regardless of order', className: 'sm:p-4 max-lg:p-2', width: 700, expectedPadding: 16 },
    {
      name: 'arbitrary min ranks by value',
      className: 'md:p-6 min-[700px]:p-5 sm:p-4',
      width: 720,
      expectedPadding: 20,
    },
    {
      name: 'arbitrary max ranks by value',
      className: 'max-sm:p-2 max-[700px]:p-4 max-md:p-6',
      width: 650,
      expectedPadding: 16,
    },
    {
      name: 'equal breakpoint value falls back to class order',
      className: 'sm:p-2 min-[640px]:p-4',
      width: 700,
      expectedPadding: 16,
    },
    {
      name: 'equal breakpoint value falls back to class order (reversed)',
      className: 'min-[640px]:p-4 sm:p-2',
      width: 700,
      expectedPadding: 8,
    },

    // No viewport: every viewport variant is false
    {
      name: 'no viewport makes min false',
      className: 'p-1 sm:p-4 min-[0px]:p-6',
      width: undefined,
      expectedPadding: 4,
    },
    {
      name: 'no viewport makes max false',
      className: 'p-1 max-2xl:p-4 max-[9999px]:p-6',
      width: undefined,
      expectedPadding: 4,
    },
  ]

  for (const c of cases) {
    test(c.name, () => {
      const context = c.width === undefined ? {} : { viewport: { width: c.width, height: 800 } }
      expect(resolve(c.className, context).layout).toEqual({ padding: c.expectedPadding })
    })
  }

  test('stacks with scheme and platform variants', () => {
    const className = 'p-1 dark:md:p-4 ios:sm:max-lg:p-3'
    expect(
      resolve(className, { platform: 'ios', colorScheme: 'light', viewport: { width: 700, height: 800 } }).layout,
    ).toEqual({
      padding: 12,
    })
    expect(
      resolve(className, { platform: 'ios', colorScheme: 'dark', viewport: { width: 800, height: 800 } }).layout,
    ).toEqual({
      padding: 16,
    })
  })

  test('custom breakpoints work and removed or unknown variants warn once and never match', () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => {})
    const custom = createNitroWind({
      unknownClasses: 'warn',
      tokens: {
        extend: {
          breakpoints: {
            tablet: '700px',
            '2xl': 'initial',
          },
        },
      },
    })

    expect(custom.resolve('p-1 tablet:p-4', { viewport: { width: 700, height: 800 } }).layout).toEqual({ padding: 16 })
    expect(custom.resolve('p-1 max-tablet:p-3', { viewport: { width: 699, height: 800 } }).layout).toEqual({
      padding: 12,
    })

    // Removed 2xl and unknown desktop variants warn once and never match.
    expect(custom.resolve('p-1 2xl:p-8 desktop:p-6', { viewport: { width: 2000, height: 800 } }).layout).toEqual({
      padding: 4,
    })
    expect(custom.resolve('p-1 2xl:p-8 desktop:p-6', { viewport: { width: 2400, height: 800 } }).layout).toEqual({
      padding: 4,
    })
    expect(warn).toHaveBeenCalledTimes(2)
    warn.mockRestore()
  })

  test('dependencies and bucket signatures group widths between tested breakpoints', () => {
    const className = 'p-1 sm:p-2 md:p-4 max-xl:p-3'
    expect(nw.dependencies(className)).toEqual({
      colorScheme: false,
      themes: [],
      reducedMotion: false,
      breakpoints: [640, 768, 1280],
      variables: [],
      orientation: false,
      viewport: false,
    })

    // No viewport is distinct from bucket 0 (where max-* can match).
    const noViewport = nw.signature(className, {})
    const bucket0a = nw.signature(className, { viewport: { width: 390, height: 844 } })
    const bucket0b = nw.signature(className, { viewport: { width: 639, height: 900 } })
    const bucket1 = nw.signature(className, { viewport: { width: 640, height: 844 } })
    const bucket2 = nw.signature(className, { viewport: { width: 768, height: 844 } })
    const bucket3 = nw.signature(className, { viewport: { width: 1280, height: 844 } })

    expect(noViewport).not.toBe(bucket0a)
    expect(bucket0a).toBe(bucket0b)
    expect(bucket0a).not.toBe(bucket1)
    expect(bucket1).not.toBe(bucket2)
    expect(bucket2).not.toBe(bucket3)

    // Same bucket returns the exact same cached frozen object.
    const first = resolve(className, { viewport: { width: 390, height: 844 } })
    const second = resolve(className, { viewport: { width: 639, height: 900 } })
    expect(second).toBe(first)
  })

  test('tier 2 (theme-name) beats tier 1 (breakpoint) and preserves breakpoint ranking inside tier 2', () => {
    const tier0 = { tier: 0 as const, breakpointRank: null, position: 0 }
    const tier1Sm = {
      tier: 1 as const,
      breakpointRank: { group: 1 as const, primary: 640, hasMax: 0 as const, secondary: 0 },
      position: 1,
    }
    const tier1Md = {
      tier: 1 as const,
      breakpointRank: { group: 1 as const, primary: 768, hasMax: 0 as const, secondary: 0 },
      position: 2,
    }
    const tier2Base = { tier: 2 as const, breakpointRank: null, position: 0 }
    const tier2Sm = {
      tier: 2 as const,
      breakpointRank: { group: 1 as const, primary: 640, hasMax: 0 as const, secondary: 0 },
      position: 3,
    }
    const tier2Md = {
      tier: 2 as const,
      breakpointRank: { group: 1 as const, primary: 768, hasMax: 0 as const, secondary: 0 },
      position: 1,
    }

    // Tier 2 always sorts after Tier 1 and Tier 0 (later wins).
    expect(compareClassPrecedence(tier1Md, tier2Base)).toBeLessThan(0)
    expect(compareClassPrecedence(tier0, tier1Sm)).toBeLessThan(0)
    // Inside Tier 2, breakpoint ranking still applies regardless of position.
    expect(compareClassPrecedence(tier2Base, tier2Sm)).toBeLessThan(0)
    expect(compareClassPrecedence(tier2Sm, tier2Md)).toBeLessThan(0)
  })
})

describe('orientation variants', () => {
  const cls = 'p-1 portrait:p-4 landscape:p-8'

  test('portrait matches when height > width', () => {
    expect(resolve(cls, { viewport: { width: 390, height: 844 } }).layout).toEqual({ padding: 16 })
  })

  test('landscape matches when width > height', () => {
    expect(resolve(cls, { viewport: { width: 844, height: 390 } }).layout).toEqual({ padding: 32 })
  })

  test('square viewport counts as portrait (height >= width)', () => {
    expect(resolve(cls, { viewport: { width: 400, height: 400 } }).layout).toEqual({ padding: 16 })
    expect(resolve('landscape:p-8', { viewport: { width: 400, height: 400 } })).toEqual({})
  })

  test('no viewport makes both portrait and landscape false', () => {
    expect(resolve(cls, {})).toEqual({ layout: { padding: 4 } })
    expect(resolve('portrait:p-4 landscape:p-8')).toEqual({})
  })

  test('stacks with scheme, platform, breakpoint, and theme-name variants with correct tier precedence', () => {
    const themed = createNitroWind({
      unknownClasses: 'throw',
      themes: { premium: { colorScheme: 'dark' } },
    })

    // Tier 0: orientation follows class order with unconditional / scheme / platform.
    expect(themed.resolve('portrait:p-4 p-2', { viewport: { width: 390, height: 844 } }).layout).toEqual({ padding: 8 })
    expect(
      themed.resolve('p-2 dark:landscape:p-6', { colorScheme: 'dark', viewport: { width: 844, height: 390 } }).layout,
    ).toEqual({ padding: 24 })

    // Tier 1 (breakpoint) beats Tier 0 (orientation) regardless of order.
    expect(themed.resolve('md:p-6 landscape:p-2', { viewport: { width: 844, height: 390 } }).layout).toEqual({
      padding: 24,
    })
    expect(themed.resolve('landscape:p-2 md:p-6', { viewport: { width: 844, height: 390 } }).layout).toEqual({
      padding: 24,
    })

    // Tier 2 (theme-name) beats Tier 1 (breakpoint) and Tier 0 (orientation).
    expect(
      themed.resolve('premium:landscape:p-8 md:p-6 portrait:p-4', {
        theme: 'premium',
        viewport: { width: 844, height: 390 },
      }).layout,
    ).toEqual({ padding: 32 })
  })

  test('dependencies and signatures track orientation as one boolean', () => {
    expect(nw.dependencies('portrait:p-4')).toEqual({
      colorScheme: false,
      themes: [],
      reducedMotion: false,
      breakpoints: [],
      variables: [],
      orientation: true,
      viewport: false,
    })
    expect(nw.dependencies('landscape:p-8')).toEqual({
      colorScheme: false,
      themes: [],
      reducedMotion: false,
      breakpoints: [],
      variables: [],
      orientation: true,
      viewport: false,
    })

    const noViewport = nw.signature(cls, {})
    const portraitA = nw.signature(cls, { viewport: { width: 390, height: 844 } })
    const portraitB = nw.signature(cls, { viewport: { width: 500, height: 900 } })
    const square = nw.signature(cls, { viewport: { width: 400, height: 400 } })
    const landscapeA = nw.signature(cls, { viewport: { width: 844, height: 390 } })
    const landscapeB = nw.signature(cls, { viewport: { width: 1024, height: 768 } })

    expect(noViewport).not.toBe(portraitA)
    expect(noViewport).not.toBe(landscapeA)
    expect(portraitA).toBe(portraitB)
    expect(portraitA).toBe(square)
    expect(landscapeA).toBe(landscapeB)
    expect(portraitA).not.toBe(landscapeA)

    // Portrait and square share the exact same cached frozen object.
    const first = resolve(cls, { viewport: { width: 390, height: 844 } })
    expect(resolve(cls, { viewport: { width: 400, height: 400 } })).toBe(first)
    expect(Object.isFrozen(first)).toBe(true)
  })
})

describe('behavior', () => {
  test('later classes win', () => {
    expect(resolve('p-2 p-4').layout).toEqual({ padding: 16 })
    expect(resolve(cn('p-2 bg-white', false, null, ['p-4', undefined])).layout).toEqual({ padding: 16 })
  })

  test('results are cached by signature and frozen', () => {
    const first = resolve('p-4 bg-white', { colorScheme: 'light' })
    expect(resolve('p-4 bg-white', { colorScheme: 'dark' })).toBe(first)
    expect(Object.isFrozen(first.layout)).toBe(true)
    expect(resolve('')).toEqual({})

    const darkFirst = resolve('bg-white dark:bg-black', { colorScheme: 'dark' })
    expect(resolve('bg-white dark:bg-black', { colorScheme: 'dark' })).toBe(darkFirst)
    expect(Object.isFrozen(darkFirst)).toBe(true)
  })

  test('dependencies and signatures are returned as values', () => {
    const schemeClass = 'bg-white dark:bg-black'
    const motionClass = 'p-2 motion-reduce:p-4'
    const staticClass = 'p-4 ios:m-2'

    expect(nw.dependencies(schemeClass)).toEqual({
      colorScheme: true,
      themes: [],
      reducedMotion: false,
      breakpoints: [],
      variables: [],
      orientation: false,
      viewport: false,
    })
    expect(nw.dependencies(schemeClass)).toBe(nw.dependencies(schemeClass))
    expect(Object.isFrozen(nw.dependencies(schemeClass))).toBe(true)
    expect(nw.dependencies(motionClass)).toEqual({
      colorScheme: false,
      themes: [],
      reducedMotion: true,
      breakpoints: [],
      variables: [],
      orientation: false,
      viewport: false,
    })
    expect(nw.dependencies(staticClass)).toEqual({
      colorScheme: false,
      themes: [],
      reducedMotion: false,
      breakpoints: [],
      variables: [],
      orientation: false,
      viewport: false,
    })
    expect(nw.dependencies('')).toEqual({
      colorScheme: false,
      themes: [],
      reducedMotion: false,
      breakpoints: [],
      variables: [],
      orientation: false,
      viewport: false,
    })
    expect(nw.dependencies(undefined)).toEqual({
      colorScheme: false,
      themes: [],
      reducedMotion: false,
      breakpoints: [],
      variables: [],
      orientation: false,
      viewport: false,
    })

    expect(nw.signature(staticClass, { colorScheme: 'light' })).toBe(nw.signature(staticClass, { colorScheme: 'dark' }))
    expect(nw.signature(staticClass, { reducedMotion: false })).toBe(nw.signature(staticClass, { reducedMotion: true }))
    expect(nw.signature(schemeClass, { colorScheme: 'light' })).not.toBe(
      nw.signature(schemeClass, { colorScheme: 'dark' }),
    )
    expect(nw.signature(schemeClass, { colorScheme: 'light' })).toBe(nw.signature(schemeClass, {}))
    expect(nw.signature(motionClass, { reducedMotion: false })).not.toBe(
      nw.signature(motionClass, { reducedMotion: true }),
    )
    expect(nw.signature(motionClass, { reducedMotion: false })).toBe(nw.signature(motionClass, {}))
  })

  test('unknown classes warn once, throw, or are ignored', () => {
    expect(() => resolve('grid')).toThrow('Unsupported class: "grid"')
    expect(() => resolve('hover:bg-red-500')).toThrow('Unsupported variant "hover"')

    const warn = spyOn(console, 'warn').mockImplementation(() => {})
    const warning = createNitroWind({ unknownClasses: 'warn' })
    warning.resolve('p-2 grid')
    warning.resolve('p-3 grid')
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()

    expect(createNitroWind({ unknownClasses: 'ignore' }).resolve('grid p-1')).toEqual({ layout: { padding: 4 } })
  })
})

describe('tokens', () => {
  test('extend adds tokens, top-level groups replace them', () => {
    const custom = createNitroWind({
      unknownClasses: 'throw',
      tokens: {
        spacing: 5,
        radius: { card: 20 },
        extend: {
          colors: { brand: { DEFAULT: '#ff6600', light: 'oklch(0.9 0.05 50)' }, ink: 0x111111ff },
          fontSize: { hero: { fontSize: 40, lineHeight: 44 }, tiny: 9 },
        },
      },
    })
    expect(custom.resolve('p-2 bg-brand text-ink text-hero rounded-card')).toEqual({
      layout: { padding: 10 },
      style: { background: 0xff6600ff, cornerRadius: 20 },
      text: { color: 0x111111ff, fontSize: 40, lineHeight: 44 },
    })
    expect(custom.resolve('bg-red-500').style).toEqual({ background: 0xfb2c36ff })
    expect(() => custom.resolve('rounded-lg')).toThrow()
    expect(custom.resolve('text-tiny').text).toEqual({ fontSize: 9 })
  })

  test('invalid token colors fail early', () => {
    expect(() => createNitroWind({ tokens: { extend: { colors: { bad: 'nope' } } } })).toThrow('Invalid color "nope"')
  })

  test('breakpoints accept rem, px, pt, points, and initial removes them', () => {
    const extended = createNitroWind({
      tokens: {
        extend: {
          breakpoints: {
            xs: '30rem',
            tablet: '700px',
            wide: '1100pt',
            ultra: 1800,
            '2xl': 'initial',
          },
        },
      },
    })
    expect(extended.tokens.breakpoints).toEqual({
      sm: 640,
      md: 768,
      lg: 1024,
      xl: 1280,
      xs: 480,
      tablet: 700,
      wide: 1100,
      ultra: 1800,
    })

    const replaced = createNitroWind({
      tokens: {
        breakpoints: {
          phone: '20rem',
          tablet: 720,
          removed: 'initial',
        },
      },
    })
    expect(replaced.tokens.breakpoints).toEqual({
      phone: 320,
      tablet: 720,
    })

    expect(() => createNitroWind({ tokens: { extend: { breakpoints: { bad: '100%' } } } })).toThrow(
      'Invalid breakpoint "100%"',
    )
    expect(() => createNitroWind({ tokens: { extend: { breakpoints: { neg: -10 } } } })).toThrow(
      'Invalid breakpoint "-10"',
    )
  })
})

describe('named themes', () => {
  test('registers built-in light/dark plus custom themes and rejects clashing names', () => {
    const themed = createNitroWind({
      unknownClasses: 'throw',
      themes: {
        premium: { colorScheme: 'dark' },
        ocean: { colorScheme: 'light' },
      },
    })
    expect(Object.keys(themed.themes)).toEqual(['light', 'dark', 'premium', 'ocean'])
    expect(themed.themes.light).toEqual({ colorScheme: 'light' })
    expect(themed.themes.dark).toEqual({ colorScheme: 'dark' })
    expect(themed.themes.premium).toEqual({ colorScheme: 'dark' })
    expect(themed.themes.ocean).toEqual({ colorScheme: 'light' })

    for (const reserved of [
      'system',
      'ios',
      'android',
      'sm',
      'md',
      'lg',
      'xl',
      '2xl',
      'max-md',
      'min-sm',
      'portrait',
      'landscape',
      'motion-reduce',
      'motion-safe',
      '',
    ]) {
      expect(() => createNitroWind({ themes: { [reserved]: { colorScheme: 'dark' } } })).toThrow()
    }

    expect(() => createNitroWind({ themes: { light: { colorScheme: 'dark' } } })).toThrow()
    expect(() => createNitroWind({ themes: { dark: { colorScheme: 'light' } } })).toThrow()
    expect(() => createNitroWind({ initialTheme: 'nonexistent' as never })).toThrow()
  })

  test('dark: and light: match a named theme by its declared color scheme', () => {
    const themed = createNitroWind({
      unknownClasses: 'throw',
      themes: {
        premium: { colorScheme: 'dark' },
        ocean: { colorScheme: 'light' },
      },
    })
    const cls = 'bg-white dark:bg-zinc-900 light:text-zinc-900 dark:text-white'
    expect(themed.resolve(cls, { theme: 'premium' })).toEqual({
      style: { background: 0x18181bff },
      text: { color: 0xffffffff },
    })
    expect(themed.resolve(cls, { theme: 'ocean' })).toEqual({
      style: { background: 0xffffffff },
      text: { color: 0x18181bff },
    })
  })

  test('<name>: matches only that theme and beats scheme/unconditional variants regardless of order', () => {
    const themed = createNitroWind({
      unknownClasses: 'throw',
      themes: {
        premium: { colorScheme: 'dark' },
        ocean: { colorScheme: 'light' },
      },
    })
    // Theme-name variant placed BEFORE dark: and unconditional classes still wins.
    const cls = 'premium:bg-amber-500 ocean:bg-teal-500 bg-white dark:bg-zinc-900 light:bg-zinc-100'
    expect(themed.resolve(cls, { theme: 'premium' }).style).toEqual({ background: 0xfe9a00ff })
    expect(themed.resolve(cls, { theme: 'ocean' }).style).toEqual({ background: 0x00bba7ff })
    expect(themed.resolve(cls, { theme: 'dark' }).style).toEqual({ background: 0x18181bff })
    expect(themed.resolve(cls, { theme: 'light' }).style).toEqual({ background: 0xf4f4f5ff })

    // Stacked with platform variant still has tier-2 precedence.
    expect(themed.resolve('ios:premium:p-4 dark:p-2', { theme: 'premium', platform: 'ios' }).layout).toEqual({
      padding: 16,
    })
    expect(themed.resolve('ios:premium:p-4 dark:p-2', { theme: 'premium', platform: 'android' }).layout).toEqual({
      padding: 8,
    })
  })

  test('last class wins among equal precedence tiers', () => {
    const themed = createNitroWind({
      unknownClasses: 'throw',
      themes: {
        premium: { colorScheme: 'dark' },
      },
    })
    expect(themed.resolve('premium:p-2 premium:p-6', { theme: 'premium' }).layout).toEqual({ padding: 24 })
    expect(themed.resolve('dark:p-2 dark:p-6', { theme: 'premium' }).layout).toEqual({ padding: 24 })
    expect(themed.resolve('premium:p-2 dark:p-6 premium:p-4', { theme: 'premium' }).layout).toEqual({ padding: 16 })
  })

  test('theme-name (tier 2) beats breakpoint (tier 1) regardless of order, and preserves breakpoint ranking inside tier 2', () => {
    const themed = createNitroWind({
      unknownClasses: 'throw',
      themes: {
        premium: { colorScheme: 'dark' },
      },
    })
    const wide = { theme: 'premium', viewport: { width: 800, height: 800 } }
    // Tier 2 (premium:p-2) beats Tier 1 (md:p-4) even when written first.
    expect(themed.resolve('premium:p-2 md:p-4', wide).layout).toEqual({ padding: 8 })
    expect(themed.resolve('md:p-4 premium:p-2', wide).layout).toEqual({ padding: 8 })
    // When theme is not premium, md:p-4 wins as normal.
    expect(
      themed.resolve('premium:p-2 md:p-4', { theme: 'dark', viewport: { width: 800, height: 800 } }).layout,
    ).toEqual({
      padding: 16,
    })
    // Inside Tier 2, breakpoint ranking still applies regardless of order.
    expect(themed.resolve('premium:md:p-4 premium:p-2', wide).layout).toEqual({ padding: 16 })
    expect(themed.resolve('premium:p-2 premium:md:p-4', wide).layout).toEqual({ padding: 16 })
    expect(
      themed.resolve('premium:md:p-4 premium:p-2', { theme: 'premium', viewport: { width: 500, height: 800 } }).layout,
    ).toEqual({
      padding: 8,
    })
  })

  test('dependencies and signatures track theme names alongside color scheme', () => {
    const themed = createNitroWind({
      unknownClasses: 'throw',
      themes: {
        premium: { colorScheme: 'dark' },
        ocean: { colorScheme: 'light' },
      },
    })
    const themeOnly = 'bg-white premium:bg-amber-500'
    const both = 'bg-white dark:bg-zinc-900 premium:bg-amber-500 ocean:bg-teal-500'

    expect(themed.dependencies(themeOnly)).toEqual({
      colorScheme: false,
      themes: ['premium'],
      reducedMotion: false,
      breakpoints: [],
      variables: [],
      orientation: false,
      viewport: false,
    })
    expect(themed.dependencies(both)).toEqual({
      colorScheme: true,
      themes: ['ocean', 'premium'],
      reducedMotion: false,
      breakpoints: [],
      variables: [],
      orientation: false,
      viewport: false,
    })
    expect(Object.isFrozen(themed.dependencies(both).themes)).toBe(true)

    // For a premium-only class, light/dark/ocean share the same signature while premium differs.
    expect(themed.signature(themeOnly, { theme: 'light' })).toBe(themed.signature(themeOnly, { theme: 'ocean' }))
    expect(themed.signature(themeOnly, { theme: 'light' })).not.toBe(themed.signature(themeOnly, { theme: 'premium' }))

    // For a combined class, dark and premium differ even though both have dark colorScheme.
    expect(themed.signature(both, { theme: 'dark' })).not.toBe(themed.signature(both, { theme: 'premium' }))
  })
})

describe('color parsing', () => {
  test('formats NitroUI accepts', () => {
    expect(parseColor('#abc')).toBe(0xaabbccff)
    expect(parseColor('#abcd')).toBe(0xaabbccdd)
    expect(parseColor('rgba(255, 0, 0, 0.5)')).toBe(0xff000080)
    expect(parseColor('hsl(120 100% 50%)')).toBe(0x00ff00ff)
    expect(parseColor('oklch(62.8% 0.2577 29.23)')).toBe(0xff0000ff)
    expect(parseColor('nope')).toBeNull()
  })
})

describe('CSS variables', () => {
  const varsInstance = createNitroWind({
    unknownClasses: 'throw',
    variables: {
      '--brand': '#4f46e5',
      '--brand-translucent': 'rgba(255, 0, 0, 0.5)',
      '--ink': '#18181b',
      '--border': '#d4d4d8',
      '--space': 16,
      '--space-rem': '1.5rem',
      '--radius-card': '12px',
      '--text-title': '22px',
      '--border-w': '3px',
      '--alpha': 0.3,
      '--alpha-pct': '40%',
      '--r': 255,
      '--g': 128,
      '--b': 0,
      '--rgb-chain': 'rgb(var(--r) var(--g) var(--b))',
      '--alias-1': 'var(--alias-2)',
      '--alias-2': 'var(--brand)',
      '--fallback-chain': 'var(--does-not-exist, #00aa88)',
      '--diamond': 'rgb(var(--r) var(--r) var(--r))',
      '--lh': 1.5,
      '--weight': 'bold',
    },
    themes: {
      dark: {
        colorScheme: 'dark',
        variables: {
          '--brand': '#818cf8',
          '--ink': '#fafafa',
        },
      },
      premium: {
        colorScheme: 'dark',
        variables: {
          '--brand': '#f59e0b',
        },
      },
      ocean: {
        colorScheme: 'light',
        variables: {
          '--brand': '#0d9488',
        },
      },
    },
  })

  test.each([
    {
      name: 'bg-(--x) shorthand reads shared variable in light theme',
      className: 'bg-(--brand)',
      context: { theme: 'light' },
      expected: { style: { background: 0x4f46e5ff } },
    },
    {
      name: 'bg-[var(--x)] arbitrary form matches shorthand',
      className: 'bg-[var(--brand)]',
      context: { theme: 'light' },
      expected: { style: { background: 0x4f46e5ff } },
    },
    {
      name: 'theme variables override shared layer (dark)',
      className: 'bg-(--brand) text-(--ink)',
      context: { theme: 'dark' },
      expected: { style: { background: 0x818cf8ff }, text: { color: 0xfafafaff } },
    },
    {
      name: 'theme variables override shared layer without inheriting from another dark theme',
      className: 'bg-(--brand) text-(--ink)',
      context: { theme: 'premium' },
      expected: { style: { background: 0xf59e0bff }, text: { color: 0x18181bff } },
    },
    {
      name: 'fallback in bg-[var(--missing, #fff)]',
      className: 'bg-[var(--missing,_#fff)]',
      context: { theme: 'light' },
      expected: { style: { background: 0xffffffff } },
    },
    {
      name: 'fallback in bg-(--missing,#0af) shorthand',
      className: 'bg-(--missing,#0af)',
      context: { theme: 'light' },
      expected: { style: { background: 0x00aaffff } },
    },
    {
      name: 'nested var() fallback chain',
      className: 'bg-[var(--missing-a,var(--missing-b,var(--brand)))]',
      context: { theme: 'ocean' },
      expected: { style: { background: 0x0d9488ff } },
    },
    {
      name: 'text-(--x) defaults to color without type hint',
      className: 'text-(--ink)',
      context: { theme: 'light' },
      expected: { text: { color: 0x18181bff } },
    },
    {
      name: 'text-[var(--x)] defaults to color without type hint',
      className: 'text-[var(--ink)]',
      context: { theme: 'light' },
      expected: { text: { color: 0x18181bff } },
    },
    {
      name: 'text-(color:--x) sets text color',
      className: 'text-(color:--brand)',
      context: { theme: 'light' },
      expected: { text: { color: 0x4f46e5ff } },
    },
    {
      name: 'text-(length:--x) sets fontSize',
      className: 'text-(length:--text-title)',
      context: { theme: 'light' },
      expected: { text: { fontSize: 22 } },
    },
    {
      name: 'text-[length:var(--x)] sets fontSize',
      className: 'text-[length:var(--text-title)]',
      context: { theme: 'light' },
      expected: { text: { fontSize: 22 } },
    },
    {
      name: 'border-(--x) defaults to color without type hint',
      className: 'border-(--border)',
      context: { theme: 'light' },
      expected: { style: { borderColor: 0xd4d4d8ff } },
    },
    {
      name: 'border-(color:--x) sets borderColor',
      className: 'border-(color:--brand)',
      context: { theme: 'light' },
      expected: { style: { borderColor: 0x4f46e5ff } },
    },
    {
      name: 'border-(length:--x) sets borderWidth',
      className: 'border-(length:--border-w)',
      context: { theme: 'light' },
      expected: { layout: { borderWidth: 3 } },
    },
    {
      name: 'border-[length:var(--x)] sets borderWidth',
      className: 'border-[length:var(--border-w)]',
      context: { theme: 'light' },
      expected: { layout: { borderWidth: 3 } },
    },
    {
      name: 'opacity modifier /50 on bg-(--x)',
      className: 'bg-(--brand)/50',
      context: { theme: 'light' },
      expected: { style: { background: 0x4f46e580 } },
    },
    {
      name: 'opacity modifier /[0.3] on bg-(--x)',
      className: 'bg-(--brand)/[0.3]',
      context: { theme: 'light' },
      expected: { style: { background: 0x4f46e54d } },
    },
    {
      name: 'opacity modifier /(--o) numeric on bg-(--x)',
      className: 'bg-(--brand)/(--alpha)',
      context: { theme: 'light' },
      expected: { style: { background: 0x4f46e54d } },
    },
    {
      name: 'opacity modifier /(--o) percentage on bg-(--x)',
      className: 'bg-(--brand)/(--alpha-pct)',
      context: { theme: 'light' },
      expected: { style: { background: 0x4f46e566 } },
    },
    {
      name: 'opacity modifier mixes alpha with translucent color',
      className: 'bg-(--brand-translucent)/50',
      context: { theme: 'light' },
      expected: { style: { background: 0xff000040 } },
    },
    {
      name: 'opacity modifier /(--o) on regular token color',
      className: 'bg-red-500/(--alpha)',
      context: { theme: 'light' },
      expected: { style: { background: 0xfb2c364d } },
    },
    {
      name: 'spacing, radius, negative spacing, leading, fontWeight, opacity from variables',
      className:
        'p-(--space) -mt-(--space-rem) rounded-(--radius-card) leading-(--lh) font-(--weight) opacity-(--alpha)',
      context: { theme: 'light' },
      expected: {
        layout: { padding: 16, marginTop: -24 },
        style: { cornerRadius: 12, opacity: 0.3 },
        text: { fontWeight: 'bold', lineHeight: 25.5 },
      },
    },
    {
      name: 'multi-step var() alias chain follows active theme',
      className: 'bg-(--alias-1)',
      context: { theme: 'premium' },
      expected: { style: { background: 0xf59e0bff } },
    },
    {
      name: 'var() embedded inside rgb() and diamond reuse',
      className: 'bg-(--rgb-chain) text-(--diamond)',
      context: { theme: 'light' },
      expected: { style: { background: 0xff8000ff }, text: { color: 0xffffffff } },
    },
    {
      name: 'var() fallback inside a variable value',
      className: 'bg-(--fallback-chain)',
      context: { theme: 'light' },
      expected: { style: { background: 0x00aa88ff } },
    },
    {
      name: 'dark: variant combined with type hint (color:--x) and (length:--x)',
      className: 'dark:text-(color:--brand) dark:text-(length:--text-title)',
      context: { theme: 'dark' },
      expected: { text: { color: 0x818cf8ff, fontSize: 22 } },
    },
    {
      name: 'context.variables override wins over configured variables',
      className: 'bg-(--brand) p-(--space)',
      context: {
        theme: 'light',
        variables: { '--brand': '#10b981' },
      },
      expected: { layout: { padding: 16 }, style: { background: 0x10b981ff } },
    },
  ])('$name', ({ className, context, expected }) => {
    expect(varsInstance.resolve(className, context)).toEqual(expected)
  })

  test('validation: variable names without -- throw in configure', () => {
    expect(() =>
      createNitroWind({
        variables: { brand: '#fff' } as unknown as Record<`--${string}`, string>,
      }),
    ).toThrow(/must start with "--"/)

    expect(() =>
      createNitroWind({
        themes: {
          premium: {
            colorScheme: 'dark',
            variables: { accent: '#f59e0b' } as unknown as Record<`--${string}`, string>,
          },
        },
      }),
    ).toThrow(/must start with "--"/)
  })

  test('in development, configure warns about variables declared in some themes but missing in others', () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => {})
    createNitroWind({
      variables: {
        '--shared': '#111',
      },
      themes: {
        dark: {
          colorScheme: 'dark',
          variables: {
            '--shared': '#eee',
            '--theme-only': '#222',
          },
        },
        premium: {
          colorScheme: 'dark',
          variables: {
            '--theme-only': '#f59e0b',
          },
        },
      },
    })
    // --shared is in shared layer (no warning). --theme-only is missing in light (1 warning).
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0]?.[0])).toContain('--theme-only')
    expect(String(warn.mock.calls[0]?.[0])).toContain('light')
    warn.mockRestore()
  })

  test('no fallback from one theme to another', () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => {})
    const isolated = createNitroWind({
      unknownClasses: 'warn',
      themes: {
        dark: { colorScheme: 'dark', variables: { '--dark-only': '#222222' } },
        premium: { colorScheme: 'dark' },
      },
    })
    warn.mockClear()

    expect(isolated.resolve('bg-(--dark-only)', { theme: 'dark' })).toEqual({ style: { background: 0x222222ff } })
    expect(isolated.resolve('bg-(--dark-only)', { theme: 'premium' })).toEqual({})
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0]?.[0])).toContain('--dark-only')
    warn.mockRestore()
  })

  test('missing variable, invalid value, cycle, and mixed-unit calc() leave class without effect and warn once per variable and theme', () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => {})
    const instance = createNitroWind({
      unknownClasses: 'warn',
      variables: {
        '--not-a-color': '16px',
        '--cycle-a': 'var(--cycle-b)',
        '--cycle-b': 'var(--cycle-a)',
        '--bad-calc': 'calc(100% - 32px)',
      },
    })

    // Missing variable: no effect, warns once per (variable, theme).
    expect(instance.resolve('p-4 bg-(--missing)', { theme: 'light' })).toEqual({ layout: { padding: 16 } })
    expect(instance.resolve('text-(--missing)', { theme: 'light' })).toEqual({})
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0]?.[0])).toContain('--missing')

    // Different theme warns once for that theme too.
    expect(instance.resolve('bg-(--missing)', { theme: 'dark' })).toEqual({})
    expect(warn).toHaveBeenCalledTimes(2)

    // Invalid value for property type (text-(--not-a-color) defaults to color, so '16px' is invalid).
    warn.mockClear()
    expect(instance.resolve('text-(--not-a-color)', { theme: 'light' })).toEqual({})
    expect(instance.resolve('bg-(--not-a-color)', { theme: 'light' })).toEqual({})
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0]?.[0])).toContain('--not-a-color')

    // Cycle detection: no effect, warns once.
    warn.mockClear()
    expect(instance.resolve('bg-(--cycle-a)', { theme: 'light' })).toEqual({})
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0]?.[0])).toContain('Cyclic')

    // Unrepresentable mixed-unit calc() in variable value and directly in class: no effect, warns.
    warn.mockClear()
    expect(instance.resolve('w-(--bad-calc)', { theme: 'light' })).toEqual({})
    expect(instance.resolve('w-[calc(100%_-_32px)]', { theme: 'light' })).toEqual({})
    expect(warn).toHaveBeenCalledTimes(2)
    expect(String(warn.mock.calls[0]?.[0])).toContain('CSS math')
    expect(String(warn.mock.calls[1]?.[0])).toContain('CSS math')

    warn.mockRestore()
  })

  test('unknownClasses: "throw" turns missing, invalid, cyclic, and mixed-unit calc() variables into errors', () => {
    const strict = createNitroWind({
      unknownClasses: 'throw',
      variables: {
        '--not-a-color': '16px',
        '--cycle-a': 'var(--cycle-b)',
        '--cycle-b': 'var(--cycle-a)',
        '--bad-calc': 'calc(100% - 32px)',
      },
    })
    expect(() => strict.resolve('bg-(--missing)')).toThrow(/Missing CSS variable "--missing"/)
    expect(() => strict.resolve('text-(--not-a-color)')).toThrow(/Invalid color/)
    expect(() => strict.resolve('bg-(--cycle-a)')).toThrow(/Cyclic CSS variable/)
    expect(() => strict.resolve('w-(--bad-calc)')).toThrow(/Cannot evaluate CSS math/)
    expect(() => strict.resolve('w-[calc(100%_-_32px)]')).toThrow(/Cannot evaluate CSS math/)
  })

  test('getCSSVariable returns active theme expanded value and undefined for missing or cyclic variables', async () => {
    const instance = createNitroWind({
      variables: {
        '--brand': '#4f46e5',
        '--alias': 'var(--brand)',
        '--space': 16,
        '--cycle': 'var(--cycle)',
      },
      themes: {
        dark: { colorScheme: 'dark', variables: { '--brand': '#818cf8' } },
        premium: { colorScheme: 'dark', variables: { '--brand': '#f59e0b' } },
      },
    })

    expect(instance.getCSSVariable('--brand')).toBe('#4f46e5')
    expect(instance.getCSSVariable('--alias')).toBe('#4f46e5')
    expect(instance.getCSSVariable('--space')).toBe('16')
    expect(instance.getCSSVariable('--missing')).toBeUndefined()
    expect(instance.getCSSVariable('--cycle')).toBeUndefined()

    await instance.setTheme('premium')
    expect(instance.getCSSVariable('--brand')).toBe('#f59e0b')
    expect(instance.getCSSVariable('--alias')).toBe('#f59e0b')
  })

  test('dependencies and signature track variables and their expanded values', () => {
    const className = 'bg-(--brand)/(--alpha) dark:text-(length:--text-title) rounded-(--radius-card)'
    expect(varsInstance.dependencies(className)).toEqual({
      colorScheme: true,
      themes: [],
      reducedMotion: false,
      breakpoints: [],
      variables: ['--alpha', '--brand', '--radius-card', '--text-title'],
      orientation: false,
      viewport: false,
    })

    const varOnly = 'bg-(--brand)'
    expect(varsInstance.dependencies(varOnly)).toEqual({
      colorScheme: false,
      themes: [],
      reducedMotion: false,
      breakpoints: [],
      variables: ['--brand'],
      orientation: false,
      viewport: false,
    })
    expect(varsInstance.signature(varOnly, { theme: 'light' })).not.toBe(
      varsInstance.signature(varOnly, { theme: 'dark' }),
    )
    expect(varsInstance.signature(varOnly, { theme: 'dark' })).not.toBe(
      varsInstance.signature(varOnly, { theme: 'premium' }),
    )

    // Variable with same value across two themes produces the same signature.
    const sharedOnly = 'rounded-(--radius-card)'
    expect(varsInstance.signature(sharedOnly, { theme: 'light' })).toBe(
      varsInstance.signature(sharedOnly, { theme: 'premium' }),
    )
  })
})

describe('variable scopes', () => {
  const scoped = createNitroWind({
    unknownClasses: 'throw',
    variables: {
      '--brand': '#4f46e5',
      '--surface': '#ffffff',
      '--accent': 'var(--brand)',
      '--color-primary': '#4f46e5',
      '--radius-card': '12px',
    },
    themes: {
      premium: { colorScheme: 'dark', variables: { '--brand': '#f59e0b', '--surface': '#1c1917' } },
    },
  })

  test.each([
    {
      name: 'a scope is plain data on the context and beats the shared layer',
      className: 'bg-(--brand) rounded-(--radius-card)',
      context: { theme: 'light', variables: { '--brand': '#e11d48' } },
      expected: { style: { background: 0xe11d48ff, cornerRadius: 12 } },
    },
    {
      name: 'scoped values reach classes through var() aliases',
      className: 'bg-(--accent)',
      context: { theme: 'light', variables: { '--brand': '#e11d48' } },
      expected: { style: { background: 0xe11d48ff } },
    },
    {
      name: 'scoped values feed tokens created from variables',
      className: 'bg-primary rounded-card',
      context: { theme: 'light', variables: { '--color-primary': '#10b981', '--radius-card': '24px' } },
      expected: { style: { background: 0x10b981ff, cornerRadius: 24 } },
    },
    {
      name: "scoped variables win over a scoped theme's own values",
      className: 'bg-(--brand) border-(--surface)',
      context: { theme: 'premium', colorScheme: 'dark' as const, variables: { '--brand': '#10b981' } },
      expected: { style: { background: 0x10b981ff, borderColor: 0x1c1917ff } },
    },
    {
      name: 'nested scopes merge and the innermost wins',
      className: 'bg-(--brand) border-(--surface)',
      context: {
        theme: 'light',
        variables: mergeScopedVariables(
          mergeScopedVariables(undefined, { '--brand': '#e11d48', '--surface': '#fff1f2' }),
          { '--brand': '#10b981' },
        ),
      },
      expected: { style: { background: 0x10b981ff, borderColor: 0xfff1f2ff } },
    },
    {
      name: 'outerVariables lose to theme declarations, inherit when theme omits a key, and lose to inner variables',
      className: 'bg-(--brand) border-(--surface) rounded-card',
      context: {
        theme: 'premium',
        colorScheme: 'dark' as const,
        outerVariables: { '--brand': '#e11d48', '--surface': '#fff1f2', '--radius-card': '24px' },
        variables: { '--surface': '#10b981' },
      },
      // premium declares --brand (#f59e0b) and --surface (#1c1917), not --radius-card:
      // --brand -> premium beats outerVariables; --surface -> inner variables beats premium;
      // --radius-card -> outerVariables inherits through over shared (12px).
      expected: { style: { background: 0xf59e0bff, borderColor: 0x10b981ff, cornerRadius: 24 } },
    },
  ])('$name', ({ className, context, expected }) => {
    expect(scoped.resolve(className, context)).toEqual(expected)
  })

  test('merging nested scopes keeps outer values the inner scope does not set', () => {
    const outer = mergeScopedVariables(undefined, { '--brand': '#e11d48', '--surface': '#fff1f2' })
    const inner = mergeScopedVariables(outer, { '--brand': '#10b981', '--radius-card': 20 })
    expect(inner).toEqual({ '--brand': '#10b981', '--surface': '#fff1f2', '--radius-card': 20 })
    expect(outer).toEqual({ '--brand': '#e11d48', '--surface': '#fff1f2' })
  })

  test('a scope name without "--" warns and is skipped', () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const merged = mergeScopedVariables(undefined, {
        '--brand': '#e11d48',
        ['brand' as `--${string}`]: '#000000',
      })
      expect(merged).toEqual({ '--brand': '#e11d48' })
      expect(warn).toHaveBeenCalledWith('[nitrowind] CSS variable name must start with "--": "brand"')
    } finally {
      warn.mockRestore()
    }
  })

  test('scoped values are part of the signature only for classes that read them', () => {
    const reader = 'bg-(--brand)'
    const other = 'bg-(--surface)'
    const unscoped = scoped.signature(reader, { theme: 'light' })
    const inScope = scoped.signature(reader, { theme: 'light', variables: { '--brand': '#e11d48' } })
    expect(inScope).not.toBe(unscoped)
    expect(scoped.signature(reader, { theme: 'light', variables: { '--brand': '#4f46e5' } })).toBe(unscoped)
    expect(scoped.signature(other, { theme: 'light', variables: { '--brand': '#e11d48' } })).toBe(
      scoped.signature(other, { theme: 'light' }),
    )
    expect(scoped.signature('bg-white p-4', { theme: 'light', variables: { '--brand': '#e11d48' } })).toBe('')
    // A scoped value reached through an alias changes the alias reader's signature too.
    expect(scoped.signature('bg-(--accent)', { theme: 'light', variables: { '--brand': '#e11d48' } })).not.toBe(
      scoped.signature('bg-(--accent)', { theme: 'light' }),
    )
  })

  test('the same scope data returns the same frozen result', () => {
    const first = scoped.resolve('bg-(--brand)', { theme: 'light', variables: { '--brand': '#e11d48' } })
    const second = scoped.resolve('bg-(--brand)', { theme: 'light', variables: { '--brand': '#e11d48' } })
    expect(second).toBe(first)
  })
})

describe('tokens from CSS variables', () => {
  test('variables in token namespaces create design tokens across all six namespaces', () => {
    const instance = createNitroWind({
      unknownClasses: 'throw',
      variables: {
        '--color-primary': '#4f46e5',
        '--color-surface': '#ffffff',
        '--radius-card': '18px',
        '--text-hero': '28px',
        '--font-weight-display': 'bold',
        '--leading-copy': 1.5,
        '--leading-fixed': '26px',
        '--shadow-card': '0 4px 12px rgb(0 0 0 / 0.25)',
      },
      themes: {
        dark: {
          colorScheme: 'dark',
          variables: {
            '--color-primary': '#818cf8',
            '--color-surface': '#18181b',
          },
        },
      },
    })

    // --color-* works across bg, text, border, tint, gradient stops, and opacity modifiers
    expect(instance.resolve('bg-primary text-surface border-primary tint-primary').style).toEqual({
      background: 0x4f46e5ff,
      borderColor: 0x4f46e5ff,
      tintColor: 0x4f46e5ff,
    })
    expect(instance.resolve('text-primary/50').text).toEqual({ color: 0x4f46e580 })
    expect(instance.resolve('bg-primary', { theme: 'dark' }).style).toEqual({ background: 0x818cf8ff })

    // --radius-* works on rounded-* and side-specific rounded-{side}-*
    expect(instance.resolve('rounded-card').style).toEqual({ cornerRadius: 18 })
    expect(instance.resolve('rounded-t-card').style).toEqual({
      cornerRadius: 18,
      maskedCorners: ['topLeft', 'topRight'],
    })

    // --text-* creates fontSize tokens and combines with /leading modifiers
    expect(instance.resolve('text-hero').text).toEqual({ fontSize: 28 })
    expect(instance.resolve('text-hero/copy').text).toEqual({ fontSize: 28, lineHeight: 42 })
    expect(instance.resolve('text-hero/fixed').text).toEqual({ fontSize: 28, lineHeight: 26 })

    // --font-weight-* creates font-* tokens
    expect(instance.resolve('font-display').text).toEqual({ fontWeight: 'bold' })

    // --leading-* creates leading-* tokens (multiplier or points)
    expect(instance.resolve('text-base leading-copy').text).toEqual({ fontSize: 16, lineHeight: 24 })
    expect(instance.resolve('leading-fixed').text).toEqual({ lineHeight: 26 })

    // --shadow-* creates shadow-* tokens
    expect(instance.resolve('shadow-card').style).toEqual({
      boxShadow: [{ offsetX: 0, offsetY: 4, blurRadius: 12, spreadDistance: 0, inset: false, color: 0x00000040 }],
    })
  })

  test('config tokens can point at CSS variables via var()', () => {
    const instance = createNitroWind({
      unknownClasses: 'throw',
      variables: {
        '--x': '#10b981',
        '--r': '20px',
        '--sz': '22px',
        '--fw': 'semibold',
        '--lh': 1.25,
        '--sh': '0 2px 8px rgb(0 0 0 / 0.5)',
      },
      themes: {
        dark: {
          colorScheme: 'dark',
          variables: {
            '--x': '#34d399',
          },
        },
      },
      tokens: {
        extend: {
          colors: { primary: 'var(--x)' },
          radius: { panel: 'var(--r)' },
          fontSize: { heading: 'var(--sz)' },
          fontWeight: { heading: 'var(--fw)' },
          leading: { heading: 'var(--lh)' },
          shadow: { panel: 'var(--sh)' },
        },
      },
    })

    expect(instance.resolve('bg-primary rounded-panel shadow-panel').style).toEqual({
      background: 0x10b981ff,
      cornerRadius: 20,
      boxShadow: [{ offsetX: 0, offsetY: 2, blurRadius: 8, spreadDistance: 0, inset: false, color: 0x00000080 }],
    })
    expect(instance.resolve('bg-primary', { theme: 'dark' }).style).toEqual({ background: 0x34d399ff })
    expect(instance.resolve('text-heading font-heading leading-heading').text).toEqual({
      fontSize: 22,
      fontWeight: 'semibold',
      lineHeight: 27.5,
    })

    // Dependencies track the referenced variable(s) from the config token
    expect(instance.dependencies('bg-primary').variables).toEqual(['--x'])
    expect(instance.dependencies('rounded-panel').variables).toEqual(['--r'])
    expect(instance.dependencies('text-heading font-heading leading-heading').variables).toEqual([
      '--fw',
      '--lh',
      '--sz',
    ])
    expect(instance.dependencies('shadow-panel').variables).toEqual(['--sh'])
  })

  test('config token wins over a CSS variable of the same name', () => {
    const instance = createNitroWind({
      unknownClasses: 'throw',
      variables: {
        '--color-primary': '#00ff00',
        '--radius-card': '40px',
        '--text-hero': '40px',
        '--font-weight-display': 'regular',
        '--leading-copy': 2.0,
        '--x': '#0000ff',
      },
      tokens: {
        extend: {
          colors: {
            primary: '#ff0000',
            aliased: 'var(--x)',
          },
          radius: { card: 12 },
          fontSize: { hero: 24 },
          fontWeight: { display: 'bold' },
          leading: { copy: 1.5 },
        },
      },
    })

    expect(instance.resolve('bg-primary rounded-card').style).toEqual({
      background: 0xff0000ff,
      cornerRadius: 12,
    })
    expect(instance.resolve('text-hero font-display leading-copy').text).toEqual({
      fontSize: 24,
      fontWeight: 'bold',
      lineHeight: 36,
    })
    // Static config tokens do not subscribe to the shadowed variable
    expect(instance.dependencies('bg-primary rounded-card text-hero font-display leading-copy').variables).toEqual([])
    // Config token pointing at var(--x) wins over --color-aliased and tracks --x
    expect(instance.resolve('bg-aliased').style).toEqual({ background: 0x0000ffff })
    expect(instance.dependencies('bg-aliased').variables).toEqual(['--x'])
  })

  test('a missing token lookup counts as reading its namespace variable and resolves once the variable exists', () => {
    const instance = createNitroWind({ unknownClasses: 'ignore' })

    expect(instance.dependencies('bg-accent').variables).toEqual(['--color-accent'])
    expect(instance.dependencies('rounded-sheet').variables).toEqual(['--radius-sheet'])
    expect(instance.dependencies('text-display').variables).toEqual(['--color-display', '--text-display'])
    expect(instance.dependencies('font-heavy').variables).toEqual(['--font-weight-heavy'])
    expect(instance.dependencies('leading-snugger').variables).toEqual(['--leading-snugger'])
    expect(instance.dependencies('shadow-floating').variables).toEqual(['--color-floating', '--shadow-floating'])

    // Before variables exist: classes match nothing
    expect(instance.resolve('bg-accent rounded-sheet')).toEqual({})
    expect(instance.resolve('text-display')).toEqual({})

    // Once variables exist (via context.variables override or runtime update), they resolve
    const withVars = {
      '--color-accent': '#ec4899',
      '--radius-sheet': '24px',
      '--text-display': '32px',
    } as const
    expect(instance.resolve('bg-accent rounded-sheet', { variables: withVars }).style).toEqual({
      background: 0xec4899ff,
      cornerRadius: 24,
    })
    expect(instance.resolve('text-display', { variables: withVars }).text).toEqual({ fontSize: 32 })
  })
})

describe('shorthand-after-longhand conflicts', () => {
  test('padding and margin shorthands clear earlier longhands', () => {
    expect(resolve('px-4 p-2').layout).toEqual({ padding: 8 })
    expect(resolve('pt-4 p-2').layout).toEqual({ padding: 8 })
    expect(resolve('pt-4 py-2').layout).toEqual({ paddingVertical: 8 })
    expect(resolve('pr-4 px-2').layout).toEqual({ paddingHorizontal: 8 })
    expect(resolve('pl-4 pr-6 pt-2 pb-3 px-1 py-5 p-2').layout).toEqual({ padding: 8 })
    expect(resolve('mx-4 m-2').layout).toEqual({ margin: 8 })
    expect(resolve('mt-4 my-2').layout).toEqual({ marginVertical: 8 })
    expect(resolve('mb-4 m-2').layout).toEqual({ margin: 8 })
    expect(resolve('ml-4 mr-6 mx-2').layout).toEqual({ marginHorizontal: 8 })
    // Unrelated axes stay intact when an axis shorthand clears only its own sides.
    expect(resolve('pt-4 pl-6 py-2').layout).toEqual({ paddingLeft: 24, paddingVertical: 8 })
    expect(resolve('mt-4 ml-6 mx-2').layout).toEqual({ marginTop: 16, marginHorizontal: 8 })
    // Longhand after shorthand still preserves both so Yoga applies the more-specific side.
    expect(resolve('p-2 px-4').layout).toEqual({ padding: 8, paddingHorizontal: 16 })
  })

  test('gap shorthand clears earlier gap-x and gap-y', () => {
    expect(resolve('gap-x-4 gap-2').layout).toEqual({ gap: 8 })
    expect(resolve('gap-y-4 gap-2').layout).toEqual({ gap: 8 })
    expect(resolve('gap-x-4 gap-y-6 gap-2').layout).toEqual({ gap: 8 })
    expect(resolve('gap-2 gap-x-4').layout).toEqual({ gap: 8, columnGap: 16 })
  })

  test('flex shorthands clear earlier flex-grow/flex-shrink and vice versa', () => {
    expect(resolve('flex-none flex-1').layout).toEqual({ flex: 1 })
    expect(resolve('flex-auto flex-1').layout).toEqual({ flex: 1 })
    expect(resolve('flex-initial flex-1').layout).toEqual({ flex: 1 })
    expect(resolve('grow-0 flex-1').layout).toEqual({ flex: 1 })
    expect(resolve('shrink-0 flex-1').layout).toEqual({ flex: 1 })
    expect(resolve('shrink-0 flex-none').layout).toEqual({ flexGrow: 0, flexShrink: 0 })
    expect(resolve('flex-1 flex-none').layout).toEqual({ flexGrow: 0, flexShrink: 0 })
    expect(resolve('flex-1 flex-auto').layout).toEqual({ flexGrow: 1, flexShrink: 1 })
    expect(resolve('flex-1 flex-initial').layout).toEqual({ flexGrow: 0, flexShrink: 1 })
    // Longhand grow/shrink after flex-1 keeps flex alongside the override.
    expect(resolve('flex-1 grow-0 shrink').layout).toEqual({ flex: 1, flexGrow: 0, flexShrink: 1 })
  })

  test('scale shorthand clears earlier scale-x and scale-y', () => {
    expect(resolve('scale-x-50 scale-100').style).toEqual({ scale: 1 })
    expect(resolve('scale-y-50 scale-100').style).toEqual({ scale: 1 })
    expect(resolve('scale-x-50 scale-y-75 scale-100').style).toEqual({ scale: 1 })
    expect(resolve('scale-100 scale-x-50').style).toEqual({ scale: 1, scaleX: 0.5 })
  })

  test('solid background clears earlier gradient, and gradient after solid still works', () => {
    expect(resolve('bg-linear-to-r from-red-500 to-blue-500 bg-white').style).toEqual({
      background: 0xffffffff,
    })
    expect(resolve('bg-white bg-linear-to-r from-red-500 to-blue-500').style).toEqual({
      background: {
        type: 'linear-gradient',
        colors: [0xfb2c36ff, 0x2b7fffff],
        start: { x: 0, y: 0.5 },
        end: { x: 1, y: 0.5 },
      },
    })
  })

  test('text-<size> clears earlier leading or text-<size>/<leading>, while later leading still wins', () => {
    expect(resolve('text-lg/7 text-sm').text).toEqual({ fontSize: 14, lineHeight: 20 })
    expect(resolve('leading-8 text-sm').text).toEqual({ fontSize: 14, lineHeight: 20 })
    expect(resolve('leading-tight text-2xl').text).toEqual({ fontSize: 24, lineHeight: 32 })
    expect(resolve('text-lg/7 text-[15px]').text).toEqual({ fontSize: 15 })
    expect(resolve('text-sm leading-8').text).toEqual({ fontSize: 14, lineHeight: 32 })
    expect(resolve('text-lg/7 leading-8').text).toEqual({ fontSize: 18, lineHeight: 32 })
    // Text color does not clear leading.
    expect(resolve('text-lg/7 text-red-500').text).toEqual({ fontSize: 18, lineHeight: 28, color: 0xfb2c36ff })
  })

  test('shorthand-after-longhand clearing works across variant tiers', () => {
    expect(resolve('px-4 md:p-2', { viewport: { width: 500, height: 800 } }).layout).toEqual({
      paddingHorizontal: 16,
    })
    expect(resolve('px-4 md:p-2', { viewport: { width: 800, height: 800 } }).layout).toEqual({
      padding: 8,
    })

    const gradDarkSolid = 'bg-linear-to-r from-red-500 to-blue-500 dark:bg-zinc-900'
    expect(resolve(gradDarkSolid, { colorScheme: 'light' }).style).toEqual({
      background: {
        type: 'linear-gradient',
        colors: [0xfb2c36ff, 0x2b7fffff],
        start: { x: 0, y: 0.5 },
        end: { x: 1, y: 0.5 },
      },
    })
    expect(resolve(gradDarkSolid, { colorScheme: 'dark' }).style).toEqual({
      background: 0x18181bff,
    })

    expect(resolve('text-lg/7 md:text-sm', { viewport: { width: 800, height: 800 } }).text).toEqual({
      fontSize: 14,
      lineHeight: 20,
    })
    expect(resolve('flex-none md:flex-1', { viewport: { width: 800, height: 800 } }).layout).toEqual({
      flex: 1,
    })
    expect(resolve('gap-x-4 md:gap-2', { viewport: { width: 800, height: 800 } }).layout).toEqual({
      gap: 8,
    })
    expect(resolve('scale-x-50 md:scale-100', { viewport: { width: 800, height: 800 } }).style).toEqual({
      scale: 1,
    })
  })
})
