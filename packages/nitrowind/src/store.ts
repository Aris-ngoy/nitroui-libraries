import type { ColorScheme, NitroWindEnvironment, Unsubscribe, ViewportSize } from './types'

export interface NitroWindStore {
  getColorScheme(): ColorScheme
  getViewportSize(): ViewportSize | undefined
  readonly subscribeTheme: (listener: () => void) => Unsubscribe
  readonly subscribeViewport: (listener: () => void) => Unsubscribe
}

/** Creates the channel store backed by an injected environment. */
export function createStore(environment: NitroWindEnvironment): NitroWindStore {
  const themeListeners = new Set<() => void>()
  let colorScheme: ColorScheme | undefined
  let unsubscribeColorScheme: Unsubscribe | undefined

  const viewportListeners = new Set<() => void>()
  let viewport: ViewportSize | undefined
  let unsubscribeViewport: Unsubscribe | undefined

  const subscribeTheme = (listener: () => void): Unsubscribe => {
    if (themeListeners.size === 0) {
      colorScheme = environment.getColorScheme()
      unsubscribeColorScheme = environment.subscribeColorScheme((next) => {
        if (next === colorScheme) return
        colorScheme = next
        for (const fn of [...themeListeners]) fn()
      })
    }
    themeListeners.add(listener)
    return () => {
      themeListeners.delete(listener)
      if (themeListeners.size > 0) return
      unsubscribeColorScheme?.()
      unsubscribeColorScheme = undefined
      colorScheme = undefined
    }
  }

  const subscribeViewport = (listener: () => void): Unsubscribe => {
    if (viewportListeners.size === 0) {
      viewport = environment.getViewportSize?.()
      unsubscribeViewport = environment.subscribeViewportSize?.((next) => {
        if (viewport && next.width === viewport.width && next.height === viewport.height) return
        viewport = next
        for (const fn of [...viewportListeners]) fn()
      })
    }
    viewportListeners.add(listener)
    return () => {
      viewportListeners.delete(listener)
      if (viewportListeners.size > 0) return
      unsubscribeViewport?.()
      unsubscribeViewport = undefined
      viewport = undefined
    }
  }

  function getColorScheme(): ColorScheme {
    return colorScheme ?? environment.getColorScheme()
  }

  function getViewportSize(): ViewportSize | undefined {
    return viewport ?? environment.getViewportSize?.()
  }

  return {
    getColorScheme,
    getViewportSize,
    subscribeTheme,
    subscribeViewport,
  }
}
