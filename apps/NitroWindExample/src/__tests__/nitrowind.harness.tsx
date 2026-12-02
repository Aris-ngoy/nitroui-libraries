/** @jsxImportSource nitrowind */
import { Profiler } from 'react'
import { afterEach, describe, expect, fn, it, render, waitFor } from 'nitro-ui-harness'
import { Appearance, View, type ViewRef } from 'nitro-ui-renderer'
import {
  configure,
  ScopedTheme,
  setTheme,
  tw,
  updateCSSVariables,
  useCSSVariable,
  useTw,
  type ResolvedClasses,
} from 'nitrowind'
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
