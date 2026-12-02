import { describe, expect, mock, spyOn, test } from 'bun:test'
import pkg from '../package.json'
import {
  configure,
  createNitroWind,
  getCSSVariable,
  getTheme,
  setTheme,
  subscribeTheme,
  tw,
} from '../src/core'
import { useResolvedClasses, type UseSyncStore } from '../src/hooks'
import type {
  ColorScheme,
  NitroWindEnvironment,
  NitroWindNative,
  Platform,
  ThemePreference,
  ViewportSize,
} from '../src/types'
import { VERSION } from '../src/version'
import { createFakeNative } from './fakeNative'

interface FakeEnvironment extends NitroWindEnvironment {
  emitColorScheme(next: ColorScheme): void
  emitViewportSize(next: ViewportSize): void
  readonly getColorSchemeCalls: () => number
  readonly setColorSchemeCalls: (ColorScheme | 'auto')[]
  readonly getViewportSizeCalls: () => number
  readonly subscribeViewportCalls: () => number
}

function createFakeEnvironment(options: {
  platform?: Platform
  colorScheme?: ColorScheme
  viewport?: ViewportSize
  native?: NitroWindNative
} = {}): FakeEnvironment {
  let osScheme: ColorScheme = options.colorScheme ?? 'light'
  let forcedScheme: ColorScheme | undefined
  let viewport: ViewportSize | undefined = options.viewport
  let schemeReads = 0
  const setColorSchemeCalls: (ColorScheme | 'auto')[] = []
  let viewportReads = 0
  let viewportSubscriptions = 0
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
      viewportReads++
      return viewport
    },
    subscribeViewportSize(listener) {
      viewportSubscriptions++
      viewportListeners.add(listener)
      return () => {
        viewportListeners.delete(listener)
      }
    },
    native: options.native,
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
    getViewportSizeCalls: () => viewportReads,
    subscribeViewportCalls: () => viewportSubscriptions,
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

  test('a reduce-motion change notifies reduced-motion subscribers only', () => {
    const native = createFakeNative()
    const env = createFakeEnvironment({ colorScheme: 'light', viewport: { width: 390, height: 844 } })
    const nw = createNitroWind({ environment: env, native })
    const onTheme = mock()
    const onViewport = mock()
    const onMotion = mock()

    const unsubTheme = nw.store.subscribeTheme(onTheme)
    const unsubViewport = nw.store.subscribeViewport(onViewport)
    const unsubMotion = nw.store.subscribeReducedMotion(onMotion)

    // Store channel starts as "no preference" (false).
    expect(nw.store.getReducedMotion()).toBe(false)
    expect(native.listenerCount()).toBe(1)

    native.emitReducedMotion(true)
    expect(onMotion).toHaveBeenCalledTimes(1)
    expect(onTheme).toHaveBeenCalledTimes(0)
    expect(onViewport).toHaveBeenCalledTimes(0)
    expect(nw.store.getReducedMotion()).toBe(true)

    // Emitting the same value does not re-notify.
    native.emitReducedMotion(true)
    expect(onMotion).toHaveBeenCalledTimes(1)

    unsubMotion()
    expect(native.listenerCount()).toBe(0)
    native.emitReducedMotion(false)
    expect(onMotion).toHaveBeenCalledTimes(1)
    expect(nw.store.getReducedMotion()).toBe(false)

    unsubTheme()
    unsubViewport()
  })

  test('without a native package, reduced motion is always false and motion-reduce never matches', () => {
    const env = createFakeEnvironment({ platform: 'ios', colorScheme: 'light' })
    const nw = configure({ environment: env, unknownClasses: 'throw' })
    const onMotion = mock()

    const unsub = nw.store.subscribeReducedMotion(onMotion)
    expect(nw.store.getReducedMotion()).toBe(false)
    expect(tw('p-1 motion-safe:p-2 motion-reduce:p-4')).toEqual({ layout: { padding: 8 } })
    unsub()
  })

  test('configure warns in development when native package version does not match', () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => {})
    const env = createFakeEnvironment()

    // Matching version does not warn.
    configure({ environment: env, native: createFakeNative({ version: VERSION }) })
    expect(warn).toHaveBeenCalledTimes(0)

    // Mismatched version warns in development.
    configure({ environment: env, native: createFakeNative({ version: '9.9.9' }) })
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0]?.[0])).toContain('9.9.9')
    expect(String(warn.mock.calls[0]?.[0])).toContain(VERSION)

    // Suppressed when __DEV__ is false.
    const prevDev = (globalThis as { __DEV__?: boolean }).__DEV__
    ;(globalThis as { __DEV__?: boolean }).__DEV__ = false
    try {
      configure({ environment: env, native: createFakeNative({ version: '9.9.9' }) })
      expect(warn).toHaveBeenCalledTimes(1)
    } finally {
      ;(globalThis as { __DEV__?: boolean }).__DEV__ = prevDev
      warn.mockRestore()
    }
  })

  test('VERSION matches package.json version', () => {
    expect(VERSION).toBe(pkg.version)
  })

  test('viewport listener is registered lazily on first subscribe or tw() viewport read', () => {
    const env = createFakeEnvironment({ viewport: { width: 390, height: 844 } })
    configure({ environment: env, unknownClasses: 'throw' })

    expect(env.getViewportSizeCalls()).toBe(0)
    expect(env.subscribeViewportCalls()).toBe(0)

    // Non-viewport classes do not touch the viewport channel.
    expect(tw('p-4')).toEqual({ layout: { padding: 16 } })
    expect(env.getViewportSizeCalls()).toBe(0)
    expect(env.subscribeViewportCalls()).toBe(0)

    // First viewport read reads the frame and registers the size listener once.
    expect(tw('p-2 sm:p-4')).toEqual({ layout: { padding: 8 } })
    expect(env.getViewportSizeCalls()).toBe(1)
    expect(env.subscribeViewportCalls()).toBe(1)

    // Subsequent size updates flow through the registered listener without re-subscribing.
    env.emitViewportSize({ width: 700, height: 844 })
    expect(tw('p-2 sm:p-4')).toEqual({ layout: { padding: 16 } })
    expect(env.subscribeViewportCalls()).toBe(1)
  })

  test('a size change notifies an element only when its breakpoint bucket changes', () => {
    const env = createFakeEnvironment({ viewport: { width: 390, height: 844 } })
    configure({ environment: env, unknownClasses: 'throw' })

    const rerenders = mock()
    const cleanups: (() => void)[] = []
    const reactiveUseStore: UseSyncStore = (subscribe, getSnapshot) => {
      let last = getSnapshot()
      const unsub = subscribe(() => {
        const next = getSnapshot()
        if (!Object.is(last, next)) {
          last = next
          rerenders()
        }
      })
      cleanups.push(unsub)
      return last
    }

    expect(useResolvedClasses('p-2 sm:p-4 md:p-6', reactiveUseStore).layout).toEqual({ padding: 8 })

    // Same bucket (below sm): no notification.
    env.emitViewportSize({ width: 600, height: 844 })
    expect(rerenders).toHaveBeenCalledTimes(0)

    // Crosses sm (640): notifies once.
    env.emitViewportSize({ width: 640, height: 844 })
    expect(rerenders).toHaveBeenCalledTimes(1)

    // Same bucket ([sm, md)): no notification.
    env.emitViewportSize({ width: 720, height: 900 })
    expect(rerenders).toHaveBeenCalledTimes(1)

    // Crosses md (768): notifies again.
    env.emitViewportSize({ width: 768, height: 900 })
    expect(rerenders).toHaveBeenCalledTimes(2)

    // Height-only change stays in the same bucket: no notification.
    env.emitViewportSize({ width: 768, height: 1024 })
    expect(rerenders).toHaveBeenCalledTimes(2)

    for (const unsub of cleanups) unsub()
  })

  test('a size change that flips orientation notifies only elements that test it', () => {
    const env = createFakeEnvironment({ viewport: { width: 400, height: 500 } })
    configure({ environment: env, unknownClasses: 'throw' })

    const cleanups: (() => void)[] = []
    const createReactiveHook = (onRerender: () => void): UseSyncStore => {
      return (subscribe, getSnapshot) => {
        let last = getSnapshot()
        const unsub = subscribe(() => {
          const next = getSnapshot()
          if (!Object.is(last, next)) {
            last = next
            onRerender()
          }
        })
        cleanups.push(unsub)
        return last
      }
    }

    const staticRerenders = mock()
    const breakpointRerenders = mock()
    const orientationRerenders = mock()

    expect(useResolvedClasses('p-2', createReactiveHook(staticRerenders)).layout).toEqual({ padding: 8 })
    expect(useResolvedClasses('p-2 md:p-6', createReactiveHook(breakpointRerenders)).layout).toEqual({ padding: 8 })
    expect(
      useResolvedClasses('p-1 portrait:p-4 landscape:p-8', createReactiveHook(orientationRerenders)).layout,
    ).toEqual({ padding: 16 })

    // Resizing within portrait (including to a square) notifies nobody.
    env.emitViewportSize({ width: 400, height: 400 })
    expect(staticRerenders).toHaveBeenCalledTimes(0)
    expect(breakpointRerenders).toHaveBeenCalledTimes(0)
    expect(orientationRerenders).toHaveBeenCalledTimes(0)

    // Flipping from portrait/square to landscape while staying below md (768) notifies ONLY the orientation element.
    env.emitViewportSize({ width: 500, height: 400 })
    expect(staticRerenders).toHaveBeenCalledTimes(0)
    expect(breakpointRerenders).toHaveBeenCalledTimes(0)
    expect(orientationRerenders).toHaveBeenCalledTimes(1)

    // Resizing within landscape (still below md) notifies nobody.
    env.emitViewportSize({ width: 600, height: 350 })
    expect(staticRerenders).toHaveBeenCalledTimes(0)
    expect(breakpointRerenders).toHaveBeenCalledTimes(0)
    expect(orientationRerenders).toHaveBeenCalledTimes(1)

    // Flipping back to portrait notifies ONLY the orientation element.
    env.emitViewportSize({ width: 350, height: 600 })
    expect(staticRerenders).toHaveBeenCalledTimes(0)
    expect(breakpointRerenders).toHaveBeenCalledTimes(0)
    expect(orientationRerenders).toHaveBeenCalledTimes(2)

    for (const unsub of cleanups) unsub()
  })
})

describe('createFakeNative', () => {
  test('records capture and finish calls with test-controlled settling', async () => {
    const native = createFakeNative({ version: '0.1.0' })
    expect(native.version).toBe('0.1.0')

    const capturePromise = native.captureCover!({ style: 'fade', duration: 300 })
    expect(native.captureCalls.length).toBe(1)
    expect(native.captureCalls[0]!.options).toEqual({ style: 'fade', duration: 300 })

    native.captureCalls[0]!.resolve(true)
    expect(await capturePromise).toBe(true)

    const finishPromise = native.finishCover!()
    expect(native.finishCalls.length).toBe(1)
    native.finishCalls[0]!.resolve(undefined)
    await finishPromise

    native.cancelCover!()
    expect(native.cancelCalls()).toBe(1)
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

  test('reads reduced motion from the configured native package', () => {
    const native = createFakeNative()
    const env = createFakeEnvironment({ platform: 'ios', colorScheme: 'light' })
    configure({ environment: env, native, unknownClasses: 'throw' })

    expect(tw('p-1 motion-safe:p-2 motion-reduce:p-4')).toEqual({ layout: { padding: 8 } })

    native.emitReducedMotion(true)
    expect(tw('p-1 motion-safe:p-2 motion-reduce:p-4')).toEqual({ layout: { padding: 16 } })
  })

  test('treats all viewport variants as false when there is no root view', () => {
    const env = createFakeEnvironment({ viewport: undefined })
    configure({ environment: env, unknownClasses: 'throw' })

    expect(tw('p-1 sm:p-4 max-2xl:p-8 min-[0px]:p-6 portrait:p-2 landscape:p-3')).toEqual({ layout: { padding: 4 } })
  })

  test('reads orientation from the configured viewport lazily via tw()', () => {
    const env = createFakeEnvironment({ viewport: { width: 390, height: 844 } })
    configure({ environment: env, unknownClasses: 'throw' })

    expect(env.getViewportSizeCalls()).toBe(0)
    expect(env.subscribeViewportCalls()).toBe(0)

    expect(tw('p-1 portrait:p-4 landscape:p-8')).toEqual({ layout: { padding: 16 } })
    expect(env.getViewportSizeCalls()).toBe(1)
    expect(env.subscribeViewportCalls()).toBe(1)

    env.emitViewportSize({ width: 844, height: 390 })
    expect(tw('p-1 portrait:p-4 landscape:p-8')).toEqual({ layout: { padding: 32 } })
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

  test('switching themes re-resolves tw() and getCSSVariable() for theme-specific variables', async () => {
    const env = createFakeEnvironment({ platform: 'ios', colorScheme: 'light' })
    configure({
      environment: env,
      unknownClasses: 'throw',
      variables: {
        '--brand': '#4f46e5',
        '--accent': 'var(--brand)',
      },
      themes: {
        dark: { colorScheme: 'dark', variables: { '--brand': '#818cf8' } },
        premium: { colorScheme: 'dark', variables: { '--brand': '#f59e0b' } },
      },
    })

    expect(getCSSVariable('--brand')).toBe('#4f46e5')
    expect(getCSSVariable('--accent')).toBe('#4f46e5')
    expect(tw('bg-(--brand)').style).toEqual({ background: 0x4f46e5ff })

    await setTheme('premium' as ThemePreference)
    expect(getCSSVariable('--brand')).toBe('#f59e0b')
    expect(getCSSVariable('--accent')).toBe('#f59e0b')
    expect(tw('bg-(--brand)').style).toEqual({ background: 0xf59e0bff })

    await setTheme('dark')
    expect(getCSSVariable('--brand')).toBe('#818cf8')
    expect(tw('bg-(--brand)/50').style).toEqual({ background: 0x818cf880 })
  })
})
