import { describe, expect, spyOn, test } from 'bun:test'
import { cn, createNitroWind } from '../src/core'
import { parseColor } from '../src/color'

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
    expect(resolve('inset-shadow-xs shadow-xs').style?.boxShadow?.map((s) => s.inset ?? false)).toEqual([
      true,
      false,
    ])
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

  test('line height from leading wins regardless of order', () => {
    expect(resolve('leading-tight text-2xl').text).toEqual({ fontSize: 24, lineHeight: 30 })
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
    expect(resolve(className, { colorScheme: 'light' })).toEqual({ layout: { padding: 4 }, style: { background: 0xffffffff } })
    expect(resolve(className, { colorScheme: 'dark' })).toEqual({ style: { background: 0x000000ff } })
    expect(nw.dependencies(className)).toEqual({ colorScheme: true, themes: [], reducedMotion: false })
    expect(nw.dependencies('bg-white ios:p-2')).toEqual({ colorScheme: false, themes: [], reducedMotion: false })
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
    expect(nw.dependencies('motion-reduce:p-4')).toEqual({ colorScheme: false, themes: [], reducedMotion: true })
    expect(nw.dependencies('motion-safe:p-2')).toEqual({ colorScheme: false, themes: [], reducedMotion: true })
    expect(nw.dependencies(className)).toEqual({ colorScheme: true, themes: [], reducedMotion: true })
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

    expect(nw.dependencies(schemeClass)).toEqual({ colorScheme: true, themes: [], reducedMotion: false })
    expect(nw.dependencies(schemeClass)).toBe(nw.dependencies(schemeClass))
    expect(Object.isFrozen(nw.dependencies(schemeClass))).toBe(true)
    expect(nw.dependencies(motionClass)).toEqual({ colorScheme: false, themes: [], reducedMotion: true })
    expect(nw.dependencies(staticClass)).toEqual({ colorScheme: false, themes: [], reducedMotion: false })
    expect(nw.dependencies('')).toEqual({ colorScheme: false, themes: [], reducedMotion: false })
    expect(nw.dependencies(undefined)).toEqual({ colorScheme: false, themes: [], reducedMotion: false })

    expect(nw.signature(staticClass, { colorScheme: 'light' })).toBe(nw.signature(staticClass, { colorScheme: 'dark' }))
    expect(nw.signature(staticClass, { reducedMotion: false })).toBe(
      nw.signature(staticClass, { reducedMotion: true }),
    )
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
      expect(() =>
        createNitroWind({ themes: { [reserved]: { colorScheme: 'dark' } } }),
      ).toThrow()
    }

    expect(() =>
      createNitroWind({ themes: { light: { colorScheme: 'dark' } } }),
    ).toThrow()
    expect(() =>
      createNitroWind({ themes: { dark: { colorScheme: 'light' } } }),
    ).toThrow()
    expect(() =>
      createNitroWind({ initialTheme: 'nonexistent' as never }),
    ).toThrow()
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
    expect(
      themed.resolve('ios:premium:p-4 dark:p-2', { theme: 'premium', platform: 'ios' }).layout,
    ).toEqual({ padding: 16 })
    expect(
      themed.resolve('ios:premium:p-4 dark:p-2', { theme: 'premium', platform: 'android' }).layout,
    ).toEqual({ padding: 8 })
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

    expect(themed.dependencies(themeOnly)).toEqual({ colorScheme: false, themes: ['premium'], reducedMotion: false })
    expect(themed.dependencies(both)).toEqual({ colorScheme: true, themes: ['ocean', 'premium'], reducedMotion: false })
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
