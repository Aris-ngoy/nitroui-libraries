import { describe, expect, mock, test } from 'bun:test'
import { configure, getCSSVariable, getNitroWind, setTheme, tw } from '../src/core'
import { type UseSyncStore, useCSSVariableWithStore, useResolvedClasses } from '../src/hooks'
import {
  createThemeBoundaryScope,
  createVariableScope,
  type NitroWindScopeValue,
  validateScopedTheme,
} from '../src/scope'
import type { ColorScheme, NitroWindEnvironment, ThemeName, ThemePreference, ViewportSize } from '../src/types'
import { createFakeNative } from './fakeNative'

function createFakeEnvironment(initialScheme: ColorScheme = 'light') {
  let scheme: ColorScheme = initialScheme
  let viewport: ViewportSize | undefined = { width: 390, height: 844 }
  const setColorSchemeCalls: (ColorScheme | 'auto')[] = []
  const schemeListeners = new Set<(next: ColorScheme) => void>()
  const viewportListeners = new Set<(next: ViewportSize) => void>()

  const env: NitroWindEnvironment = {
    platform: 'ios',
    getColorScheme: () => scheme,
    setColorScheme: (next) => {
      setColorSchemeCalls.push(next)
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

  return {
    env,
    setColorSchemeCalls,
    setViewport(next: ViewportSize) {
      viewport = next
      for (const listener of viewportListeners) listener(next)
    },
  }
}

describe('ScopedTheme validation', () => {
  test('accepts built-in and registered custom themes without mutating store or native scheme', () => {
    const { env, setColorSchemeCalls } = createFakeEnvironment('light')
    const nw = configure({
      environment: env,
      unknownClasses: 'throw',
      themes: {
        premium: { colorScheme: 'dark' },
        ocean: { colorScheme: 'light' },
      },
    })
    const onTheme = mock()
    const unsub = nw.subscribeTheme(onTheme)

    expect(validateScopedTheme('light')).toEqual({ theme: 'light', colorScheme: 'light' })
    expect(validateScopedTheme('dark')).toEqual({ theme: 'dark', colorScheme: 'dark' })
    expect(validateScopedTheme('premium')).toEqual({ theme: 'premium' as ThemeName, colorScheme: 'dark' })
    expect(validateScopedTheme('ocean')).toEqual({ theme: 'ocean' as ThemeName, colorScheme: 'light' })

    expect(nw.getTheme()).toEqual({ theme: 'light', colorScheme: 'light', preference: 'system' })
    expect(setColorSchemeCalls).toEqual([])
    expect(onTheme).toHaveBeenCalledTimes(0)
    unsub()
  })

  test('rejects "system" and unregistered theme names', () => {
    const { env } = createFakeEnvironment('light')
    configure({
      environment: env,
      unknownClasses: 'throw',
      themes: {
        premium: { colorScheme: 'dark' },
      },
    })

    expect(() => validateScopedTheme('system')).toThrow('not "system"')
    expect(() => validateScopedTheme('nonexistent')).toThrow('Unregistered theme "nonexistent"')
    expect(() => validateScopedTheme('')).toThrow('Unregistered theme ""')
  })
})

describe('scoped class resolution', () => {
  test('resolves <name>: and dark:/light: against the scoped theme while tw() ignores the scope', async () => {
    const { env } = createFakeEnvironment('light')
    const native = createFakeNative()
    configure({
      environment: env,
      native,
      unknownClasses: 'throw',
      themes: {
        premium: { colorScheme: 'dark' },
        ocean: { colorScheme: 'light' },
      },
    })
    await setTheme('light')

    const recordedSubscribes: ((onStoreChange: () => void) => () => void)[] = []
    const fakeUseStore: UseSyncStore = (subscribe, getSnapshot) => {
      recordedSubscribes.push(subscribe)
      return getSnapshot()
    }

    const premiumScope: NitroWindScopeValue = validateScopedTheme('premium')
    const oceanScope: NitroWindScopeValue = validateScopedTheme('ocean')
    const className = 'bg-white dark:bg-zinc-900 light:bg-zinc-100 premium:bg-amber-500 ocean:bg-teal-600'

    // Inside premium scope (dark scheme): premium: wins and dark: matches.
    recordedSubscribes.length = 0
    expect(useResolvedClasses(className, fakeUseStore, () => premiumScope).style).toEqual({ background: 0xfe9a00ff })
    expect(
      useResolvedClasses('bg-white dark:bg-black light:bg-zinc-100', fakeUseStore, () => premiumScope).style,
    ).toEqual({
      background: 0x000000ff,
    })
    // Scoped elements do not subscribe to the global theme store.
    expect(recordedSubscribes).not.toContain(getNitroWind().store.subscribeTheme)

    // Nested / inner ocean scope (light scheme): ocean: wins and light: matches.
    expect(useResolvedClasses(className, fakeUseStore, () => oceanScope).style).toEqual({ background: 0x009689ff })
    expect(
      useResolvedClasses('bg-white dark:bg-black light:bg-zinc-100', fakeUseStore, () => oceanScope).style,
    ).toEqual({
      background: 0xf4f4f5ff,
    })

    // Outside any scope: resolves against the active global theme ('light') and subscribes to theme store.
    recordedSubscribes.length = 0
    expect(useResolvedClasses(className, fakeUseStore, () => null).style).toEqual({ background: 0xf4f4f5ff })
    expect(recordedSubscribes).toContain(getNitroWind().store.subscribeTheme)

    // tw() always reads the global store and does not see any scope.
    expect(tw(className).style).toEqual({ background: 0xf4f4f5ff })

    // Changing global theme updates unscoped resolution and tw(), not the scoped theme.
    await setTheme('dark')
    expect(useResolvedClasses(className, fakeUseStore, () => null).style).toEqual({ background: 0x18181bff })
    expect(tw(className).style).toEqual({ background: 0x18181bff })
    expect(useResolvedClasses(className, fakeUseStore, () => premiumScope).style).toEqual({ background: 0xfe9a00ff })
    expect(useResolvedClasses(className, fakeUseStore, () => oceanScope).style).toEqual({ background: 0x009689ff })
  })

  test('viewport and reduced-motion channels still work inside a scoped theme', async () => {
    const { env, setViewport } = createFakeEnvironment('light')
    const native = createFakeNative()
    configure({
      environment: env,
      native,
      unknownClasses: 'throw',
      themes: {
        premium: { colorScheme: 'dark' },
      },
    })
    await setTheme('light' as ThemePreference)

    const recordedSubscribes: ((onStoreChange: () => void) => () => void)[] = []
    const fakeUseStore: UseSyncStore = (subscribe, getSnapshot) => {
      recordedSubscribes.push(subscribe)
      return getSnapshot()
    }
    const premiumScope = validateScopedTheme('premium')

    const className = 'p-2 sm:p-6 motion-reduce:m-4 premium:bg-amber-500'
    expect(useResolvedClasses(className, fakeUseStore, () => premiumScope)).toEqual({
      layout: { padding: 8 },
      style: { background: 0xfe9a00ff },
    })
    expect(recordedSubscribes).not.toContain(getNitroWind().store.subscribeTheme)
    expect(recordedSubscribes).toContain(getNitroWind().store.subscribeViewport)
    expect(recordedSubscribes).toContain(getNitroWind().store.subscribeReducedMotion)

    setViewport({ width: 700, height: 844 })
    native.emitReducedMotion(true)
    expect(useResolvedClasses(className, fakeUseStore, () => premiumScope)).toEqual({
      layout: { padding: 24, margin: 16 },
      style: { background: 0xfe9a00ff },
    })
  })
})

describe('ScopedVariables', () => {
  test('a nested variable scope merges over its parent, and notifies only on a real change', () => {
    const outer = createVariableScope(undefined, { '--brand': '#e11d48', '--surface': '#fff1f2' })
    const inner = createVariableScope(outer, { '--brand': '#10b981' })

    expect(outer.getVariables()).toEqual({ '--brand': '#e11d48', '--surface': '#fff1f2' })
    expect(inner.getVariables()).toEqual({ '--brand': '#10b981', '--surface': '#fff1f2' })

    const onOuter = mock()
    const onInner = mock()
    const unsubOuter = outer.subscribe(onOuter)
    const unsubInner = inner.subscribe(onInner)

    outer.setOwn({ '--brand': '#e11d48', '--surface': '#fff1f2' })
    outer.commit()
    expect(onOuter).toHaveBeenCalledTimes(0)
    expect(onInner).toHaveBeenCalledTimes(0)

    outer.setOwn({ '--brand': '#e11d48', '--surface': '#ffe4e6' })
    outer.commit()
    expect(onOuter).toHaveBeenCalledTimes(1)
    expect(onInner).toHaveBeenCalledTimes(1)
    expect(inner.getVariables()).toEqual({ '--brand': '#10b981', '--surface': '#ffe4e6' })

    inner.setOwn({ '--brand': '#0ea5e9' })
    inner.commit()
    expect(onOuter).toHaveBeenCalledTimes(1)
    expect(onInner).toHaveBeenCalledTimes(2)
    expect(outer.getVariables()).toEqual({ '--brand': '#e11d48', '--surface': '#ffe4e6' })

    unsubInner()
    unsubOuter()
    outer.setOwn({ '--brand': '#000000' })
    outer.commit()
    expect(onOuter).toHaveBeenCalledTimes(1)
    expect(onInner).toHaveBeenCalledTimes(2)
  })

  test('new values reach a child on its first render, and mounted readers are notified at commit', () => {
    const { env } = createFakeEnvironment('light')
    configure({ environment: env, unknownClasses: 'throw', variables: { '--brand': '#4f46e5' } })

    // <ScopedVariables variables={{ '--brand': '#e11d48' }}> with one child already mounted.
    const scope = createVariableScope(undefined, { '--brand': '#e11d48' })
    const inScope = (): NitroWindScopeValue => ({ variables: scope })
    const firstRender: UseSyncStore = (_subscribe, getSnapshot) => getSnapshot()
    const notified = mock()
    const unsubscribe = scope.subscribe(notified)

    // The parent re-renders with new values, and a child mounts in the same render.
    scope.setOwn({ '--brand': '#10b981' })
    expect(useResolvedClasses('bg-(--brand)', firstRender, inScope)).toEqual({ style: { background: 0x10b981ff } })
    expect(useCSSVariableWithStore('--brand', firstRender, inScope)).toBe('#10b981')
    expect(notified).toHaveBeenCalledTimes(0)

    // The layout effect notifies the mounted child once; equal values don't notify again.
    scope.commit()
    expect(notified).toHaveBeenCalledTimes(1)
    scope.setOwn({ '--brand': '#10b981' })
    scope.commit()
    expect(notified).toHaveBeenCalledTimes(1)

    // A render that React throws away doesn't notify once the committed values come back.
    scope.setOwn({ '--brand': '#000000' })
    scope.setOwn({ '--brand': '#10b981' })
    scope.commit()
    expect(notified).toHaveBeenCalledTimes(1)
    unsubscribe()
  })

  test('useTw and useCSSVariable respect the variable scope, while tw() and getCSSVariable() do not', async () => {
    const { env } = createFakeEnvironment('light')
    configure({
      environment: env,
      unknownClasses: 'throw',
      variables: {
        '--brand': '#4f46e5',
        '--surface': '#ffffff',
        '--accent': 'var(--brand)',
        '--color-primary': '#4f46e5',
      },
      themes: {
        premium: { colorScheme: 'dark', variables: { '--brand': '#f59e0b', '--surface': '#1c1917' } },
      },
    })
    await setTheme('light')

    const recordedSubscribes: ((onStoreChange: () => void) => () => void)[] = []
    const fakeUseStore: UseSyncStore = (subscribe, getSnapshot) => {
      recordedSubscribes.push(subscribe)
      return getSnapshot()
    }

    const outer = createVariableScope(undefined, { '--brand': '#e11d48', '--color-primary': '#e11d48' })
    const inner = createVariableScope(outer, { '--brand': '#10b981' })
    // <ScopedTheme theme="premium"><ScopedVariables outer><ScopedVariables inner>…
    const premiumWithVars: NitroWindScopeValue = { ...validateScopedTheme('premium'), variables: inner }

    // --brand from the inner scope, --color-primary from the outer scope, --surface from premium.
    expect(
      useResolvedClasses('bg-(--brand) border-(--surface) text-primary', fakeUseStore, () => premiumWithVars),
    ).toEqual({
      style: { background: 0x10b981ff, borderColor: 0x1c1917ff },
      text: { color: 0xe11d48ff },
    })
    expect(recordedSubscribes).toContain(inner.getSubscriber('premium' as ThemeName))
    expect(recordedSubscribes).not.toContain(getNitroWind().store.subscribeTheme)

    // A class that reads no variable does not subscribe to the scope.
    recordedSubscribes.length = 0
    expect(useResolvedClasses('bg-white p-4', fakeUseStore, () => premiumWithVars)).toEqual({
      layout: { padding: 16 },
      style: { background: 0xffffffff },
    })
    expect(recordedSubscribes).not.toContain(inner.getSubscriber('premium' as ThemeName))

    recordedSubscribes.length = 0
    expect(useCSSVariableWithStore('--brand', fakeUseStore, () => premiumWithVars)).toBe('#10b981')
    expect(useCSSVariableWithStore('--accent', fakeUseStore, () => premiumWithVars)).toBe('#10b981')
    expect(useCSSVariableWithStore('--surface', fakeUseStore, () => premiumWithVars)).toBe('#1c1917')
    expect(
      useCSSVariableWithStore(['--brand', '--color-primary', '--surface'], fakeUseStore, () => premiumWithVars),
    ).toEqual(['#10b981', '#e11d48', '#1c1917'])
    expect(recordedSubscribes).toContain(inner.getSubscriber('premium' as ThemeName))

    // tw() and getCSSVariable() see no scope and stay on the active 'light' theme.
    expect(tw('bg-(--brand) text-primary')).toEqual({
      style: { background: 0x4f46e5ff },
      text: { color: 0x4f46e5ff },
    })
    expect(getCSSVariable('--brand')).toBe('#4f46e5')
    expect(getCSSVariable('--surface')).toBe('#ffffff')
  })

  test("changing a scope's variables changes the snapshot only for readers of the changed variables", async () => {
    const { env } = createFakeEnvironment('light')
    configure({
      environment: env,
      unknownClasses: 'throw',
      variables: { '--brand': '#4f46e5', '--surface': '#ffffff' },
    })
    await setTheme('light')

    const scope = createVariableScope(undefined, { '--brand': '#e11d48' })
    // Records every channel's getSnapshot so the test can re-read them after the scope changes,
    // the way React does when a subscriber is notified.
    const read = (className: string): (() => unknown[]) => {
      const getters: (() => unknown)[] = []
      const recordingUseStore: UseSyncStore = (_subscribe, getSnapshot) => {
        getters.push(getSnapshot)
        return getSnapshot()
      }
      useResolvedClasses(className, recordingUseStore, () => ({ variables: scope }))
      return () => getters.map((get) => get())
    }

    const brandReader = read('bg-(--brand)')
    const surfaceReader = read('bg-(--surface)')
    const brandBefore = brandReader()
    const surfaceBefore = surfaceReader()

    const notified = mock()
    const unsubscribe = scope.subscribe(notified)
    scope.setOwn({ '--brand': '#10b981' })
    scope.commit()
    expect(notified).toHaveBeenCalledTimes(1)

    expect(brandReader()).not.toEqual(brandBefore)
    expect(surfaceReader()).toEqual(surfaceBefore)
    unsubscribe()
  })

  test('createThemeBoundaryScope splits outer and inner layers for CSS-cascade precedence', async () => {
    const { env } = createFakeEnvironment('light')
    configure({
      environment: env,
      unknownClasses: 'throw',
      variables: { '--brand': '#4f46e5', '--surface': '#ffffff', '--ink': '#18181b' },
      themes: {
        premium: { colorScheme: 'dark', variables: { '--brand': '#f59e0b' } },
      },
    })
    await setTheme('light')

    const outer = createVariableScope(undefined, { '--brand': '#e11d48', '--surface': '#fff1f2' })
    const boundary = createThemeBoundaryScope(outer)
    const inner = createVariableScope(boundary, { '--ink': '#10b981' })
    const secondBoundary = createThemeBoundaryScope(inner)

    expect(outer.getLayers()).toEqual({ inner: { '--brand': '#e11d48', '--surface': '#fff1f2' } })
    expect(boundary.getLayers()).toEqual({ outer: { '--brand': '#e11d48', '--surface': '#fff1f2' } })
    expect(inner.getLayers()).toEqual({
      inner: { '--ink': '#10b981' },
      outer: { '--brand': '#e11d48', '--surface': '#fff1f2' },
    })
    expect(secondBoundary.getLayers()).toEqual({
      outer: { '--brand': '#e11d48', '--surface': '#fff1f2', '--ink': '#10b981' },
    })

    const fakeUseStore: UseSyncStore = (_subscribe, getSnapshot) => getSnapshot()
    const boundaryScope: NitroWindScopeValue = { ...validateScopedTheme('premium'), variables: boundary }
    const innerScope: NitroWindScopeValue = { ...validateScopedTheme('premium'), variables: inner }

    // Inside <ScopedVariables outer><ScopedTheme premium>: premium wins for --brand, outer inherits for --surface, shared for --ink.
    expect(useCSSVariableWithStore(['--brand', '--surface', '--ink'], fakeUseStore, () => boundaryScope)).toEqual([
      '#f59e0b',
      '#fff1f2',
      '#18181b',
    ])
    expect(useResolvedClasses('bg-(--brand) border-(--surface)', fakeUseStore, () => boundaryScope)).toEqual({
      style: { background: 0xf59e0bff, borderColor: 0xfff1f2ff },
    })

    // Inside <ScopedVariables outer><ScopedTheme premium><ScopedVariables inner>: inner wins for --ink.
    expect(useCSSVariableWithStore(['--brand', '--surface', '--ink'], fakeUseStore, () => innerScope)).toEqual([
      '#f59e0b',
      '#fff1f2',
      '#10b981',
    ])

    // Subscriptions through the boundary still receive updates from outer.
    const notified = mock()
    const unsub = boundary.subscribe(notified, 'premium' as ThemeName)
    outer.setOwn({ '--brand': '#e11d48', '--surface': '#ffe4e6' })
    outer.commit()
    expect(notified).toHaveBeenCalledTimes(1)
    expect(boundary.getLayers()).toEqual({ outer: { '--brand': '#e11d48', '--surface': '#ffe4e6' } })
    unsub()
  })
})
