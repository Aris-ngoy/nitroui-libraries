import type { ColorScheme, NitroWindEnvironment, Unsubscribe, ViewportSize } from './types'

export interface NitroWindStore {
  getColorScheme(): ColorScheme
  getViewportSize(): ViewportSize | undefined
  getReducedMotion(): boolean
  readonly subscribeTheme: (listener: () => void) => Unsubscribe
  readonly subscribeViewport: (listener: () => void) => Unsubscribe
  readonly subscribeReducedMotion: (listener: () => void) => Unsubscribe
}

interface Channel<T> {
  get(): T
  readonly subscribe: (listener: () => void) => Unsubscribe
}

function createChannel<T>(
  read: () => T,
  listen: (onChange: (next: T) => void) => Unsubscribe,
  isEqual: (a: T, b: T) => boolean,
): Channel<T> {
  const listeners = new Set<() => void>()
  let hasValue = false
  let current: T
  let unsubscribeSource: Unsubscribe | undefined

  const subscribe = (listener: () => void): Unsubscribe => {
    if (listeners.size === 0) {
      current = read()
      hasValue = true
      unsubscribeSource = listen((next) => {
        if (hasValue && isEqual(current, next)) return
        current = next
        hasValue = true
        for (const fn of [...listeners]) fn()
      })
    }
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
      if (listeners.size > 0) return
      unsubscribeSource?.()
      unsubscribeSource = undefined
      hasValue = false
    }
  }

  return {
    get: () => (hasValue ? current : read()),
    subscribe,
  }
}

function sameViewport(a: ViewportSize | undefined, b: ViewportSize | undefined): boolean {
  if (a === b) return true
  return a !== undefined && b !== undefined && a.width === b.width && a.height === b.height
}

/** Creates the channel store backed by an injected environment. */
export function createStore(environment: NitroWindEnvironment): NitroWindStore {
  const theme = createChannel(
    () => environment.getColorScheme(),
    (onChange) => environment.subscribeColorScheme(onChange),
    Object.is,
  )
  const viewport = createChannel(
    () => environment.getViewportSize(),
    (onChange) => environment.subscribeViewportSize(onChange),
    sameViewport,
  )
  const reducedMotion = createChannel(
    () => environment.native?.getReducedMotion() ?? false,
    (onChange) => environment.native?.subscribeReducedMotion(onChange) ?? (() => {}),
    Object.is,
  )

  return {
    getColorScheme: theme.get,
    getViewportSize: viewport.get,
    getReducedMotion: reducedMotion.get,
    subscribeTheme: theme.subscribe,
    subscribeViewport: viewport.subscribe,
    subscribeReducedMotion: reducedMotion.subscribe,
  }
}
