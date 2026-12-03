import { describe, expect, test } from 'bun:test'
import { createElement, memo, type ReactElement, type ReactNode, useState } from 'react'
import { configure, setTheme, updateCSSVariables } from '../src/core'
import { useCSSVariableWithStore } from '../src/hooks'
import { ScopedTheme, ScopedVariables } from '../src/scope'
import { createElementTransform } from '../src/transform'
import type { CSSVariables, NitroWindEnvironment, ThemeName } from '../src/types'
import { act, createTestRoot, type HostNode } from './render'

function createFakeEnvironment(): NitroWindEnvironment {
  return {
    platform: 'ios',
    getColorScheme: () => 'light',
    setColorScheme: () => {},
    subscribeColorScheme: () => () => {},
    getViewportSize: () => ({ width: 390, height: 844 }),
    subscribeViewportSize: () => () => {},
    native: undefined,
  }
}

// The transform the nitrowind JSX runtime applies, so `className` compiles the way it does in an app.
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

/** Reads `--brand` with `useCSSVariable` and logs every value it renders with. */
function BrandReader({ id, log }: { readonly id: string; readonly log: string[] }): ReactElement {
  const brand = useCSSVariableWithStore('--brand') as string | undefined
  log.push(`${id}:${brand}`)
  return host('View', { testID: id, className: 'bg-(--brand)', brand })
}

describe('ScopedVariables (rendered)', () => {
  test('a child sees new values on its first render after the parent re-renders', () => {
    configure({ environment: createFakeEnvironment(), unknownClasses: 'throw', variables: { '--brand': '#4f46e5' } })

    const log: string[] = []
    // Memoized, so it re-renders only when the scope notifies it, not with the parent.
    const Mounted = memo(BrandReader)
    let setBrand!: (brand: string) => void
    let rerender!: () => void
    function Screen({ children }: { readonly children: ReactNode }): ReactElement {
      const [brand, set] = useState('#e11d48')
      const [, setTick] = useState(0)
      setBrand = set
      rerender = () => setTick((tick) => tick + 1)
      const variables: CSSVariables = { '--brand': brand }
      return createElement(
        ScopedVariables,
        { variables },
        children,
        // Mounts in the same render that brings the new values.
        brand === '#10b981' ? createElement(BrandReader, { id: 'late', log }) : null,
      )
    }

    const root = createTestRoot()
    root.render(createElement(Screen, null, createElement(Mounted, { id: 'early', log })))
    expect(log).toEqual(['early:#e11d48'])
    expect(find(root.children, 'early')?.props.style).toEqual({ background: 0xe11d48ff })

    log.length = 0
    act(() => setBrand('#10b981'))
    // The late child's first render already reads the new value; the early child re-renders once.
    expect(log).toEqual(['late:#10b981', 'early:#10b981'])
    expect(find(root.children, 'late')?.props).toMatchObject({ brand: '#10b981', style: { background: 0x10b981ff } })
    expect(find(root.children, 'early')?.props).toMatchObject({ brand: '#10b981', style: { background: 0x10b981ff } })

    // A parent re-render with equal values (a new object) doesn't re-render the mounted child.
    log.length = 0
    act(() => rerender())
    expect(log).toEqual(['late:#10b981'])

    root.unmount()
  })

  test('a scoped var() alias to a global variable re-renders its reader after updateCSSVariables', async () => {
    configure({
      environment: createFakeEnvironment(),
      unknownClasses: 'throw',
      variables: { '--accent': '#4f46e5', '--base': '#000000', '--surface': '#ffffff' },
      themes: {
        light: { colorScheme: 'light', variables: { '--tint': 'var(--base)' } },
        dark: { colorScheme: 'dark', variables: { '--tint': '#ffffff' } },
      },
    })
    await setTheme('light')

    const log: string[] = []
    function Edge(): ReactElement {
      return host('View', { testID: 'edge', className: 'border-(--edge)' })
    }
    const root = createTestRoot()
    root.render(
      createElement(
        ScopedVariables,
        { variables: { '--brand': 'var(--accent)', '--edge': 'var(--tint)' } },
        createElement(BrandReader, { id: 'brand', log }),
        createElement(Edge),
      ),
    )
    expect(log).toEqual(['brand:#4f46e5'])
    expect(find(root.children, 'edge')?.props.style).toEqual({ borderColor: 0x000000ff })

    log.length = 0
    act(() => updateCSSVariables({ '--accent': '#10b981' }))
    expect(log).toEqual(['brand:#10b981'])
    expect(find(root.children, 'brand')?.props).toMatchObject({ brand: '#10b981', style: { background: 0x10b981ff } })

    // Through a global chain: --edge → --tint (light theme) → --base.
    act(() => updateCSSVariables({ '--base': '#e11d48' }))
    expect(find(root.children, 'edge')?.props.style).toEqual({ borderColor: 0xe11d48ff })

    // A variable the scope doesn't read leaves its readers alone.
    log.length = 0
    act(() => updateCSSVariables({ '--surface': '#000000' }))
    expect(log).toEqual([])

    root.unmount()
  })
})

describe('ScopedTheme variable updates (rendered)', () => {
  test('updateCSSVariables for an inactive theme updates readers inside ScopedTheme without notifying unrelated themes', async () => {
    configure({
      environment: createFakeEnvironment(),
      unknownClasses: 'throw',
      variables: { '--brand': '#4f46e5', '--base': '#111111' },
      themes: {
        light: { colorScheme: 'light', variables: { '--brand': '#4f46e5', '--tint': '#222222' } },
        dark: { colorScheme: 'dark', variables: { '--brand': '#818cf8', '--tint': '#444444' } },
        ocean: { colorScheme: 'light', variables: { '--brand': '#0d9488', '--tint': 'var(--base)' } },
        premium: { colorScheme: 'dark', variables: { '--brand': '#f59e0b', '--tint': '#333333' } },
      },
    })
    await setTheme('light')

    const log: string[] = []
    function TintView({ id }: { readonly id: string }): ReactElement {
      return host('View', { testID: id, className: 'border-(--tint)' })
    }

    const root = createTestRoot()
    root.render(
      createElement(
        'View',
        null,
        createElement(BrandReader, { id: 'global', log }),
        createElement(
          ScopedTheme,
          { theme: 'ocean' as ThemeName },
          createElement(BrandReader, { id: 'ocean', log }),
          createElement(TintView, { id: 'ocean-tint' }),
        ),
        createElement(
          ScopedTheme,
          { theme: 'premium' as ThemeName },
          createElement(BrandReader, { id: 'premium', log }),
        ),
      ),
    )

    expect(find(root.children, 'global')?.props).toMatchObject({ brand: '#4f46e5', style: { background: 0x4f46e5ff } })
    expect(find(root.children, 'ocean')?.props).toMatchObject({ brand: '#0d9488', style: { background: 0x0d9488ff } })
    expect(find(root.children, 'ocean-tint')?.props.style).toEqual({ borderColor: 0x111111ff })
    expect(find(root.children, 'premium')?.props).toMatchObject({ brand: '#f59e0b', style: { background: 0xf59e0bff } })

    // Updating inactive 'ocean' updates only 'ocean' readers, not 'global' ('light') or 'premium'.
    log.length = 0
    act(() => updateCSSVariables({ '--brand': '#10b981' }, { theme: 'ocean' as ThemeName }))
    expect(log).toEqual(['ocean:#10b981'])
    expect(find(root.children, 'ocean')?.props).toMatchObject({ brand: '#10b981', style: { background: 0x10b981ff } })
    expect(find(root.children, 'global')?.props).toMatchObject({ brand: '#4f46e5', style: { background: 0x4f46e5ff } })
    expect(find(root.children, 'premium')?.props).toMatchObject({ brand: '#f59e0b', style: { background: 0xf59e0bff } })

    // Transitive var() chain inside inactive 'ocean': --tint -> --base.
    log.length = 0
    act(() => updateCSSVariables({ '--base': '#e11d48' }, { theme: 'ocean' as ThemeName }))
    expect(log).toEqual([])
    expect(find(root.children, 'ocean-tint')?.props.style).toEqual({ borderColor: 0xe11d48ff })

    // Updating 'premium' updates only 'premium', leaving 'global' and 'ocean' untouched.
    log.length = 0
    act(() => updateCSSVariables({ '--brand': '#ec4899' }, { theme: 'premium' as ThemeName }))
    expect(log).toEqual(['premium:#ec4899'])
    expect(find(root.children, 'premium')?.props).toMatchObject({ brand: '#ec4899', style: { background: 0xec4899ff } })

    root.unmount()
  })

  test('scoped var() aliases inside or around ScopedTheme update when updateCSSVariables targets that theme', async () => {
    configure({
      environment: createFakeEnvironment(),
      unknownClasses: 'throw',
      variables: { '--accent': '#4f46e5', '--base': '#111111' },
      themes: {
        light: { colorScheme: 'light', variables: { '--accent': '#4f46e5', '--tint': '#222222' } },
        dark: { colorScheme: 'dark', variables: { '--accent': '#818cf8', '--tint': '#444444' } },
        ocean: { colorScheme: 'light', variables: { '--accent': '#0d9488', '--tint': 'var(--base)' } },
      },
    })
    await setTheme('light')

    const log: string[] = []
    function Edge(): ReactElement {
      return host('View', { testID: 'ocean-edge', className: 'border-(--edge)' })
    }

    const root = createTestRoot()
    root.render(
      createElement(
        'View',
        null,
        // ScopedTheme wrapping ScopedVariables
        createElement(
          ScopedTheme,
          { theme: 'ocean' as ThemeName },
          createElement(
            ScopedVariables,
            { variables: { '--brand': 'var(--accent)', '--edge': 'var(--tint)' } },
            createElement(BrandReader, { id: 'inner-ocean', log }),
            createElement(Edge),
          ),
        ),
        // ScopedVariables wrapping ScopedTheme (plus an unscoped sibling sharing the same variable scope)
        createElement(
          ScopedVariables,
          { variables: { '--brand': 'var(--accent)' } },
          createElement(BrandReader, { id: 'outer-global', log }),
          createElement(
            ScopedTheme,
            { theme: 'ocean' as ThemeName },
            createElement(BrandReader, { id: 'outer-ocean', log }),
          ),
        ),
      ),
    )

    expect(find(root.children, 'inner-ocean')?.props).toMatchObject({
      brand: '#0d9488',
      style: { background: 0x0d9488ff },
    })
    expect(find(root.children, 'ocean-edge')?.props.style).toEqual({ borderColor: 0x111111ff })
    expect(find(root.children, 'outer-global')?.props).toMatchObject({
      brand: '#4f46e5',
      style: { background: 0x4f46e5ff },
    })
    expect(find(root.children, 'outer-ocean')?.props).toMatchObject({
      brand: '#0d9488',
      style: { background: 0x0d9488ff },
    })

    // Updating '--accent' in 'ocean' updates both ocean aliases, not 'outer-global'.
    log.length = 0
    act(() => updateCSSVariables({ '--accent': '#10b981' }, { theme: 'ocean' as ThemeName }))
    expect(log).toEqual(['inner-ocean:#10b981', 'outer-ocean:#10b981'])
    expect(find(root.children, 'inner-ocean')?.props).toMatchObject({
      brand: '#10b981',
      style: { background: 0x10b981ff },
    })
    expect(find(root.children, 'outer-ocean')?.props).toMatchObject({
      brand: '#10b981',
      style: { background: 0x10b981ff },
    })
    expect(find(root.children, 'outer-global')?.props).toMatchObject({
      brand: '#4f46e5',
      style: { background: 0x4f46e5ff },
    })

    // Transitive chain through ocean theme: --edge (scoped) -> --tint (ocean) -> --base (ocean).
    act(() => updateCSSVariables({ '--base': '#e11d48' }, { theme: 'ocean' as ThemeName }))
    expect(find(root.children, 'ocean-edge')?.props.style).toEqual({ borderColor: 0xe11d48ff })

    root.unmount()
  })

  test('updating the shared layer updates a ScopedTheme that inherits the variable even when the active theme overrides it', async () => {
    configure({
      environment: createFakeEnvironment(),
      unknownClasses: 'throw',
      variables: { '--brand': '#4f46e5' },
      themes: {
        premium: { colorScheme: 'dark', variables: { '--brand': '#f59e0b' } },
        ocean: { colorScheme: 'light' },
      },
    })
    await setTheme('premium' as ThemeName)

    const log: string[] = []
    const root = createTestRoot()
    root.render(
      createElement(
        'View',
        null,
        createElement(BrandReader, { id: 'active-premium', log }),
        createElement(
          ScopedTheme,
          { theme: 'ocean' as ThemeName },
          createElement(BrandReader, { id: 'scoped-ocean', log }),
        ),
      ),
    )

    expect(find(root.children, 'active-premium')?.props).toMatchObject({
      brand: '#f59e0b',
      style: { background: 0xf59e0bff },
    })
    expect(find(root.children, 'scoped-ocean')?.props).toMatchObject({
      brand: '#4f46e5',
      style: { background: 0x4f46e5ff },
    })

    log.length = 0
    act(() => updateCSSVariables({ '--brand': '#10b981' }))
    expect(log).toEqual(['scoped-ocean:#10b981'])
    expect(find(root.children, 'scoped-ocean')?.props).toMatchObject({
      brand: '#10b981',
      style: { background: 0x10b981ff },
    })
    expect(find(root.children, 'active-premium')?.props).toMatchObject({
      brand: '#f59e0b',
      style: { background: 0xf59e0bff },
    })

    root.unmount()
  })
})

describe('ScopedTheme and ScopedVariables CSS-cascade precedence (rendered)', () => {
  test('matches CSS cascade across ScopedTheme and ScopedVariables nesting orders', async () => {
    configure({
      environment: createFakeEnvironment(),
      unknownClasses: 'throw',
      variables: {
        '--brand': '#4f46e5',
        '--surface': '#ffffff',
        '--ink': '#18181b',
        '--accent': '#6366f1',
      },
      themes: {
        premium: {
          colorScheme: 'dark',
          variables: {
            '--brand': '#f59e0b',
            '--ink': '#fef3c7',
          },
        },
        ocean: {
          colorScheme: 'light',
          variables: {
            '--surface': '#ecfeff',
          },
        },
      },
    })
    await setTheme('light')

    function MultiReader({ id }: { readonly id: string }): ReactElement {
      const [brand, surface, ink, accent] = useCSSVariableWithStore(['--brand', '--surface', '--ink', '--accent']) as (
        | string
        | undefined
      )[]
      return host('View', {
        testID: id,
        className: 'bg-(--brand) border-(--surface)',
        brand,
        surface,
        ink,
        accent,
      })
    }

    const root = createTestRoot()
    root.render(
      createElement(
        'View',
        null,
        // 1. <ScopedTheme premium><ScopedVariables>: inner ScopedVariables wins over premium.
        createElement(
          ScopedTheme,
          { theme: 'premium' as ThemeName },
          createElement(
            ScopedVariables,
            { variables: { '--brand': '#e11d48' } },
            createElement(MultiReader, { id: 'theme-then-vars' }),
          ),
        ),
        // 2. <ScopedVariables><ScopedTheme premium>: premium wins for vars it defines (--brand, --ink);
        //    outer ScopedVariables inherits through for vars premium does NOT define (--surface);
        //    shared layer still supplies --accent.
        createElement(
          ScopedVariables,
          { variables: { '--brand': '#e11d48', '--surface': '#fff1f2', '--ink': '#881337' } },
          createElement(
            ScopedTheme,
            { theme: 'premium' as ThemeName },
            createElement(MultiReader, { id: 'vars-then-theme' }),
          ),
        ),
        // 3. <ScopedVariables A><ScopedTheme premium><ScopedVariables B>:
        //    B wins over premium (--brand), premium wins over A (--ink), A inherits through (--surface), shared (--accent).
        createElement(
          ScopedVariables,
          { variables: { '--brand': '#e11d48', '--surface': '#fff1f2', '--ink': '#881337' } },
          createElement(
            ScopedTheme,
            { theme: 'premium' as ThemeName },
            createElement(
              ScopedVariables,
              { variables: { '--brand': '#10b981' } },
              createElement(MultiReader, { id: 'vars-theme-vars' }),
            ),
          ),
        ),
        // 4. <ScopedVariables A><ScopedTheme ocean><ScopedVariables B><ScopedTheme premium>:
        //    premium wins (--brand, --ink), B wins over A for --accent, A inherits through for --surface,
        //    and ocean's --surface does NOT leak into premium.
        createElement(
          ScopedVariables,
          { variables: { '--brand': '#e11d48', '--surface': '#fff1f2', '--accent': '#a855f7' } },
          createElement(
            ScopedTheme,
            { theme: 'ocean' as ThemeName },
            createElement(
              ScopedVariables,
              { variables: { '--accent': '#0ea5e9' } },
              createElement(
                ScopedTheme,
                { theme: 'premium' as ThemeName },
                createElement(MultiReader, { id: 'nested-themes-and-vars' }),
              ),
            ),
          ),
        ),
        // 5. Same theme re-nested around ScopedVariables: <ScopedTheme premium><ScopedVariables><ScopedTheme premium>
        //    Inner premium wins over the ScopedVariables for --brand, while --surface inherits through.
        createElement(
          ScopedTheme,
          { theme: 'premium' as ThemeName },
          createElement(
            ScopedVariables,
            { variables: { '--brand': '#e11d48', '--surface': '#fff1f2' } },
            createElement(
              ScopedTheme,
              { theme: 'premium' as ThemeName },
              createElement(MultiReader, { id: 'same-theme-renested' }),
            ),
          ),
        ),
      ),
    )

    expect(find(root.children, 'theme-then-vars')?.props).toMatchObject({
      brand: '#e11d48',
      surface: '#ffffff',
      ink: '#fef3c7',
      accent: '#6366f1',
      style: { background: 0xe11d48ff, borderColor: 0xffffffff },
    })

    expect(find(root.children, 'vars-then-theme')?.props).toMatchObject({
      brand: '#f59e0b',
      surface: '#fff1f2',
      ink: '#fef3c7',
      accent: '#6366f1',
      style: { background: 0xf59e0bff, borderColor: 0xfff1f2ff },
    })

    expect(find(root.children, 'vars-theme-vars')?.props).toMatchObject({
      brand: '#10b981',
      surface: '#fff1f2',
      ink: '#fef3c7',
      accent: '#6366f1',
      style: { background: 0x10b981ff, borderColor: 0xfff1f2ff },
    })

    expect(find(root.children, 'nested-themes-and-vars')?.props).toMatchObject({
      brand: '#f59e0b',
      surface: '#fff1f2',
      ink: '#fef3c7',
      accent: '#0ea5e9',
      style: { background: 0xf59e0bff, borderColor: 0xfff1f2ff },
    })

    expect(find(root.children, 'same-theme-renested')?.props).toMatchObject({
      brand: '#f59e0b',
      surface: '#fff1f2',
      ink: '#fef3c7',
      accent: '#6366f1',
      style: { background: 0xf59e0bff, borderColor: 0xfff1f2ff },
    })

    root.unmount()
  })

  test('updateCSSVariables on inner ScopedTheme overrides outer ScopedVariables, including newly declared keys', async () => {
    configure({
      environment: createFakeEnvironment(),
      unknownClasses: 'throw',
      variables: {
        '--brand': '#4f46e5',
        '--surface': '#ffffff',
        '--accent': '#111111',
      },
      themes: {
        premium: {
          colorScheme: 'dark',
          variables: {
            '--brand': '#f59e0b',
            '--tint': 'var(--accent)',
          },
        },
      },
    })
    await setTheme('light')

    const log: string[] = []
    function SurfaceReader({ id }: { readonly id: string }): ReactElement {
      const surface = useCSSVariableWithStore('--surface') as string | undefined
      log.push(`${id}:${surface}`)
      return host('View', { testID: id, className: 'bg-(--surface)', surface })
    }
    function TintReader({ id }: { readonly id: string }): ReactElement {
      const tint = useCSSVariableWithStore('--tint') as string | undefined
      log.push(`${id}:${tint}`)
      return host('View', { testID: id, className: 'border-(--tint)', tint })
    }
    const MemoBrand = memo(BrandReader)
    const MemoSurface = memo(SurfaceReader)
    const MemoTint = memo(TintReader)

    let setOuterVars!: (next: CSSVariables) => void
    function Harness(): ReactElement {
      const [outerVars, setVars] = useState<CSSVariables>({
        '--brand': '#e11d48',
        '--surface': '#fff1f2',
        '--accent': '#ec4899',
      })
      setOuterVars = setVars
      return createElement(
        ScopedVariables,
        { variables: outerVars },
        createElement(MemoBrand, { id: 'outer-brand', log }),
        createElement(
          ScopedTheme,
          { theme: 'premium' as ThemeName },
          createElement(MemoBrand, { id: 'inner-brand', log }),
          createElement(MemoSurface, { id: 'inner-surface' }),
          createElement(MemoTint, { id: 'inner-tint' }),
        ),
      )
    }

    const root = createTestRoot()
    root.render(createElement(Harness))

    expect(find(root.children, 'outer-brand')?.props).toMatchObject({
      brand: '#e11d48',
      style: { background: 0xe11d48ff },
    })
    expect(find(root.children, 'inner-brand')?.props).toMatchObject({
      brand: '#f59e0b',
      style: { background: 0xf59e0bff },
    })
    expect(find(root.children, 'inner-surface')?.props).toMatchObject({
      surface: '#fff1f2',
      style: { background: 0xfff1f2ff },
    })
    // --tint is on premium as var(--accent); premium does not define --accent, so outer ScopedVariables supplies it.
    expect(find(root.children, 'inner-tint')?.props).toMatchObject({
      tint: '#ec4899',
      style: { borderColor: 0xec4899ff },
    })

    // Updating an outer variable that premium shadows does not re-render inner-brand.
    log.length = 0
    act(() => setOuterVars({ '--brand': '#0ea5e9', '--surface': '#fff1f2', '--accent': '#10b981' }))
    expect(log).toEqual(['outer-brand:#0ea5e9', 'inner-tint:#10b981'])
    expect(find(root.children, 'inner-brand')?.props).toMatchObject({
      brand: '#f59e0b',
      style: { background: 0xf59e0bff },
    })
    expect(find(root.children, 'inner-tint')?.props).toMatchObject({
      tint: '#10b981',
      style: { borderColor: 0x10b981ff },
    })

    // Adding '--surface' to premium via updateCSSVariables with the SAME value as shared ('#ffffff')
    // still shadows outer ScopedVariables ('#fff1f2') and re-renders inner-surface.
    log.length = 0
    act(() => updateCSSVariables({ '--surface': '#ffffff' }, { theme: 'premium' as ThemeName }))
    expect(log).toEqual(['inner-surface:#ffffff'])
    expect(find(root.children, 'inner-surface')?.props).toMatchObject({
      surface: '#ffffff',
      style: { background: 0xffffffff },
    })

    // Adding '--accent' to premium via updateCSSVariables shadows outer '--accent' through premium's '--tint: var(--accent)'.
    log.length = 0
    act(() => updateCSSVariables({ '--accent': '#fbbf24' }, { theme: 'premium' as ThemeName }))
    expect(log).toEqual(['inner-tint:#fbbf24'])
    expect(find(root.children, 'inner-tint')?.props).toMatchObject({
      tint: '#fbbf24',
      style: { borderColor: 0xfbbf24ff },
    })

    // Updating '--brand' on premium updates inner-brand, not outer-brand.
    log.length = 0
    act(() => updateCSSVariables({ '--brand': '#a855f7' }, { theme: 'premium' as ThemeName }))
    expect(log).toEqual(['inner-brand:#a855f7'])
    expect(find(root.children, 'inner-brand')?.props).toMatchObject({
      brand: '#a855f7',
      style: { background: 0xa855f7ff },
    })
    expect(find(root.children, 'outer-brand')?.props).toMatchObject({
      brand: '#0ea5e9',
      style: { background: 0x0ea5e9ff },
    })

    root.unmount()
  })
})
