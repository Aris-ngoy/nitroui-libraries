import { describe, expect, mock, test } from 'bun:test'
import { configure, createNitroWind, getTheme, setTheme, subscribeTheme, tw } from '../src/core'
import type { ColorScheme, NitroWindEnvironment, Platform, ThemePreference, ViewportSize } from '../src/types'

interface FakeEnvironment extends NitroWindEnvironment {
  emitColorScheme(next: ColorScheme): void
  emitViewportSize(next: ViewportSize): void
  readonly getColorSchemeCalls: () => number
  readonly setColorSchemeCalls: (ColorScheme | 'auto')[]
}

function createFakeEnvironment(options: {
  platform?: Platform
  colorScheme?: ColorScheme
  viewport?: ViewportSize
} = {}): FakeEnvironment {
  let osScheme: ColorScheme = options.colorScheme ?? 'light'
  let forcedScheme: ColorScheme | undefined
  let viewport: ViewportSize | undefined = options.viewport
  let schemeReads = 0
  const setColorSchemeCalls: (ColorScheme | 'auto')[] = []
  const schemeListeners = new Set<(next: ColorScheme) => void>()
  const viewportListeners = new Set<(next: ViewportSize) => void>()

  return {
    platform: options.platform ?? 'ios',
    getColorScheme() {
      schemeReads++
      return forcedScheme ?? osScheme
    },
    setColorScheme(next) {
      setColorSchemeCalls.push(next)
      forcedScheme = next === 'auto' ? undefined : next
    },
    subscribeColorScheme(listener) {
      schemeListeners.add(listener)
      return () => {
        schemeListeners.delete(listener)
      }
    },
    getViewportSize() {
      return viewport
    },
    subscribeViewportSize(listener) {
      viewportListeners.add(listener)
      return () => {
        viewportListeners.delete(listener)
      }
    },
    native: undefined,
    emitColorScheme(next) {
      osScheme = next
      for (const listener of [...schemeListeners]) listener(next)
    },
    emitViewportSize(next) {
      viewport = next
      for (const listener of [...viewportListeners]) listener(next)
    },
    getColorSchemeCalls: () => schemeReads,
    setColorSchemeCalls,
  }
}

describe('store', () => {
  test('a scheme change notifies theme-channel subscribers only', () => {
    const env = createFakeEnvironment({ colorScheme: 'light' })
    const nw = createNitroWind({ environment: env })
    const onTheme = mock()
    const onViewport = mock()

    const unsubTheme = nw.store.subscribeTheme(onTheme)
    const unsubViewport = nw.store.subscribeViewport(onViewport)

    expect(nw.store.getColorScheme()).toBe('light')

    env.emitColorScheme('dark')
    expect(onTheme).toHaveBeenCalledTimes(1)
    expect(onViewport).toHaveBeenCalledTimes(0)
    expect(nw.store.getColorScheme()).toBe('dark')

    // Emitting the same scheme does not re-notify.
    env.emitColorScheme('dark')
    expect(onTheme).toHaveBeenCalledTimes(1)

    unsubTheme()
    env.emitColorScheme('light')
    expect(onTheme).toHaveBeenCalledTimes(1)
    expect(nw.store.getColorScheme()).toBe('light')

    unsubViewport()
  })

  test('a viewport change notifies viewport-channel subscribers only', () => {
    const env = createFakeEnvironment({ viewport: { width: 390, height: 844 } })
    const nw = createNitroWind({ environment: env })
    const onTheme = mock()
    const onViewport = mock()

    const unsubTheme = nw.store.subscribeTheme(onTheme)
    const unsubViewport = nw.store.subscribeViewport(onViewport)

    expect(nw.store.getViewportSize()).toEqual({ width: 390, height: 844 })

    env.emitViewportSize({ width: 768, height: 1024 })
    expect(onViewport).toHaveBeenCalledTimes(1)
    expect(onTheme).toHaveBeenCalledTimes(0)
    expect(nw.store.getViewportSize()).toEqual({ width: 768, height: 1024 })

    unsubTheme()
    unsubViewport()
  })
})

describe('tw()', () => {
  test('reads the current scheme and platform from the configured store', () => {
    const env = createFakeEnvironment({ platform: 'android', colorScheme: 'light' })
    configure({ environment: env, unknownClasses: 'throw' })

    expect(tw('p-4')).toEqual({ layout: { padding: 16 } })
    expect(env.getColorSchemeCalls()).toBe(0)

    expect(tw('bg-white dark:bg-black ios:p-2 android:p-4')).toEqual({
      layout: { padding: 16 },
      style: { background: 0xffffffff },
    })

    env.emitColorScheme('dark')
    expect(tw('bg-white dark:bg-black ios:p-2 android:p-4')).toEqual({
      layout: { padding: 16 },
      style: { background: 0x000000ff },
    })
  })
})

describe('named theme store & setTheme', () => {
  test('setTheme updates store immediately, calls environment.setColorScheme, and notifies theme channel', async () => {
    const env = createFakeEnvironment({ colorScheme: 'light' })
    const nw = createNitroWind({
      environment: env,
      themes: {
        premium: { colorScheme: 'dark' },
        ocean: { colorScheme: 'light' },
      },
    })
    const onTheme = mock()
    const onViewport = mock()
    const onPublic = mock()

    const unsubStore = nw.store.subscribeTheme(onTheme)
    const unsubViewport = nw.store.subscribeViewport(onViewport)
    const unsubPublic = nw.subscribeTheme(onPublic)

    expect(nw.getTheme()).toEqual({ theme: 'light', colorScheme: 'light', preference: 'system' })
    // Referential stability for useSyncExternalStore.
    expect(nw.getTheme()).toBe(nw.getTheme())

    const promise = nw.setTheme('premium' as ThemePreference)
    // Immediate store update before awaiting.
    expect(nw.getTheme()).toEqual({ theme: 'premium', colorScheme: 'dark', preference: 'premium' })
    expect(nw.store.getColorScheme()).toBe('dark')
    expect(env.setColorSchemeCalls).toEqual(['dark'])
    expect(onTheme).toHaveBeenCalledTimes(1)
    expect(onViewport).toHaveBeenCalledTimes(0)
    expect(onPublic).toHaveBeenCalledTimes(1)
    expect(onPublic).toHaveBeenLastCalledWith({ theme: 'premium', colorScheme: 'dark', preference: 'premium' })
    await promise

    // Under a named theme, OS appearance changes are ignored.
    env.emitColorScheme('light')
    expect(nw.getTheme()).toEqual({ theme: 'premium', colorScheme: 'dark', preference: 'premium' })
    expect(onTheme).toHaveBeenCalledTimes(1)
    expect(onPublic).toHaveBeenCalledTimes(1)

    // Switching to another named theme updates scheme and notifies.
    await nw.setTheme('ocean' as ThemePreference)
    expect(nw.getTheme()).toEqual({ theme: 'ocean', colorScheme: 'light', preference: 'ocean' })
    expect(env.setColorSchemeCalls).toEqual(['dark', 'light'])
    expect(onTheme).toHaveBeenCalledTimes(2)

    // Switching back to system calls setColorScheme('auto') and follows OS appearance changes.
    await nw.setTheme('system')
    expect(env.setColorSchemeCalls).toEqual(['dark', 'light', 'auto'])
    expect(nw.getTheme()).toEqual({ theme: 'light', colorScheme: 'light', preference: 'system' })
    expect(onTheme).toHaveBeenCalledTimes(3)

    env.emitColorScheme('dark')
    expect(nw.getTheme()).toEqual({ theme: 'dark', colorScheme: 'dark', preference: 'system' })
    expect(onTheme).toHaveBeenCalledTimes(4)

    unsubStore()
    unsubViewport()
    unsubPublic()
  })

  test('initialTheme sets the starting theme and syncs native color scheme', () => {
    const env = createFakeEnvironment({ colorScheme: 'light' })
    const nw = createNitroWind({
      environment: env,
      themes: { premium: { colorScheme: 'dark' } },
      initialTheme: 'premium' as ThemePreference,
    })
    expect(nw.getTheme()).toEqual({ theme: 'premium', colorScheme: 'dark', preference: 'premium' })
    expect(env.setColorSchemeCalls).toEqual(['dark'])

    env.emitColorScheme('light')
    expect(nw.getTheme()).toEqual({ theme: 'premium', colorScheme: 'dark', preference: 'premium' })
  })

  test('setTheme throws for an unregistered theme without mutating state', () => {
    const env = createFakeEnvironment({ colorScheme: 'light' })
    const nw = createNitroWind({ environment: env })
    const onTheme = mock()
    const unsub = nw.subscribeTheme(onTheme)

    expect(() => nw.setTheme('nonexistent' as ThemePreference)).toThrow('Unregistered theme "nonexistent"')
    expect(nw.getTheme()).toEqual({ theme: 'light', colorScheme: 'light', preference: 'system' })
    expect(env.setColorSchemeCalls).toEqual([])
    expect(onTheme).toHaveBeenCalledTimes(0)
    unsub()
  })

  test('module-level setTheme, getTheme, subscribeTheme and tw() work against the configured instance', async () => {
    const env = createFakeEnvironment({ platform: 'ios', colorScheme: 'light' })
    configure({
      environment: env,
      unknownClasses: 'throw',
      themes: {
        premium: { colorScheme: 'dark' },
        ocean: { colorScheme: 'light' },
      },
    })
    const seen: unknown[] = []
    const unsub = subscribeTheme((state) => seen.push(state))

    expect(getTheme()).toEqual({ theme: 'light', colorScheme: 'light', preference: 'system' })
    await setTheme('premium' as ThemePreference)
    expect(getTheme()).toEqual({ theme: 'premium', colorScheme: 'dark', preference: 'premium' })
    expect(seen).toEqual([{ theme: 'premium', colorScheme: 'dark', preference: 'premium' }])
    expect(tw('bg-white dark:bg-zinc-900 premium:bg-amber-500').style).toEqual({ background: 0xfe9a00ff })

    unsub()
  })
})
