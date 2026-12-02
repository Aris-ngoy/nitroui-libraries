import type { ColorScheme, NitroWindEnvironment, Unsubscribe, ViewportSize } from './types'

export interface NitroWindStore {
  getColorScheme(): ColorScheme
  getViewportSize(): ViewportSize | undefined
  readonly subscribeTheme: (listener: () => void) => Unsubscribe
  readonly subscribeViewport: (listener: () => void) => Unsubscribe
}

interface Channel<T> {
  get(): T
  readonly subscribe: (listener: () => void) => Unsubscribe
}

function createChannel<T>(
  read: () => T,
  listen: (onChange: (next: T) => void) => Unsubscribe,
  isEqual: (a: T, b: T) => boolean,
  eagerListenOnRead = false,
): Channel<T> {
  const listeners = new Set<() => void>()
  let hasValue = false
  let current: T
  let unsubscribeSource: Unsubscribe | undefined

  const attachSource = (): void => {
    if (unsubscribeSource !== undefined) return
    current = read()
    hasValue = true
    unsubscribeSource = listen((next) => {
      if (hasValue && isEqual(current, next)) return
      current = next
      hasValue = true
      for (const fn of [...listeners]) fn()
    })
  }

  const subscribe = (listener: () => void): Unsubscribe => {
    if (listeners.size === 0) attachSource()
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
      if (listeners.size > 0 || eagerListenOnRead) return
      unsubscribeSource?.()
      unsubscribeSource = undefined
      hasValue = false
    }
  }

  return {
    get: () => {
      if (eagerListenOnRead) attachSource()
      return hasValue ? current : read()
    },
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
    true,
  )

  return {
    getColorScheme: theme.get,
    getViewportSize: viewport.get,
    subscribeTheme: theme.subscribe,
    subscribeViewport: viewport.subscribe,
  }
}
