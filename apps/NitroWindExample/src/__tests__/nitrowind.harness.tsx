/** @jsxImportSource nitrowind */

import { afterEach, describe, expect, fn, it, render, waitFor } from 'nitro-ui-harness'
import { Appearance, View, type ViewRef } from 'nitro-ui-renderer'
import {
  type CSSVariables,
  configure,
  getCSSVariable,
  type ResolvedClasses,
  ScopedTheme,
  ScopedVariables,
  setTheme,
  tw,
  updateCSSVariables,
  useCSSVariable,
  useTw,
} from 'nitrowind'
import { Profiler, type ReactNode, useState } from 'react'
import { themes, variables } from '../theme'

describe('NitroWindContext', () => {
  afterEach(() => {
    Appearance.setColorScheme('auto')
  })

  it('does not remount the native view when toggling a dark: class', async () => {
    const views: (ViewRef | null)[] = []
    const onRef = (view: ViewRef | null) => {
      views.push(view)
    }

    const { rerender } = await render(<View ref={onRef} className="bg-white" />)
    expect(views.length).toBe(1)
    expect(views[0]).not.toBeNull()
    const initialView = views[0]

    await rerender(<View ref={onRef} className="bg-white dark:bg-black" />)
    expect(views.length).toBe(1)
    expect(views[0]).toBe(initialView)

    await rerender(<View ref={onRef} className="bg-white" />)
    expect(views.length).toBe(1)
    expect(views[0]).toBe(initialView)
  })

  it('does not re-render elements whose classes do not depend on the color scheme', async () => {
    const onStaticRender = fn()
    const onDynamicRender = fn()

    await render(
      <View>
        <Profiler id="static" onRender={onStaticRender}>
          <View className="bg-white p-4" />
        </Profiler>
        <Profiler id="dynamic" onRender={onDynamicRender}>
          <View className="bg-white dark:bg-black" />
        </Profiler>
      </View>,
    )

    expect(onStaticRender).toHaveBeenCalledTimes(1)
    expect(onDynamicRender).toHaveBeenCalledTimes(1)

    const next = Appearance.getColorScheme() === 'dark' ? 'light' : 'dark'
    Appearance.setColorScheme(next)

    await waitFor(() => expect(onDynamicRender).toHaveBeenCalledTimes(2))
    expect(onStaticRender).toHaveBeenCalledTimes(1)
  })
})

describe('ScopedTheme', () => {
  afterEach(() => {
    void setTheme('system')
    Appearance.setColorScheme('auto')
  })

  it('resolves classes and useTw against the scoped theme while siblings outside and tw() stay unchanged', async () => {
    configure({ themes })
    await setTheme('light')

    const sampleClass = 'bg-white dark:bg-zinc-900 light:bg-zinc-100 premium:bg-amber-500 ocean:bg-teal-600'
    const schemeClass = 'bg-white dark:bg-black light:bg-zinc-100'
    let outsideResolved: ResolvedClasses | undefined
    let scopedResolved: ResolvedClasses | undefined
    let scopedSchemeResolved: ResolvedClasses | undefined
    let scopedTwDirect: ResolvedClasses | undefined
    let nestedResolved: ResolvedClasses | undefined

    function OutsideProbe() {
      outsideResolved = useTw(sampleClass)
      return <View className={sampleClass} />
    }

    function ScopedProbe() {
      scopedResolved = useTw(sampleClass)
      scopedSchemeResolved = useTw(schemeClass)
      scopedTwDirect = tw(sampleClass)
      return <View className={sampleClass} />
    }

    function NestedProbe() {
      nestedResolved = useTw(sampleClass)
      return <View className={sampleClass} />
    }

    const onOutsideRender = fn()
    const { rerender } = await render(
      <View>
        <Profiler id="outside" onRender={onOutsideRender}>
          <OutsideProbe />
        </Profiler>
        <ScopedTheme theme="premium">
          <ScopedProbe />
          <ScopedTheme theme="ocean">
            <NestedProbe />
          </ScopedTheme>
        </ScopedTheme>
      </View>,
    )

    // Outside sibling resolves against the active 'light' theme.
    expect(outsideResolved?.style).toEqual({ background: 0xf4f4f5ff })
    // Inside ScopedTheme("premium"): premium: wins and dark: matches premium's dark colorScheme.
    expect(scopedResolved?.style).toEqual({ background: 0xfe9a00ff })
    expect(scopedSchemeResolved?.style).toEqual({ background: 0x000000ff })
    // tw() does not see React scope and stays on the global 'light' theme.
    expect(scopedTwDirect?.style).toEqual({ background: 0xf4f4f5ff })
    // Nested ScopedTheme("ocean") overrides the outer premium scope.
    expect(nestedResolved?.style).toEqual({ background: 0x009689ff })

    // Switching the scoped theme updates only the scoped subtree, not the outside sibling.
    await rerender(
      <View>
        <Profiler id="outside" onRender={onOutsideRender}>
          <OutsideProbe />
        </Profiler>
        <ScopedTheme theme="dark">
          <ScopedProbe />
          <ScopedTheme theme="ocean">
            <NestedProbe />
          </ScopedTheme>
        </ScopedTheme>
      </View>,
    )

    expect(outsideResolved?.style).toEqual({ background: 0xf4f4f5ff })
    expect(scopedResolved?.style).toEqual({ background: 0x18181bff })
    expect(scopedSchemeResolved?.style).toEqual({ background: 0x000000ff })
    expect(nestedResolved?.style).toEqual({ background: 0x009689ff })
  })

  it('does not change the native color scheme when mounting a scoped theme', async () => {
    configure({ themes })
    await setTheme('light')
    await waitFor(() => expect(Appearance.getColorScheme()).toBe('light'))

    const onSchemeChange = fn()
    const sub = Appearance.addOnColorSchemeChangedListener(onSchemeChange)

    try {
      await render(
        <ScopedTheme theme="premium">
          <View className="bg-white dark:bg-zinc-900 premium:bg-amber-500" />
        </ScopedTheme>,
      )

      expect(Appearance.getColorScheme()).toBe('light')
      expect(onSchemeChange).toHaveBeenCalledTimes(0)
    } finally {
      sub.remove()
    }
  })
})

describe('runtime CSS variables', () => {
  afterEach(() => {
    void setTheme('system')
    Appearance.setColorScheme('auto')
  })

  it('updates useCSSVariable and elements reading the variable without re-rendering unrelated elements', async () => {
    configure({
      themes,
      variables: {
        ...variables,
        '--color-primary': '#4f46e5',
        '--radius-card': '16px',
      },
    })
    await setTheme('light')

    let hookSingle: string | undefined
    let hookPair: [string | undefined, string | undefined] | undefined
    let resolvedPrimary: ResolvedClasses | undefined

    function VariableReader() {
      hookSingle = useCSSVariable('--color-primary')
      hookPair = useCSSVariable(['--color-primary', '--radius-card'])
      resolvedPrimary = useTw('bg-primary rounded-card')
      return <View className="bg-primary rounded-card" />
    }

    const onReaderRender = fn()
    const onStaticRender = fn()
    const onOtherVarRender = fn()

    await render(
      <View>
        <Profiler id="reader" onRender={onReaderRender}>
          <VariableReader />
        </Profiler>
        <Profiler id="static" onRender={onStaticRender}>
          <View className="bg-white p-4" />
        </Profiler>
        <Profiler id="other-var" onRender={onOtherVarRender}>
          <View className="bg-(--surface) p-2" />
        </Profiler>
      </View>,
    )

    expect(hookSingle).toBe('#4f46e5')
    expect(hookPair).toEqual(['#4f46e5', '16px'])
    expect(resolvedPrimary?.style).toEqual({ background: 0x4f46e5ff, cornerRadius: 16 })
    expect(onReaderRender).toHaveBeenCalledTimes(1)
    expect(onStaticRender).toHaveBeenCalledTimes(1)
    expect(onOtherVarRender).toHaveBeenCalledTimes(1)

    updateCSSVariables({ '--color-primary': '#e11d48', '--radius-card': '24px' })

    await waitFor(() => expect(onReaderRender).toHaveBeenCalledTimes(2))
    expect(hookSingle).toBe('#e11d48')
    expect(hookPair).toEqual(['#e11d48', '24px'])
    expect(resolvedPrimary?.style).toEqual({ background: 0xe11d48ff, cornerRadius: 24 })
    expect(onStaticRender).toHaveBeenCalledTimes(1)
    expect(onOtherVarRender).toHaveBeenCalledTimes(1)
  })
})

describe('ScopedVariables', () => {
  afterEach(() => {
    void setTheme('system')
    Appearance.setColorScheme('auto')
  })

  it('overrides variables only in its subtree, and useCSSVariable inside the scope returns the scoped value', async () => {
    configure({ themes, variables })
    await setTheme('light')

    const pairClass = 'bg-(--brand) border-(--surface)'
    let outsideBrand: string | undefined
    let outsideResolved: ResolvedClasses | undefined
    let scopedBrand: string | undefined
    let scopedResolved: ResolvedClasses | undefined
    let scopedTwDirect: ResolvedClasses | undefined
    let scopedGetDirect: string | undefined
    let nestedPair: [string | undefined, string | undefined] | undefined
    let nestedResolved: ResolvedClasses | undefined
    let premiumBrand: string | undefined
    let premiumResolved: ResolvedClasses | undefined

    function OutsideProbe() {
      outsideBrand = useCSSVariable('--brand')
      outsideResolved = useTw(pairClass)
      return <View className={pairClass} />
    }

    function ScopedProbe() {
      scopedBrand = useCSSVariable('--brand')
      scopedResolved = useTw(pairClass)
      scopedTwDirect = tw(pairClass)
      scopedGetDirect = getCSSVariable('--brand')
      return <View className={pairClass} />
    }

    function NestedProbe() {
      nestedPair = useCSSVariable(['--brand', '--surface'])
      nestedResolved = useTw(pairClass)
      return <View className={pairClass} />
    }

    function PremiumProbe() {
      premiumBrand = useCSSVariable('--brand')
      premiumResolved = useTw(pairClass)
      return <View className={pairClass} />
    }

    await render(
      <View>
        <OutsideProbe />
        <ScopedVariables variables={{ '--brand': '#e11d48', '--surface': '#fff1f2' }}>
          <ScopedProbe />
          <ScopedVariables variables={{ '--brand': '#10b981' }}>
            <NestedProbe />
          </ScopedVariables>
        </ScopedVariables>
        <ScopedTheme theme="premium">
          <ScopedVariables variables={{ '--brand': '#0ea5e9' }}>
            <PremiumProbe />
          </ScopedVariables>
        </ScopedTheme>
      </View>,
    )

    // Outside every scope: the active 'light' theme's shared values.
    expect(outsideBrand).toBe('#4f46e5')
    expect(outsideResolved?.style).toEqual({ background: 0x4f46e5ff, borderColor: 0xffffffff })
    // Inside the scope: the scoped values.
    expect(scopedBrand).toBe('#e11d48')
    expect(scopedResolved?.style).toEqual({ background: 0xe11d48ff, borderColor: 0xfff1f2ff })
    // tw() and getCSSVariable() see no scope.
    expect(scopedTwDirect?.style).toEqual({ background: 0x4f46e5ff, borderColor: 0xffffffff })
    expect(scopedGetDirect).toBe('#4f46e5')
    // Nested scopes merge, and the innermost wins.
    expect(nestedPair).toEqual(['#10b981', '#fff1f2'])
    expect(nestedResolved?.style).toEqual({ background: 0x10b981ff, borderColor: 0xfff1f2ff })
    // Inside a ScopedTheme, the scoped --brand wins over premium's own; --surface stays premium's.
    expect(premiumBrand).toBe('#0ea5e9')
    expect(premiumResolved?.style).toEqual({ background: 0x0ea5e9ff, borderColor: 0x1c1917ff })
  })

  it('re-renders only the elements inside the scope that read a changed variable', async () => {
    configure({ themes, variables })
    await setTheme('light')

    let setScopedVariables: ((next: CSSVariables) => void) | undefined
    function ScopeController({ children }: { children: ReactNode }) {
      const [scoped, setScoped] = useState<CSSVariables>({ '--brand': '#e11d48' })
      setScopedVariables = setScoped
      return <ScopedVariables variables={scoped}>{children}</ScopedVariables>
    }

    let brandResolved: ResolvedClasses | undefined
    function BrandProbe() {
      brandResolved = useTw('bg-(--brand)')
      return <View className="bg-(--brand)" />
    }

    let hookBrand: string | undefined
    function HookProbe() {
      hookBrand = useCSSVariable('--brand')
      return null
    }

    const onOutsideRender = fn()
    const onBrandRender = fn()
    const onSurfaceRender = fn()
    const onStaticRender = fn()
    const onHookRender = fn()

    // The children are created once here, so a ScopeController state change re-renders
    // nothing below it unless a subscription fires.
    await render(
      <View>
        <Profiler id="outside" onRender={onOutsideRender}>
          <View className="bg-(--brand)" />
        </Profiler>
        <ScopeController>
          <Profiler id="brand" onRender={onBrandRender}>
            <BrandProbe />
          </Profiler>
          <Profiler id="surface" onRender={onSurfaceRender}>
            <View className="bg-(--surface)" />
          </Profiler>
          <Profiler id="static" onRender={onStaticRender}>
            <View className="bg-white p-4" />
          </Profiler>
          <Profiler id="hook" onRender={onHookRender}>
            <HookProbe />
          </Profiler>
        </ScopeController>
      </View>,
    )

    expect(brandResolved?.style).toEqual({ background: 0xe11d48ff })
    expect(hookBrand).toBe('#e11d48')
    for (const onRender of [onOutsideRender, onBrandRender, onSurfaceRender, onStaticRender, onHookRender]) {
      expect(onRender).toHaveBeenCalledTimes(1)
    }

    setScopedVariables!({ '--brand': '#10b981' })

    await waitFor(() => expect(onBrandRender).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(onHookRender).toHaveBeenCalledTimes(2))
    expect(brandResolved?.style).toEqual({ background: 0x10b981ff })
    expect(hookBrand).toBe('#10b981')
    expect(onSurfaceRender).toHaveBeenCalledTimes(1)
    expect(onStaticRender).toHaveBeenCalledTimes(1)
    expect(onOutsideRender).toHaveBeenCalledTimes(1)
  })
})
