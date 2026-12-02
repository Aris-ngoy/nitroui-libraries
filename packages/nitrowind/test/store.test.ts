import { describe, expect, mock, test } from 'bun:test'
import { configure, createNitroWind, tw } from '../src/core'
import type { ColorScheme, NitroWindEnvironment, Platform, ViewportSize } from '../src/types'

interface FakeEnvironment extends NitroWindEnvironment {
  emitColorScheme(next: ColorScheme): void
  emitViewportSize(next: ViewportSize): void
  readonly getColorSchemeCalls: () => number
}

function createFakeEnvironment(options: {
  platform?: Platform
  colorScheme?: ColorScheme
  viewport?: ViewportSize
} = {}): FakeEnvironment {
  let scheme: ColorScheme = options.colorScheme ?? 'light'
  let viewport: ViewportSize | undefined = options.viewport
  let schemeReads = 0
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
      scheme = next
      for (const listener of [...schemeListeners]) listener(next)
    },
    emitViewportSize(next) {
      viewport = next
      for (const listener of [...viewportListeners]) listener(next)
    },
    getColorSchemeCalls: () => schemeReads,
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
