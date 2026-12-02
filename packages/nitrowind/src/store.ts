import type {
  ColorScheme,
  NitroWindEnvironment,
  ThemeDefinition,
  ThemeName,
  ThemePreference,
  ThemeState,
  Unsubscribe,
  ViewportSize,
} from './types'

export interface NitroWindStore {
  getTheme(): ThemeState
  getColorScheme(): ColorScheme
  setTheme(preference: ThemePreference): void
  getViewportSize(): ViewportSize | undefined
  getReducedMotion(): boolean
  readonly subscribeTheme: (listener: () => void) => Unsubscribe
  readonly subscribeViewport: (listener: () => void) => Unsubscribe
  readonly subscribeReducedMotion: (listener: () => void) => Unsubscribe
  readonly subscribeVariables: (names: readonly string[], listener: () => void) => Unsubscribe
  readonly getVariablesSubscriber: (names: readonly string[]) => (listener: () => void) => Unsubscribe
  notifyVariables(names: Iterable<string>): void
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

function sameThemeState(a: ThemeState, b: ThemeState): boolean {
  return a.theme === b.theme && a.colorScheme === b.colorScheme && a.preference === b.preference
}

/** Creates the channel store backed by an injected environment. */
export function createStore(
  environment: NitroWindEnvironment,
  themes: Readonly<Record<string, ThemeDefinition>>,
  initialTheme: ThemePreference = 'system',
): NitroWindStore {
  const themeListeners = new Set<() => void>()
  let preference: ThemePreference = initialTheme
  let currentTheme: ThemeState | undefined
  let unsubscribeColorScheme: Unsubscribe | undefined
  let suppressOsListener = false

  function makeThemeState(pref: ThemePreference, osScheme?: ColorScheme): ThemeState {
    if (pref === 'system') {
      const scheme = osScheme ?? environment.getColorScheme()
      return Object.freeze({ theme: scheme as ThemeName, colorScheme: scheme, preference: 'system' })
    }
    const def = themes[pref]!
    return Object.freeze({ theme: pref as ThemeName, colorScheme: def.colorScheme, preference: pref })
  }

  function notifyTheme(): void {
    for (const fn of [...themeListeners]) fn()
  }

  if (initialTheme !== 'system') {
    currentTheme = makeThemeState(initialTheme)
    environment.setColorScheme(currentTheme.colorScheme)
  }

  function getTheme(): ThemeState {
    if (preference !== 'system') return currentTheme!
    if (themeListeners.size > 0 && currentTheme !== undefined) return currentTheme
    const scheme = environment.getColorScheme()
    if (currentTheme !== undefined && currentTheme.preference === 'system' && currentTheme.colorScheme === scheme) {
      return currentTheme
    }
    currentTheme = makeThemeState('system', scheme)
    return currentTheme
  }

  const subscribeTheme = (listener: () => void): Unsubscribe => {
    if (themeListeners.size === 0) {
      if (preference === 'system') {
        const scheme = environment.getColorScheme()
        if (currentTheme === undefined || currentTheme.preference !== 'system' || currentTheme.colorScheme !== scheme) {
          currentTheme = makeThemeState('system', scheme)
        }
      }
      unsubscribeColorScheme = environment.subscribeColorScheme((nextScheme) => {
        if (suppressOsListener || preference !== 'system') return
        const next = makeThemeState('system', nextScheme)
        if (currentTheme !== undefined && sameThemeState(currentTheme, next)) return
        currentTheme = next
        notifyTheme()
      })
    }
    themeListeners.add(listener)
    return () => {
      themeListeners.delete(listener)
      if (themeListeners.size > 0) return
      unsubscribeColorScheme?.()
      unsubscribeColorScheme = undefined
    }
  }

  function setTheme(nextPreference: ThemePreference): void {
    if (nextPreference !== 'system' && !Object.prototype.hasOwnProperty.call(themes, nextPreference)) {
      throw new Error(`[nitrowind] Unregistered theme "${nextPreference}"`)
    }
    const prev = currentTheme
    preference = nextPreference
    if (nextPreference === 'system') {
      suppressOsListener = true
      try {
        environment.setColorScheme('auto')
      } finally {
        suppressOsListener = false
      }
      const next = makeThemeState('system', environment.getColorScheme())
      const changed = prev === undefined || !sameThemeState(prev, next)
      currentTheme = next
      if (changed) notifyTheme()
      return
    }
    const next = makeThemeState(nextPreference)
    const changed = prev === undefined || !sameThemeState(prev, next)
    currentTheme = next
    suppressOsListener = true
    try {
      environment.setColorScheme(next.colorScheme)
    } finally {
      suppressOsListener = false
    }
    if (changed) notifyTheme()
  }

  const viewport = createChannel(
    () => environment.getViewportSize(),
    (onChange) => environment.subscribeViewportSize(onChange),
    sameViewport,
    true,
  )
  const reducedMotion = createChannel(
    () => environment.native?.getReducedMotion() ?? false,
    (onChange) => environment.native?.subscribeReducedMotion(onChange) ?? (() => {}),
    Object.is,
  )

  const variableListeners = new Map<string, Set<() => void>>()
  const variableSubscribersByRef = new WeakMap<readonly string[], (listener: () => void) => Unsubscribe>()
  const variableSubscribersByKey = new Map<string, (listener: () => void) => Unsubscribe>()
  const MAX_VARIABLE_SUBSCRIBER_KEYS = 256

  const subscribeVariables = (names: readonly string[], listener: () => void): Unsubscribe => {
    if (names.length === 0) return () => {}
    for (const name of names) {
      let set = variableListeners.get(name)
      if (set === undefined) {
        set = new Set()
        variableListeners.set(name, set)
      }
      set.add(listener)
    }
    return () => {
      for (const name of names) {
        const set = variableListeners.get(name)
        if (set === undefined) continue
        set.delete(listener)
        if (set.size === 0) variableListeners.delete(name)
      }
    }
  }

  const getVariablesSubscriber = (names: readonly string[]): ((listener: () => void) => Unsubscribe) => {
    const byRef = variableSubscribersByRef.get(names)
    if (byRef !== undefined) return byRef
    const key = names.join('\0')
    let subscriber = variableSubscribersByKey.get(key)
    if (subscriber === undefined) {
      const snapshotNames = [...names]
      subscriber = (listener: () => void) => subscribeVariables(snapshotNames, listener)
      if (variableSubscribersByKey.size >= MAX_VARIABLE_SUBSCRIBER_KEYS) {
        const oldest = variableSubscribersByKey.keys().next().value
        if (oldest !== undefined) variableSubscribersByKey.delete(oldest)
      }
      variableSubscribersByKey.set(key, subscriber)
    }
    variableSubscribersByRef.set(names, subscriber)
    return subscriber
  }

  function notifyVariables(names: Iterable<string>): void {
    const toNotify = new Set<() => void>()
    for (const name of names) {
      const set = variableListeners.get(name)
      if (set !== undefined) {
        for (const fn of set) toNotify.add(fn)
      }
    }
    for (const fn of toNotify) fn()
  }

  return {
    getTheme,
    getColorScheme: () => getTheme().colorScheme,
    setTheme,
    getViewportSize: viewport.get,
    getReducedMotion: reducedMotion.get,
    subscribeTheme,
    subscribeViewport: viewport.subscribe,
    subscribeReducedMotion: reducedMotion.subscribe,
    subscribeVariables,
    getVariablesSubscriber,
    notifyVariables,
  }
}
