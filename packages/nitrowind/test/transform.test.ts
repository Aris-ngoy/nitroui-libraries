import { describe, expect, test } from 'bun:test'
import type { ReactElement } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'
import { configure, getNitroWind, setTheme, updateCSSVariables } from '../src/core'
import { useCSSVariableWithStore, useTheme } from '../src/hooks'
import { createVariableScope } from '../src/scope'
import { createElementTransform } from '../src/transform'
import type { ColorScheme, NitroWindEnvironment, ThemePreference, ViewportSize } from '../src/types'
import { createFakeNative } from './fakeNative'

let scheme: ColorScheme = 'light'
let viewport: ViewportSize | undefined = { width: 390, height: 844 }
const schemeListeners = new Set<(next: ColorScheme) => void>()
const viewportListeners = new Set<(next: ViewportSize) => void>()

const fakeEnvironment: NitroWindEnvironment = {
  platform: 'ios',
  getColorScheme: () => scheme,
  setColorScheme: (next) => {
    if (next !== 'auto') scheme = next
  },
  subscribeColorScheme: (listener) => {
    schemeListeners.add(listener)
    return () => schemeListeners.delete(listener)
  },
  getViewportSize: () => viewport,
  subscribeViewportSize: (listener) => {
    viewportListeners.add(listener)
    return () => viewportListeners.delete(listener)
  },
  native: undefined,
}

const fakeNative = createFakeNative()

configure({ unknownClasses: 'throw', environment: fakeEnvironment, native: fakeNative })

const recordedSubscribes: ((onStoreChange: () => void) => () => void)[] = []
const fakeUseStore = <T>(subscribe: (onStoreChange: () => void) => () => void, getSnapshot: () => T): T => {
  recordedSubscribes.push(subscribe)
  return getSnapshot()
}

const transform = createElementTransform(
  (type, props, isStatic) => (isStatic ? jsxs(type as never, props) : jsx(type as never, props)),
  fakeUseStore,
)

type Props = Record<string, unknown>

function renderElement(type: unknown, props: Props): ReactElement<Props> {
  return (type as (props: Props) => ReactElement<Props>)(props)
}

describe('element transform', () => {
  test('every host element with className renders through NitroWindContext and drops className', () => {
    const [staticType, staticProps] = transform('View', { className: 'p-4 bg-white ios:m-2 android:m-8' }, false)
    const [darkType] = transform('View', { className: 'p-4 bg-white dark:bg-black' }, false)
    expect(typeof staticType).toBe('function')
    expect((staticType as { name?: string }).name).toBe('NitroWindContext')
    expect(staticType).toBe(darkType)

    const rendered = renderElement(staticType, staticProps)
    expect(rendered.type).toBe('View')
    expect(rendered.props).toEqual({ layout: { padding: 16, margin: 8 }, style: { background: 0xffffffff } })
  })

  test('explicit props win over classes', () => {
    const [type, props] = transform(
      'View',
      { className: 'p-4 bg-white', layout: { padding: 2, flex: 1 }, style: { opacity: 0.5 } },
      false,
    )
    expect(renderElement(type, props).props).toEqual({
      layout: { padding: 2, flex: 1 },
      style: { background: 0xffffffff, opacity: 0.5 },
    })
  })

  test('typography props go on Text only', () => {
    const className = 'text-lg font-bold text-red-500 p-1'
    const [textType, textProps] = transform('Text', { className, children: 'Hi', fontWeight: 'medium' }, false)
    expect(renderElement(textType, textProps).props).toEqual({
      children: 'Hi',
      layout: { padding: 4 },
      fontSize: 18,
      lineHeight: 28,
      fontWeight: 'medium',
      color: 0xfb2c36ff,
    })
    const [viewType, viewProps] = transform('View', { className }, false)
    expect(renderElement(viewType, viewProps).props).toEqual({ layout: { padding: 4 } })
  })

  test('leaves components and elements without className alone', () => {
    const Custom = () => null
    const props = { className: 'p-4' }
    expect(transform(Custom, props, false)).toEqual([Custom, props])
    const plain = { layout: { flex: 1 } }
    expect(transform('View', plain, false)[1]).toBe(plain)
  })

  test('subscribes only when classes depend on color scheme and updates on scheme change', () => {
    const ref = () => {}
    recordedSubscribes.length = 0

    const [staticType, staticProps] = transform('View', { className: 'bg-white' }, false)
    renderElement(staticType, staticProps)
    expect(recordedSubscribes.length).toBe(5)
    expect(recordedSubscribes).not.toContain(getNitroWind().store.subscribeTheme)
    expect(recordedSubscribes).not.toContain(getNitroWind().store.subscribeReducedMotion)
    expect(recordedSubscribes).not.toContain(getNitroWind().store.subscribeViewport)

    recordedSubscribes.length = 0
    const [darkType, darkProps] = transform('View', { className: 'bg-white dark:bg-black', ref, children: [] }, true)
    scheme = 'light'
    const light = renderElement(darkType, darkProps)
    expect(recordedSubscribes.length).toBe(5)
    expect(recordedSubscribes).toContain(getNitroWind().store.subscribeTheme)
    expect(recordedSubscribes).not.toContain(getNitroWind().store.subscribeReducedMotion)
    expect(recordedSubscribes).not.toContain(getNitroWind().store.subscribeViewport)
    expect(light.type).toBe('View')
    expect(light.props).toEqual({ style: { background: 0xffffffff }, children: [], ref })

    scheme = 'dark'
    const dark = renderElement(darkType, darkProps)
    expect(dark.props.style).toEqual({ background: 0x000000ff })
    // React 19 passes ref through as a prop, so it reaches the host view.
    expect(dark.props.ref).toBe(ref)
    expect(dark.props.className).toBeUndefined()
  })

  test('subscribes when classes use a named theme variant and updates via setTheme and useTheme', async () => {
    configure({
      unknownClasses: 'throw',
      environment: fakeEnvironment,
      native: fakeNative,
      themes: {
        premium: { colorScheme: 'dark' },
        ocean: { colorScheme: 'light' },
      },
    })
    scheme = 'light'
    recordedSubscribes.length = 0

    const [themeType, themeProps] = transform('View', { className: 'bg-white premium:bg-amber-500' }, false)
    const initial = renderElement(themeType, themeProps)
    expect(recordedSubscribes).toContain(getNitroWind().store.subscribeTheme)
    expect(recordedSubscribes).not.toContain(getNitroWind().store.subscribeReducedMotion)
    expect(recordedSubscribes).not.toContain(getNitroWind().store.subscribeViewport)
    expect(initial.props.style).toEqual({ background: 0xffffffff })
    expect(useTheme(fakeUseStore)).toEqual({ theme: 'light', colorScheme: 'light', preference: 'system' })

    await setTheme('premium' as ThemePreference)
    const premium = renderElement(themeType, themeProps)
    expect(premium.props.style).toEqual({ background: 0xfe9a00ff })
    expect(useTheme(fakeUseStore)).toEqual({ theme: 'premium', colorScheme: 'dark', preference: 'premium' })
  })

  test('subscribes only when classes depend on reduced motion and updates on motion change', () => {
    recordedSubscribes.length = 0
    fakeNative.setReducedMotion(false)

    const [motionType, motionProps] = transform('View', { className: 'p-1 motion-safe:p-2 motion-reduce:p-4' }, false)
    const safe = renderElement(motionType, motionProps)
    expect(recordedSubscribes).not.toContain(getNitroWind().store.subscribeTheme)
    expect(recordedSubscribes).toContain(getNitroWind().store.subscribeReducedMotion)
    expect(recordedSubscribes).not.toContain(getNitroWind().store.subscribeViewport)
    expect(safe.props).toEqual({ layout: { padding: 8 } })

    fakeNative.setReducedMotion(true)
    const reduced = renderElement(motionType, motionProps)
    expect(reduced.props).toEqual({ layout: { padding: 16 } })

    fakeNative.setReducedMotion(false)
  })

  test('subscribes to viewport only when classes use breakpoints and updates across buckets', () => {
    recordedSubscribes.length = 0
    viewport = { width: 390, height: 844 }
    for (const listener of viewportListeners) listener(viewport)

    const [bpType, bpProps] = transform('View', { className: 'p-2 sm:p-6' }, false)
    const narrow = renderElement(bpType, bpProps)
    expect(recordedSubscribes.length).toBe(5)
    expect(recordedSubscribes).not.toContain(getNitroWind().store.subscribeTheme)
    expect(recordedSubscribes).not.toContain(getNitroWind().store.subscribeReducedMotion)
    expect(recordedSubscribes).toContain(getNitroWind().store.subscribeViewport)
    expect(narrow.props.layout).toEqual({ padding: 8 })

    viewport = { width: 700, height: 844 }
    for (const listener of viewportListeners) listener(viewport)
    const wide = renderElement(bpType, bpProps)
    expect(wide.props.layout).toEqual({ padding: 24 })
  })

  test('subscribes to theme channel and re-resolves when classes read theme-specific CSS variables', async () => {
    configure({
      environment: fakeEnvironment,
      native: fakeNative,
      unknownClasses: 'throw',
      variables: {
        '--brand': '#4f46e5',
        '--alpha': 0.5,
      },
      themes: {
        premium: { colorScheme: 'dark', variables: { '--brand': '#f59e0b' } },
        ocean: { colorScheme: 'light', variables: { '--brand': '#0d9488' } },
      },
    })
    scheme = 'light'
    recordedSubscribes.length = 0

    const [varType, varProps] = transform('View', { className: 'bg-(--brand)/(--alpha)' }, false)
    const initial = renderElement(varType, varProps)
    expect(recordedSubscribes).toContain(getNitroWind().store.subscribeTheme)
    expect(initial.props.style).toEqual({ background: 0x4f46e580 })

    await setTheme('premium' as ThemePreference)
    const premium = renderElement(varType, varProps)
    expect(premium.props.style).toEqual({ background: 0xf59e0b80 })

    await setTheme('ocean' as ThemePreference)
    const ocean = renderElement(varType, varProps)
    expect(ocean.props.style).toEqual({ background: 0x0d948880 })
  })

  test('resolves against scoped theme without subscribing to the global theme store', async () => {
    configure({
      unknownClasses: 'throw',
      environment: fakeEnvironment,
      native: fakeNative,
      themes: {
        premium: { colorScheme: 'dark' },
        ocean: { colorScheme: 'light' },
      },
    })
    await setTheme('light')
    recordedSubscribes.length = 0

    const scopedTransform = createElementTransform(
      (type, props, isStatic) => (isStatic ? jsxs(type as never, props) : jsx(type as never, props)),
      fakeUseStore,
      () => ({ theme: 'premium' as never, colorScheme: 'dark' }),
    )

    const [scopedType, scopedProps] = scopedTransform(
      'View',
      { className: 'bg-white dark:bg-zinc-900 premium:bg-amber-500' },
      false,
    )
    const scopedView = renderElement(scopedType, scopedProps)
    expect(scopedView.props.style).toEqual({ background: 0xfe9a00ff })
    expect(recordedSubscribes).not.toContain(getNitroWind().store.subscribeTheme)

    const [siblingType, siblingProps] = transform(
      'View',
      { className: 'bg-white dark:bg-zinc-900 premium:bg-amber-500' },
      false,
    )
    const siblingView = renderElement(siblingType, siblingProps)
    expect(siblingView.props.style).toEqual({ background: 0xffffffff })
    expect(recordedSubscribes).toContain(getNitroWind().store.subscribeTheme)
  })

  test('resolves per-theme CSS variables against scoped theme without subscribing to the global store', async () => {
    configure({
      unknownClasses: 'throw',
      environment: fakeEnvironment,
      native: fakeNative,
      variables: {
        '--brand': '#4f46e5',
        '--alpha': 0.5,
      },
      themes: {
        premium: { colorScheme: 'dark', variables: { '--brand': '#f59e0b' } },
        ocean: { colorScheme: 'light', variables: { '--brand': '#0d9488' } },
      },
    })
    await setTheme('light')
    recordedSubscribes.length = 0

    const scopedTransform = createElementTransform(
      (type, props, isStatic) => (isStatic ? jsxs(type as never, props) : jsx(type as never, props)),
      fakeUseStore,
      () => ({ theme: 'premium' as never, colorScheme: 'dark' }),
    )

    const [scopedType, scopedProps] = scopedTransform('View', { className: 'bg-(--brand)/(--alpha)' }, false)
    const scopedView = renderElement(scopedType, scopedProps)
    expect(scopedView.props.style).toEqual({ background: 0xf59e0b80 })
    expect(recordedSubscribes).not.toContain(getNitroWind().store.subscribeTheme)

    const [globalType, globalProps] = transform('View', { className: 'bg-(--brand)/(--alpha)' }, false)
    const globalView = renderElement(globalType, globalProps)
    expect(globalView.props.style).toEqual({ background: 0x4f46e580 })
    expect(recordedSubscribes).toContain(getNitroWind().store.subscribeTheme)
  })

  test('subscribes to viewport when classes use orientation and updates on rotation', () => {
    recordedSubscribes.length = 0
    viewport = { width: 390, height: 844 }
    for (const listener of viewportListeners) listener(viewport)

    const [orientType, orientProps] = transform('View', { className: 'p-1 portrait:p-4 landscape:p-8' }, false)
    const portraitView = renderElement(orientType, orientProps)
    expect(recordedSubscribes.length).toBe(5)
    expect(recordedSubscribes).not.toContain(getNitroWind().store.subscribeTheme)
    expect(recordedSubscribes).not.toContain(getNitroWind().store.subscribeReducedMotion)
    expect(recordedSubscribes).toContain(getNitroWind().store.subscribeViewport)
    expect(portraitView.props.layout).toEqual({ padding: 16 })

    viewport = { width: 844, height: 390 }
    for (const listener of viewportListeners) listener(viewport)
    const landscapeView = renderElement(orientType, orientProps)
    expect(landscapeView.props.layout).toEqual({ padding: 32 })
  })

  test('subscribes to variables channel for token classes and updates on updateCSSVariables', async () => {
    configure({
      unknownClasses: 'ignore',
      environment: fakeEnvironment,
      native: fakeNative,
      variables: {
        '--color-primary': '#4f46e5',
        '--radius-card': '12px',
      },
      themes: {
        premium: { colorScheme: 'dark', variables: { '--color-primary': '#f59e0b' } },
      },
    })
    await setTheme('light')
    recordedSubscribes.length = 0

    const [type, props] = transform('View', { className: 'bg-primary rounded-card' }, false)
    const first = renderElement(type, props)
    expect(first.props.style).toEqual({ background: 0x4f46e5ff, cornerRadius: 12 })
    expect(recordedSubscribes.length).toBe(5)

    // The 4th subscribe is the variables channel subscriber; attach a listener to verify it fires
    let notified = 0
    const unsub = recordedSubscribes[3]!(() => notified++)
    updateCSSVariables({ '--color-primary': '#ef4444' })
    expect(notified).toBe(1)

    const updated = renderElement(type, props)
    expect(updated.props.style).toEqual({ background: 0xef4444ff, cornerRadius: 12 })
    unsub()

    // useCSSVariableWithStore reads single and multiple variables, updates on change, and respects scope
    recordedSubscribes.length = 0
    expect(useCSSVariableWithStore('--color-primary', fakeUseStore)).toBe('#ef4444')
    expect(useCSSVariableWithStore(['--color-primary', '--radius-card'], fakeUseStore)).toEqual(['#ef4444', '12px'])
    expect(
      useCSSVariableWithStore(
        '--color-primary',
        fakeUseStore,
        () => ({ theme: 'premium' as never, colorScheme: 'dark' }),
      ),
    ).toBe('#f59e0b')
  })

  test('resolves scoped variables in NitroWindContext and subscribes only when classes read variables', async () => {
    configure({
      unknownClasses: 'throw',
      environment: fakeEnvironment,
      native: fakeNative,
      variables: {
        '--brand': '#4f46e5',
        '--surface': '#ffffff',
      },
    })
    await setTheme('light')

    const scopedVars = createVariableScope(undefined, { '--brand': '#e11d48' })
    const scopedTransform = createElementTransform(
      (type, props, isStatic) => (isStatic ? jsxs(type as never, props) : jsx(type as never, props)),
      fakeUseStore,
      () => ({ variables: scopedVars }),
    )

    recordedSubscribes.length = 0
    const [varType, varProps] = scopedTransform('View', { className: 'bg-(--brand)' }, false)
    const first = renderElement(varType, varProps)
    expect(first.props.style).toEqual({ background: 0xe11d48ff })
    expect(recordedSubscribes.length).toBe(5)
    expect(recordedSubscribes).toContain(scopedVars.subscribe)

    // Static element inside the same variable scope does not subscribe to scopedVars
    recordedSubscribes.length = 0
    const [staticType, staticProps] = scopedTransform('View', { className: 'bg-white p-4' }, false)
    renderElement(staticType, staticProps)
    expect(recordedSubscribes.length).toBe(5)
    expect(recordedSubscribes).not.toContain(scopedVars.subscribe)

    // Updating the scoped variable source notifies subscribers and re-resolves
    let notified = 0
    const unsub = scopedVars.subscribe(() => notified++)
    scopedVars.setOwn({ '--brand': '#10b981' })
    scopedVars.commit()
    expect(notified).toBe(1)
    expect(renderElement(varType, varProps).props.style).toEqual({ background: 0x10b981ff })
    unsub()
  })
})
