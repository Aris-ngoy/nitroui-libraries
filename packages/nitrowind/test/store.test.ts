import { describe, expect, mock, test } from 'bun:test'
import { configure, createNitroWind, tw } from '../src/core'
import { useResolvedClasses, type UseSyncStore } from '../src/hooks'
import type { ColorScheme, NitroWindEnvironment, Platform, ViewportSize } from '../src/types'

interface FakeEnvironment extends NitroWindEnvironment {
  emitColorScheme(next: ColorScheme): void
  emitViewportSize(next: ViewportSize): void
  readonly getColorSchemeCalls: () => number
  readonly getViewportSizeCalls: () => number
  readonly subscribeViewportCalls: () => number
}

function createFakeEnvironment(options: {
  platform?: Platform
  colorScheme?: ColorScheme
  viewport?: ViewportSize
} = {}): FakeEnvironment {
  let scheme: ColorScheme = options.colorScheme ?? 'light'
  let viewport: ViewportSize | undefined = options.viewport
  let schemeReads = 0
  let viewportReads = 0
  let viewportSubscriptions = 0
  const schemeListeners = new Set<(next: ColorScheme) => void>()
  const viewportListeners = new Set<(next: ViewportSize) => void>()

  return {
    platform: options.platform ?? 'ios',
    getColorScheme() {
      schemeReads++
      return scheme
    },
    setColorScheme(next) {
      if (next !== 'auto') scheme = next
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
    native: undefined,
    emitColorScheme(next) {
      scheme = next
      for (const listener of [...schemeListeners]) listener(next)
    },
    emitViewportSize(next) {
      viewport = next
      for (const listener of [...viewportListeners]) listener(next)
    },
    getColorSchemeCalls: () => schemeReads,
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

  test('treats all viewport variants as false when there is no root view', () => {
    const env = createFakeEnvironment({ viewport: undefined })
    configure({ environment: env, unknownClasses: 'throw' })

    expect(tw('p-1 sm:p-4 max-2xl:p-8 min-[0px]:p-6')).toEqual({ layout: { padding: 4 } })
  })
})
