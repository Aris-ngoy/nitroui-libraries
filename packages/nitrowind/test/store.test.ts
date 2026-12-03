import { describe, expect, mock, spyOn, test } from 'bun:test'
import pkg from '../package.json'
import { configure, createNitroWind, getCSSVariable, getTheme, setTheme, subscribeTheme, tw } from '../src/core'
import { type UseSyncStore, useResolvedClasses } from '../src/hooks'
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
  flushFrame(): void
  flushFrames(): void
  readonly pendingFrames: () => number
  readonly getColorSchemeCalls: () => number
  readonly setColorSchemeCalls: (ColorScheme | 'auto')[]
  readonly getViewportSizeCalls: () => number
  readonly subscribeViewportCalls: () => number
}

function createFakeEnvironment(
  options: {
    platform?: Platform
    colorScheme?: ColorScheme
    viewport?: ViewportSize
    native?: NitroWindNative
    transitionTimeoutMs?: number
  } = {},
): FakeEnvironment {
  let osScheme: ColorScheme = options.colorScheme ?? 'light'
  let forcedScheme: ColorScheme | undefined
  let viewport: ViewportSize | undefined = options.viewport
  let schemeReads = 0
  const setColorSchemeCalls: (ColorScheme | 'auto')[] = []
  let viewportReads = 0
  let viewportSubscriptions = 0
  const schemeListeners = new Set<(next: ColorScheme) => void>()
  const viewportListeners = new Set<(next: ViewportSize) => void>()
  const frameCallbacks = new Set<() => void>()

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
    scheduleFrame(callback) {
      frameCallbacks.add(callback)
      return () => {
        frameCallbacks.delete(callback)
      }
    },
    transitionTimeoutMs: options.transitionTimeoutMs,
    native: options.native,
    emitColorScheme(next) {
      osScheme = next
      for (const listener of [...schemeListeners]) listener(next)
    },
    emitViewportSize(next) {
      viewport = next
      for (const listener of [...viewportListeners]) listener(next)
    },
    flushFrame() {
      const current = [...frameCallbacks]
      frameCallbacks.clear()
      for (const cb of current) cb()
    },
    flushFrames() {
      while (frameCallbacks.size > 0) {
        const current = [...frameCallbacks]
        frameCallbacks.clear()
        for (const cb of current) cb()
      }
    },
    pendingFrames: () => frameCallbacks.size,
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

describe('animated theme transitions', () => {
  test('sync capture (iOS): captures before store update in the same call, waits for frame + scheme listener, then resolves', async () => {
    const events: string[] = []
    const native = createFakeNative({ syncCapture: true })
    const origCapture = native.captureCover!
    native.captureCover = (opts) => {
      events.push(`capture:${opts.style}:${opts.duration}`)
      return origCapture(opts)
    }
    const env = createFakeEnvironment({ colorScheme: 'light' })
    const nw = createNitroWind({ environment: env, native })
    nw.subscribeTheme((state) => events.push(`store:${state.theme}`))

    let resolved = false
    const promise = nw.setTheme('dark', { transition: 'fade' }).then(() => {
      resolved = true
    })

    // Both capture and store update ran synchronously in the same call, capture first.
    expect(events).toEqual(['capture:fade:400', 'store:dark'])
    expect(nw.getTheme().theme).toBe('dark')
    expect(native.isCoverActive()).toBe(true)
    expect(native.finishCalls.length).toBe(0)

    // Commit frame is not enough while scheme listener has not fired yet.
    env.flushFrame()
    expect(native.finishCalls.length).toBe(0)

    // Scheme listener fires -> waits for one rendered frame before calling finishCover.
    env.emitColorScheme('dark')
    expect(native.finishCalls.length).toBe(0)
    env.flushFrame()
    expect(native.finishCalls.length).toBe(1)
    await Promise.resolve()
    expect(resolved).toBe(false)

    // Resolving finishCover resolves setTheme's promise.
    native.finishCalls[0]!.resolve(undefined)
    await promise
    expect(resolved).toBe(true)
    expect(native.isCoverActive()).toBe(false)
  })

  test('async capture: does not update store until capture resolves, then finishes without waiting for scheme when scheme is unchanged', async () => {
    const native = createFakeNative({ syncCapture: false })
    const env = createFakeEnvironment({ colorScheme: 'dark' })
    const nw = createNitroWind({
      environment: env,
      native,
      themes: { premium: { colorScheme: 'dark' } },
      initialTheme: 'dark',
    })

    const promise = nw.setTheme('premium' as ThemePreference, { transition: 'fade', duration: 250 })

    // Store has not updated yet while capture is pending.
    expect(native.captureCalls.length).toBe(1)
    expect(native.captureCalls[0]!.options).toEqual({ style: 'fade', duration: 250 })
    expect(nw.getTheme().theme).toBe('dark')

    native.captureCalls[0]!.resolve(true)
    await Promise.resolve()

    // Now the store updated.
    expect(nw.getTheme().theme).toBe('premium')
    expect(native.finishCalls.length).toBe(0)

    // Same colorScheme ('dark' -> 'dark'): finishes after commit + 1 frame without waiting for scheme listener.
    env.flushFrames()
    expect(native.finishCalls.length).toBe(1)

    native.finishCalls[0]!.resolve(undefined)
    await promise
  })

  test('configure({ transition }) sets default style (false) and duration (400ms), overridable per call', async () => {
    const native = createFakeNative({ syncCapture: true })
    const env = createFakeEnvironment({ colorScheme: 'light' })

    // Default style is false: setTheme without options switches immediately without capturing.
    const nwDefault = createNitroWind({ environment: env, native })
    await nwDefault.setTheme('dark')
    expect(native.captureCalls.length).toBe(0)
    expect(nwDefault.getTheme().theme).toBe('dark')

    // Configured default transition applies when options are omitted.
    const nwFade = createNitroWind({
      environment: env,
      native,
      transition: { style: 'fade', duration: 320 },
    })
    const p1 = nwFade.setTheme('dark')
    expect(native.captureCalls.length).toBe(1)
    expect(native.captureCalls[0]!.options).toEqual({ style: 'fade', duration: 320 })
    env.flushFrames()
    env.emitColorScheme('dark')
    env.flushFrame()
    native.finishCalls[0]!.resolve(undefined)
    await p1

    // Per-call options override configured defaults.
    const p2 = nwFade.setTheme('light', { transition: 'fade', duration: 150 })
    expect(native.captureCalls.length).toBe(2)
    expect(native.captureCalls[1]!.options).toEqual({ style: 'fade', duration: 150 })
    env.flushFrames()
    env.emitColorScheme('light')
    env.flushFrame()
    native.finishCalls[1]!.resolve(undefined)
    await p2
  })

  test('interruption: a second animated setTheme wins, does not cancel the existing cover before capture, and resolves the superseded promise', async () => {
    const native = createFakeNative({ syncCapture: true })
    const env = createFakeEnvironment({ colorScheme: 'light' })
    const nw = createNitroWind({
      environment: env,
      native,
      themes: {
        premium: { colorScheme: 'dark' },
        ocean: { colorScheme: 'light' },
      },
    })

    let firstResolved = false
    const first = nw.setTheme('premium' as ThemePreference, { transition: 'fade' }).then(() => {
      firstResolved = true
    })

    // First transition captured and started fading.
    env.flushFrames()
    env.emitColorScheme('dark')
    env.flushFrame()
    expect(native.finishCalls.length).toBe(1)

    // Second animated call arrives mid-fade.
    const second = nw.setTheme('ocean' as ThemePreference, { transition: 'fade', duration: 200 })

    // Superseded promise resolves (never rejects), and cancelCover was NOT called so the new snapshot includes the cover.
    await first
    expect(firstResolved).toBe(true)
    expect(native.cancelCalls()).toBe(0)
    expect(native.captureCalls.length).toBe(2)
    expect(nw.getTheme().theme).toBe('ocean')

    // Settling the stale first finish call does not affect the second transition.
    native.finishCalls[0]!.resolve(undefined)
    env.flushFrames()
    env.emitColorScheme('light')
    env.flushFrame()
    expect(native.finishCalls.length).toBe(2)

    native.finishCalls[1]!.resolve(undefined)
    await second
    expect(nw.getTheme().theme).toBe('ocean')
  })

  test('interruption during async capture: last call wins and superseded promise resolves without applying stale theme', async () => {
    const native = createFakeNative({ syncCapture: false })
    const env = createFakeEnvironment({ colorScheme: 'light' })
    const nw = createNitroWind({ environment: env, native })

    const first = nw.setTheme('dark', { transition: 'fade' })
    const second = nw.setTheme('light', { transition: 'fade' })

    // First promise resolves immediately on superseding.
    await first

    // Even if first capture resolves first, its theme ('dark') is NOT applied.
    native.captureCalls[0]!.resolve(true)
    await Promise.resolve()
    expect(nw.getTheme().theme).toBe('light')

    native.captureCalls[1]!.resolve(true)
    await Promise.resolve()
    env.flushFrames()
    expect(native.finishCalls.length).toBe(1)
    native.finishCalls[0]!.resolve(undefined)
    await second
    expect(nw.getTheme().theme).toBe('light')
  })

  test('async capture (Android): waits for a rendered frame after scheme listener and ignores stale scheme emissions during interruption', async () => {
    const native = createFakeNative({ syncCapture: false })
    const env = createFakeEnvironment({ platform: 'android', colorScheme: 'light' })
    const nw = createNitroWind({ environment: env, native })

    // First switch: light -> dark
    const first = nw.setTheme('dark', { transition: 'fade', duration: 250 })
    native.captureCalls[0]!.resolve(true)
    await Promise.resolve()
    expect(nw.getTheme().theme).toBe('dark')
    env.flushFrames()
    expect(native.finishCalls.length).toBe(0)

    // Second switch arrives before the first Activity recreation completes: dark -> light
    const second = nw.setTheme('light', { transition: 'fade', duration: 150 })
    await first
    expect(native.cancelCalls()).toBe(0)

    native.captureCalls[1]!.resolve(true)
    await Promise.resolve()
    expect(nw.getTheme().theme).toBe('light')
    env.flushFrames()
    expect(native.finishCalls.length).toBe(0)

    // First recreation finishes and emits 'dark' — must be ignored so 'dark' is never revealed.
    env.emitColorScheme('dark')
    env.flushFrames()
    expect(native.finishCalls.length).toBe(0)
    expect(native.isCoverActive()).toBe(true)

    // Second recreation finishes and emits 'light' — waits one frame on the recreated Activity, then finishes.
    env.emitColorScheme('light')
    expect(native.finishCalls.length).toBe(0)
    env.flushFrame()
    expect(native.finishCalls.length).toBe(1)

    native.finishCalls[0]!.resolve(undefined)
    await second
    expect(nw.getTheme().theme).toBe('light')
    expect(native.isCoverActive()).toBe(false)
  })

  test('transition: false cancels an active cover immediately and resolves the superseded promise', async () => {
    const native = createFakeNative({ syncCapture: true })
    const env = createFakeEnvironment({ colorScheme: 'light' })
    const nw = createNitroWind({ environment: env, native, transition: { style: 'fade' } })

    const first = nw.setTheme('dark')
    expect(native.isCoverActive()).toBe(true)

    await nw.setTheme('light', { transition: false })
    await first

    expect(native.cancelCalls()).toBe(1)
    expect(native.isCoverActive()).toBe(false)
    expect(nw.getTheme().theme).toBe('light')
  })

  test('transition: false during an async capture cancels it natively at once, so no late cancel hits a newer capture', async () => {
    // Android (#36): native cancel drops the in-flight PixelCopy, which then resolves false.
    const native = createFakeNative()
    const env = createFakeEnvironment({ colorScheme: 'light' })
    const nw = createNitroWind({ environment: env, native })

    const animated = nw.setTheme('dark', { transition: 'fade' })
    await nw.setTheme('light', { transition: false })
    await animated
    expect(native.cancelCalls()).toBe(1)

    // A second controller (configure() again) starts its own capture before the dropped one reports back.
    const next = createNitroWind({ environment: env, native })
    const nextTransition = next.setTheme('dark', { transition: 'fade' })
    native.captureCalls[0]!.resolve(false)
    await Promise.resolve()
    await Promise.resolve()
    expect(native.cancelCalls()).toBe(1)
    expect(nw.getTheme().theme).toBe('light')

    native.captureCalls[1]!.resolve(true)
    await Promise.resolve()
    env.emitColorScheme('dark')
    env.flushFrames()
    expect(native.finishCalls.length).toBe(1)
    native.finishCalls[0]!.resolve()
    await nextTransition
    expect(native.cancelCalls()).toBe(1)
  })

  test('a safety timeout during an async capture cancels it natively', async () => {
    const native = createFakeNative()
    const env = createFakeEnvironment({ colorScheme: 'light', transitionTimeoutMs: 20 })
    const nw = createNitroWind({ environment: env, native })

    await nw.setTheme('dark', { transition: 'fade' }) // capture never reports back
    expect(native.cancelCalls()).toBe(1)
    expect(nw.getTheme().theme).toBe('dark')
  })

  test('safety timeout removes a stuck cover and resolves the promise', async () => {
    const native = createFakeNative({ syncCapture: true })
    const env = createFakeEnvironment({ colorScheme: 'light', transitionTimeoutMs: 30 })
    const nw = createNitroWind({ environment: env, native })

    // Scheme listener never fires -> timeout removes the stuck cover.
    const promise = nw.setTheme('dark', { transition: 'fade', duration: 50 })
    expect(native.isCoverActive()).toBe(true)
    env.flushFrames()

    await promise
    expect(native.cancelCalls()).toBe(1)
    expect(native.isCoverActive()).toBe(false)
    expect(nw.getTheme().theme).toBe('dark')
  })

  test('a slow capture does not eat the time budget of the Activity recreation that follows it', async () => {
    // Android, slow first switch (#31): capture and recreation each fit in the timeout, but not together.
    const timeoutMs = 60
    const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
    const native = createFakeNative()
    const env = createFakeEnvironment({ colorScheme: 'light', transitionTimeoutMs: timeoutMs })
    const nw = createNitroWind({ environment: env, native })

    const promise = nw.setTheme('dark', { transition: 'fade', duration: 50 })
    await sleep(timeoutMs * 0.6)
    native.captureCalls[0]!.resolve(true)
    await sleep(timeoutMs * 0.6) // the recreated Activity reports the new scheme
    env.emitColorScheme('dark')
    await sleep(timeoutMs * 0.6) // its first frame
    env.flushFrames()

    expect(native.cancelCalls()).toBe(0)
    expect(native.finishCalls.length).toBe(1)
    native.finishCalls[0]!.resolve()
    await promise
    expect(nw.getTheme().theme).toBe('dark')
  })

  test('a transition that stalls after capture still times out', async () => {
    const timeoutMs = 30
    const native = createFakeNative()
    const env = createFakeEnvironment({ colorScheme: 'light', transitionTimeoutMs: timeoutMs })
    const nw = createNitroWind({ environment: env, native })

    const promise = nw.setTheme('dark', { transition: 'fade', duration: 50 })
    native.captureCalls[0]!.resolve(true)
    await promise // the scheme never arrives
    expect(native.cancelCalls()).toBe(1)
    expect(native.finishCalls.length).toBe(0)
    expect(nw.getTheme().theme).toBe('dark')
  })

  test('a transition that stalls after the new scheme arrives still times out', async () => {
    const timeoutMs = 30
    const native = createFakeNative()
    const env = createFakeEnvironment({ colorScheme: 'light', transitionTimeoutMs: timeoutMs })
    const nw = createNitroWind({ environment: env, native })

    const promise = nw.setTheme('dark', { transition: 'fade', duration: 50 })
    native.captureCalls[0]!.resolve(true)
    await Promise.resolve()
    env.emitColorScheme('dark')
    await promise // no frame is ever drawn
    expect(native.cancelCalls()).toBe(1)
    expect(native.finishCalls.length).toBe(0)
  })

  test('reduced motion forces an instant change and skips capture', async () => {
    const native = createFakeNative({ syncCapture: true, reducedMotion: true })
    const env = createFakeEnvironment({ colorScheme: 'light' })
    const nw = createNitroWind({ environment: env, native, transition: { style: 'fade' } })

    await nw.setTheme('dark', { transition: 'fade' })
    expect(native.captureCalls.length).toBe(0)
    expect(native.finishCalls.length).toBe(0)
    expect(nw.getTheme().theme).toBe('dark')
  })

  test('logs why a transition did not animate under NitroWindCover, in development only', async () => {
    const log = spyOn(console, 'log').mockImplementation(() => {})
    const lines = (): string[] => log.mock.calls.map((call) => String(call[0]))
    try {
      // Reduced motion skips the requested transition.
      const reduced = createNitroWind({
        environment: createFakeEnvironment({ colorScheme: 'light' }),
        native: createFakeNative({ syncCapture: true, reducedMotion: true }),
      })
      await reduced.setTheme('dark', { transition: 'fade' })
      expect(lines()).toEqual([
        '[nitrowind] NitroWindCover: instant (reduced motion is on): skipped the "fade" transition to "dark"',
      ])

      // The safety timeout says what the transition was still waiting for.
      log.mockClear()
      const env = createFakeEnvironment({ colorScheme: 'light', transitionTimeoutMs: 30 })
      const stuck = createNitroWind({ environment: env, native: createFakeNative({ syncCapture: true }) })
      const promise = stuck.setTheme('dark', { transition: 'fade' })
      env.flushFrames()
      await promise
      expect(lines()).toHaveLength(1)
      expect(lines()[0]).toContain(
        'NitroWindCover: timeout: safety timeout (30 ms) fired while waiting for the "dark" color scheme',
      )

      // Silent when __DEV__ is false.
      log.mockClear()
      const prevDev = (globalThis as { __DEV__?: boolean }).__DEV__
      ;(globalThis as { __DEV__?: boolean }).__DEV__ = false
      try {
        await reduced.setTheme('light', { transition: 'fade' })
        expect(log).not.toHaveBeenCalled()
      } finally {
        ;(globalThis as { __DEV__?: boolean }).__DEV__ = prevDev
      }
    } finally {
      log.mockRestore()
    }
  })

  test('verbose step logs: off by default, one line per step with __NITROWIND_VERBOSE_TRANSITIONS__, never outside development', async () => {
    const log = spyOn(console, 'log').mockImplementation(() => {})
    const lines = (): string[] => log.mock.calls.map((call) => String(call[0]))
    const g = globalThis as { __NITROWIND_VERBOSE_TRANSITIONS__?: boolean; __DEV__?: boolean }
    const run = async (): Promise<void> => {
      const native = createFakeNative({ syncCapture: false })
      const env = createFakeEnvironment({ colorScheme: 'light' })
      const nw = createNitroWind({ environment: env, native })
      const promise = nw.setTheme('dark', { transition: 'fade', duration: 0 })
      native.captureCalls[0]!.resolve(true)
      await Promise.resolve()
      env.flushFrame()
      env.emitColorScheme('dark')
      env.flushFrame()
      native.finishCalls[0]!.resolve(undefined)
      await promise
    }
    try {
      await run()
      expect(lines()).toEqual([])

      g.__NITROWIND_VERBOSE_TRANSITIONS__ = true
      await run()
      const steps = lines().map((line) => line.replace(/^\[nitrowind\] NitroWindCover: gen=1 \+\d+ms /, ''))
      expect(steps).toEqual([
        'start setTheme("dark") style=fade duration=0 timeout=1000',
        'capture resolved captured=true',
        'store updated scheme light->dark',
        'commit',
        'scheme arrived dark',
        'frame ready',
        'finishCover called',
        'finish done',
      ])

      log.mockClear()
      const prevDev = g.__DEV__
      g.__DEV__ = false
      try {
        await run()
        expect(log).not.toHaveBeenCalled()
      } finally {
        g.__DEV__ = prevDev
      }
    } finally {
      delete g.__NITROWIND_VERBOSE_TRANSITIONS__
      log.mockRestore()
    }
  })

  test('without nitrowind-native, animated setTheme switches instantly and warns once in development', async () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => {})
    const env = createFakeEnvironment({ colorScheme: 'light' })
    const nw = createNitroWind({ environment: env })

    try {
      await nw.setTheme('dark', { transition: 'fade' })
      expect(nw.getTheme().theme).toBe('dark')
      expect(warn).toHaveBeenCalledTimes(1)
      expect(String(warn.mock.calls[0]?.[0])).toContain('nitrowind-native')

      // Second animated call does not warn again.
      await nw.setTheme('light', { transition: 'fade' })
      expect(nw.getTheme().theme).toBe('light')
      expect(warn).toHaveBeenCalledTimes(1)

      // Suppressed when __DEV__ is false.
      const prevDev = (globalThis as { __DEV__?: boolean }).__DEV__
      ;(globalThis as { __DEV__?: boolean }).__DEV__ = false
      try {
        const nwProd = createNitroWind({ environment: env })
        await nwProd.setTheme('dark', { transition: 'fade' })
        expect(warn).toHaveBeenCalledTimes(1)
      } finally {
        ;(globalThis as { __DEV__?: boolean }).__DEV__ = prevDev
      }
    } finally {
      warn.mockRestore()
    }
  })

  test('circle passes its style, duration and point origin through to the native capture call', async () => {
    const native = createFakeNative({ syncCapture: true })
    const env = createFakeEnvironment({ colorScheme: 'light' })
    const nw = createNitroWind({ environment: env, native })

    const promise = nw.setTheme('dark', { transition: 'circle', duration: 500, origin: { x: 120, y: 640 } })

    expect(native.captureCalls.map((call) => call.options)).toEqual([
      { style: 'circle', duration: 500, origin: { x: 120, y: 640 } },
    ])

    env.emitColorScheme('dark')
    env.flushFrames()
    native.finishCalls[0]!.resolve(undefined)
    await promise
    expect(nw.getTheme().theme).toBe('dark')
  })

  test('a View origin becomes the center of its frame in the window', async () => {
    const native = createFakeNative({ syncCapture: true })
    const env = createFakeEnvironment({ colorScheme: 'light' })
    const nw = createNitroWind({ environment: env, native })
    const button = { getFrameInWindow: () => ({ x: 20, y: 700, width: 160, height: 48 }) }

    void nw.setTheme('dark', { transition: 'circle', origin: button })

    expect(native.captureCalls[0]!.options).toEqual({ style: 'circle', duration: 400, origin: { x: 100, y: 724 } })
  })

  test('a View origin that cannot be measured falls back to no origin', async () => {
    const native = createFakeNative({ syncCapture: true })
    const env = createFakeEnvironment({ colorScheme: 'light' })
    const nw = createNitroWind({ environment: env, native })
    const detached = {
      getFrameInWindow(): { x: number; y: number; width: number; height: number } {
        throw new Error('view was released')
      },
    }

    void nw.setTheme('dark', { transition: 'circle', origin: detached })

    expect(native.captureCalls[0]!.options).toEqual({ style: 'circle', duration: 400 })
  })

  test('slide passes its direction, and blur and a configured default style pass through', async () => {
    const native = createFakeNative({ syncCapture: false })
    const env = createFakeEnvironment({ colorScheme: 'light' })
    const nw = createNitroWind({ environment: env, native, transition: { style: 'blur', duration: 300 } })

    void nw.setTheme('dark', { transition: 'slide', direction: 'right' })
    void nw.setTheme('light')

    expect(native.captureCalls.map((call) => call.options)).toEqual([
      { style: 'slide', duration: 300, direction: 'right' },
      { style: 'blur', duration: 300 },
    ])
  })
})

describe('runtime CSS variables & store channel', () => {
  test('updateCSSVariables notifies only readers of changed variables, including through var() chains', () => {
    const env = createFakeEnvironment({ colorScheme: 'light' })
    const nw = createNitroWind({
      environment: env,
      unknownClasses: 'ignore',
      variables: {
        '--y': '#111111',
        '--x': 'var(--y)',
        '--deep': 'var(--x)',
        '--unrelated': '#999999',
      },
    })

    let yHits = 0
    let xHits = 0
    let deepHits = 0
    let unrelatedHits = 0
    let combinedHits = 0

    const unsubY = nw.store.subscribeVariables(['--y'], () => yHits++)
    const unsubX = nw.store.subscribeVariables(['--x'], () => xHits++)
    const unsubDeep = nw.store.subscribeVariables(['--deep'], () => deepHits++)
    const unsubUnrelated = nw.store.subscribeVariables(['--unrelated'], () => unrelatedHits++)
    const unsubCombined = nw.store.subscribeVariables(['--x', '--y'], () => combinedHits++)

    nw.updateCSSVariables({ '--y': '#222222' })
    expect(yHits).toBe(1)
    expect(xHits).toBe(1)
    expect(deepHits).toBe(1)
    expect(unrelatedHits).toBe(0)
    // A listener subscribed to both --x and --y is notified once per update call
    expect(combinedHits).toBe(1)
    expect(nw.getCSSVariable('--deep')).toBe('#222222')

    // Updating --y to the same value notifies nobody
    nw.updateCSSVariables({ '--y': '#222222' })
    expect(yHits).toBe(1)
    expect(xHits).toBe(1)

    unsubY()
    unsubX()
    unsubDeep()
    unsubUnrelated()
    unsubCombined()
  })

  test('updating an inactive theme stores values without notifying anyone', async () => {
    const env = createFakeEnvironment({ colorScheme: 'light' })
    const nw = createNitroWind({
      environment: env,
      unknownClasses: 'ignore',
      variables: { '--color-primary': '#4f46e5' },
      themes: {
        dark: { colorScheme: 'dark', variables: { '--color-primary': '#818cf8' } },
        premium: { colorScheme: 'dark', variables: { '--color-primary': '#f59e0b' } },
      },
      initialTheme: 'light',
    })

    let varHits = 0
    let themeHits = 0
    const unsubVar = nw.store.subscribeVariables(['--color-primary'], () => varHits++)
    const unsubTheme = nw.store.subscribeTheme(() => themeHits++)

    // Update inactive 'premium' theme: stores value, notifies nobody
    nw.updateCSSVariables({ '--color-primary': '#ef4444' }, { theme: 'premium' as never })
    expect(varHits).toBe(0)
    expect(themeHits).toBe(0)
    expect(nw.getCSSVariable('--color-primary')).toBe('#4f46e5')

    // Switching to 'premium' sees the stored update
    await nw.setTheme('premium' as never)
    expect(themeHits).toBe(1)
    expect(nw.getCSSVariable('--color-primary')).toBe('#ef4444')
    expect(nw.resolve('bg-primary', { theme: 'premium' }).style).toEqual({ background: 0xef4444ff })

    // Updating the now-active 'premium' theme notifies readers
    nw.updateCSSVariables({ '--color-primary': '#10b981' }, { theme: 'premium' as never })
    expect(varHits).toBe(1)
    expect(nw.getCSSVariable('--color-primary')).toBe('#10b981')

    // Updating the shared layer when active 'premium' overrides '--color-primary' does not notify
    nw.updateCSSVariables({ '--color-primary': '#000000' })
    expect(varHits).toBe(1)
    expect(nw.getCSSVariable('--color-primary')).toBe('#10b981')

    unsubVar()
    unsubTheme()
  })

  test('theme-scoped variable subscribers receive updates for their theme even when inactive and clean up on unsubscribe', () => {
    const env = createFakeEnvironment({ colorScheme: 'light' })
    const nw = createNitroWind({
      environment: env,
      unknownClasses: 'ignore',
      variables: { '--color-primary': '#4f46e5' },
      themes: {
        ocean: { colorScheme: 'light', variables: { '--color-primary': '#0d9488' } },
        premium: { colorScheme: 'dark', variables: { '--color-primary': '#f59e0b' } },
      },
      initialTheme: 'light',
    })

    let activeHits = 0
    let oceanHits = 0
    let premiumHits = 0
    const unsubActive = nw.store.subscribeVariables(['--color-primary'], () => activeHits++)
    const unsubOcean = nw.store.subscribeVariables(['--color-primary'], () => oceanHits++, 'ocean')
    const unsubPremium = nw.store.subscribeVariables(['--color-primary'], () => premiumHits++, 'premium')

    expect([...nw.store.getSubscribedVariableThemes()].sort()).toEqual(['ocean', 'premium'])

    nw.updateCSSVariables({ '--color-primary': '#10b981' }, { theme: 'ocean' as never })
    expect(activeHits).toBe(0)
    expect(oceanHits).toBe(1)
    expect(premiumHits).toBe(0)

    // Same value does not re-notify.
    nw.updateCSSVariables({ '--color-primary': '#10b981' }, { theme: 'ocean' as never })
    expect(oceanHits).toBe(1)

    unsubOcean()
    expect([...nw.store.getSubscribedVariableThemes()]).toEqual(['premium'])
    nw.updateCSSVariables({ '--color-primary': '#ef4444' }, { theme: 'ocean' as never })
    expect(oceanHits).toBe(1)

    unsubPremium()
    expect([...nw.store.getSubscribedVariableThemes()]).toEqual([])
    unsubActive()
  })

  test('unknown theme throws and variable name without -- warns and is skipped', () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => {})
    const env = createFakeEnvironment({ colorScheme: 'light' })
    const nw = createNitroWind({
      environment: env,
      variables: { '--color-primary': '#4f46e5' },
    })

    try {
      expect(() => nw.updateCSSVariables({ '--color-primary': '#000' }, { theme: 'nope' as never })).toThrow(
        /Unregistered theme "nope"/,
      )
      expect(nw.getCSSVariable('--color-primary')).toBe('#4f46e5')

      nw.updateCSSVariables({
        ...({ bad: '#ff0000' } as Record<string, string>),
        '--color-primary': '#0ea5e9',
      })
      expect(warn).toHaveBeenCalledTimes(1)
      expect(String(warn.mock.calls[0]?.[0])).toContain('must start with "--"')
      expect(nw.getCSSVariable('--color-primary')).toBe('#0ea5e9')
    } finally {
      warn.mockRestore()
    }
  })

  test('creating a variable at runtime makes a previously unmatched token class start matching', () => {
    const env = createFakeEnvironment({ colorScheme: 'light' })
    const nw = createNitroWind({ environment: env, unknownClasses: 'ignore' })

    expect(nw.resolve('bg-brand rounded-panel')).toEqual({})

    let hits = 0
    const unsub = nw.store.subscribeVariables(nw.dependencies('bg-brand rounded-panel').variables, () => hits++)

    nw.updateCSSVariables({ '--color-brand': '#f43f5e', '--radius-panel': '20px' })
    expect(hits).toBe(1)
    expect(nw.resolve('bg-brand rounded-panel').style).toEqual({
      background: 0xf43f5eff,
      cornerRadius: 20,
    })

    unsub()
  })

  test('animating one variable through many values keeps each class string signatures bounded to ~16', () => {
    const env = createFakeEnvironment({ colorScheme: 'light' })
    const nw = createNitroWind({
      environment: env,
      variables: { '--progress': '0px' },
    })

    const results: ReturnType<typeof nw.resolve>[] = []
    for (let i = 0; i < 40; i++) {
      nw.updateCSSVariables({ '--progress': `${i}px` })
      results.push(nw.resolve('w-(--progress)'))
    }

    // The last 16 values (24..39) are still cached and return the exact same frozen object
    for (let i = 24; i < 40; i++) {
      nw.updateCSSVariables({ '--progress': `${i}px` })
      expect(nw.resolve('w-(--progress)')).toBe(results[i]!)
    }

    // Earlier values (e.g. 0) were evicted, so resolving them allocates a new frozen object
    nw.updateCSSVariables({ '--progress': '0px' })
    const reResolved = nw.resolve('w-(--progress)')
    expect(reResolved).toEqual(results[0]!)
    expect(reResolved).not.toBe(results[0]!)
  })
})
