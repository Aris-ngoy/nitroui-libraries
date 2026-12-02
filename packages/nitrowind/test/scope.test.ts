import { describe, expect, mock, test } from 'bun:test'
import { configure, getNitroWind, setTheme, tw } from '../src/core'
import { useResolvedClasses, type UseSyncStore } from '../src/hooks'
import { validateScopedTheme, type NitroWindScopeValue } from '../src/scope'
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
    expect(useResolvedClasses('bg-white dark:bg-black light:bg-zinc-100', fakeUseStore, () => premiumScope).style).toEqual({
      background: 0x000000ff,
    })
    // Scoped elements do not subscribe to the global theme store.
    expect(recordedSubscribes).not.toContain(getNitroWind().store.subscribeTheme)

    // Nested / inner ocean scope (light scheme): ocean: wins and light: matches.
    expect(useResolvedClasses(className, fakeUseStore, () => oceanScope).style).toEqual({ background: 0x009689ff })
    expect(useResolvedClasses('bg-white dark:bg-black light:bg-zinc-100', fakeUseStore, () => oceanScope).style).toEqual({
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
