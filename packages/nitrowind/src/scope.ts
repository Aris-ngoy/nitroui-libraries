import {
  createContext,
  createElement,
  useContext,
  useLayoutEffect,
  useMemo,
  type ReactElement,
  type ReactNode,
} from 'react'
import { getNitroWind } from './core'
import type { CSSVariables, ColorScheme, ThemeName, Unsubscribe } from './types'
import { mergeScopedVariables, referencedVariableNames } from './variables'

/**
 * The merged variables of a variable scope and every variable scope above it.
 * One per mounted `ScopedVariables`, so its identity stays stable while its values change:
 * a change notifies subscribers (classes and `useCSSVariable` calls that read variables)
 * instead of re-rendering every element under the scope through the context.
 */
export interface VariableScope {
  /** The merged variables as frozen plain data. */
  readonly getVariables: () => Readonly<CSSVariables>
  /**
   * Notified when this scope's or any enclosing variable scope's values change, and when
   * `updateCSSVariables` changes a variable that those values read through `var()` in `theme`
   * (or the active global theme when `theme` is omitted).
   */
  readonly subscribe: (listener: () => void, theme?: ThemeName) => Unsubscribe
  /** Referentially stable subscriber for `useSyncExternalStore` in `theme` (or the active global theme). */
  readonly getSubscriber: (theme?: ThemeName) => (listener: () => void) => Unsubscribe
}

interface WritableVariableScope extends VariableScope {
  /**
   * Stores this scope's own values without notifying, so children rendering after this call
   * read them. `ScopedVariables` calls it during render.
   */
  setOwn(own: Readonly<CSSVariables>): void
  /**
   * Notifies subscribers when the own values differ from the last committed ones.
   * `ScopedVariables` calls it in a layout effect, after commit and before paint.
   */
  commit(): void
}

const NO_NAMES: readonly string[] = Object.freeze([])

function sameNames(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((name, i) => name === b[i])
}

/**
 * Memoized scope value shared by `ScopedTheme` and `ScopedVariables`: the scoped theme
 * plus the merged variables. Stored in a single React context so scoped subtrees pay one context lookup.
 */
export interface NitroWindScopeValue {
  readonly theme?: ThemeName
  readonly colorScheme?: ColorScheme
  readonly variables?: VariableScope
}

export const ScopeContext = createContext<NitroWindScopeValue | null>(null)

/** Reads the nearest NitroWind scope, or `null` outside any scope. */
export function useNitroWindScope(): NitroWindScopeValue | null {
  return useContext(ScopeContext)
}

function sameValues(a: Readonly<CSSVariables>, b: Readonly<CSSVariables>): boolean {
  const aKeys = Object.keys(a)
  if (aKeys.length !== Object.keys(b).length) return false
  for (const key of aKeys) {
    if (!Object.prototype.hasOwnProperty.call(b, key)) return false
    if (!Object.is(a[key as keyof CSSVariables], b[key as keyof CSSVariables])) return false
  }
  return true
}

interface ScopeChannel {
  readonly listeners: Set<() => void>
  storeNames: readonly string[]
  unsubscribeStore: Unsubscribe | undefined
}

/** Creates the variable scope behind one `ScopedVariables`, merged over `parent` (innermost wins). */
export function createVariableScope(
  parent: VariableScope | undefined,
  initialOwn: Readonly<CSSVariables>,
): WritableVariableScope {
  let own = initialOwn
  let committed = initialOwn
  let committedNames = referencedVariableNames(committed)
  const channels = new Map<ThemeName | undefined, ScopeChannel>()
  const subscribersByTheme = new Map<ThemeName, (listener: () => void) => Unsubscribe>()
  let mergedFrom: { parent: Readonly<CSSVariables> | undefined; own: Readonly<CSSVariables> } | undefined
  let merged: Readonly<CSSVariables>

  const getVariables = (): Readonly<CSSVariables> => {
    const parentValues = parent?.getVariables()
    if (mergedFrom === undefined || mergedFrom.parent !== parentValues || mergedFrom.own !== own) {
      merged = mergeScopedVariables(parentValues, own)
      mergedFrom = { parent: parentValues, own }
    }
    return merged
  }

  const notifyChannel = (channel: ScopeChannel): void => {
    for (const listener of [...channel.listeners]) listener()
  }

  const notifyAll = (): void => {
    const toNotify = new Set<() => void>()
    for (const channel of channels.values()) {
      for (const listener of channel.listeners) toNotify.add(listener)
    }
    for (const listener of toNotify) listener()
  }

  // A scoped `--brand: var(--accent)` changes when `updateCSSVariables` changes `--accent`, but the
  // store only notifies readers of `--accent`. So, while anyone listens in a theme (or the active
  // theme), the scope listens to the store for the names its own values read in that theme and
  // passes the change on. Enclosing scopes do the same for theirs, and a listener here is also
  // subscribed to each of them.
  const syncChannelStoreSubscription = (theme: ThemeName | undefined, channel: ScopeChannel): void => {
    const names = channel.listeners.size > 0 ? committedNames : NO_NAMES
    if (sameNames(names, channel.storeNames)) return
    channel.unsubscribeStore?.()
    channel.unsubscribeStore =
      names.length > 0
        ? getNitroWind().store.subscribeVariables(names, () => notifyChannel(channel), theme)
        : undefined
    channel.storeNames = names
  }

  const subscribe = (listener: () => void, theme?: ThemeName): Unsubscribe => {
    let channel = channels.get(theme)
    if (channel === undefined) {
      channel = { listeners: new Set(), storeNames: NO_NAMES, unsubscribeStore: undefined }
      channels.set(theme, channel)
    }
    channel.listeners.add(listener)
    const unsubscribeParent = parent?.subscribe(listener, theme)
    syncChannelStoreSubscription(theme, channel)
    return () => {
      channel.listeners.delete(listener)
      unsubscribeParent?.()
      syncChannelStoreSubscription(theme, channel)
      if (channel.listeners.size === 0 && channels.get(theme) === channel) {
        channels.delete(theme)
      }
    }
  }

  const getSubscriber = (theme?: ThemeName): ((listener: () => void) => Unsubscribe) => {
    if (theme === undefined) return subscribe
    let subscriber = subscribersByTheme.get(theme)
    if (subscriber === undefined) {
      subscriber = (listener: () => void) => subscribe(listener, theme)
      subscribersByTheme.set(theme, subscriber)
    }
    return subscriber
  }

  const setOwn = (next: Readonly<CSSVariables>): void => {
    if (next !== own && !sameValues(next, own)) own = next
  }

  const commit = (): void => {
    if (own === committed) return
    const changed = !sameValues(own, committed)
    committed = own
    if (!changed) return
    committedNames = referencedVariableNames(committed)
    for (const [theme, channel] of channels) {
      syncChannelStoreSubscription(theme, channel)
    }
    notifyAll()
  }

  return { getVariables, subscribe, getSubscriber, setOwn, commit }
}

/**
 * Validates that `theme` is a registered theme name (not `'system'`) and returns
 * its resolved `{ theme, colorScheme }`.
 */
export function validateScopedTheme(theme: string): { readonly theme: ThemeName; readonly colorScheme: ColorScheme } {
  if (theme === 'system') {
    throw new Error('[nitrowind] ScopedTheme requires a registered theme name, not "system"')
  }
  const nitroWind = getNitroWind()
  if (!Object.prototype.hasOwnProperty.call(nitroWind.themes, theme)) {
    throw new Error(`[nitrowind] Unregistered theme "${theme}"`)
  }
  return {
    theme: theme as ThemeName,
    colorScheme: nitroWind.themes[theme]!.colorScheme,
  }
}

export interface ScopedThemeProps {
  /** Registered theme name for this subtree (`'system'` is not allowed). */
  readonly theme: ThemeName
  readonly children?: ReactNode
}

/**
 * Renders a subtree in another registered theme without changing the rest of the app
 * or the native color scheme. Inside the scope, `<name>:` matches `theme`, and
 * `dark:` / `light:` match that theme's declared `colorScheme`.
 */
export function ScopedTheme({ theme, children }: ScopedThemeProps): ReactElement {
  const parent = useContext(ScopeContext)
  const validated = validateScopedTheme(theme)
  const value = useMemo<NitroWindScopeValue>(() => {
    if (parent !== null && parent.theme === validated.theme && parent.colorScheme === validated.colorScheme) {
      return parent
    }
    return parent !== null
      ? Object.freeze({ ...parent, theme: validated.theme, colorScheme: validated.colorScheme })
      : Object.freeze({ theme: validated.theme, colorScheme: validated.colorScheme })
  }, [parent, validated.theme, validated.colorScheme])

  return createElement(ScopeContext.Provider, { value }, children)
}

export interface ScopedVariablesProps {
  /** CSS variables to override for this subtree. Nested scopes merge, and the innermost wins. */
  readonly variables: Readonly<CSSVariables>
  readonly children?: ReactNode
}

/**
 * Overrides CSS variables for a subtree. Nested scopes merge and the innermost wins, and
 * scoped variables win over a `ScopedTheme`'s own values. `useTw` and `useCSSVariable` see
 * the scope; `tw()` and `getCSSVariable()` don't. Changing `variables` re-renders only the
 * elements inside that read a variable whose value changed.
 */
export function ScopedVariables({ variables, children }: ScopedVariablesProps): ReactElement {
  const parent = useContext(ScopeContext)
  const parentVariables = parent?.variables
  // One scope per mount (and per enclosing variable scope): the context value stays stable
  // while `variables` changes, so only subscribers whose signature changed re-render.
  const scope = useMemo(() => createVariableScope(parentVariables, variables), [parentVariables])

  // Store this render's values before the children render, so a child that renders now
  // (including one that mounts in this commit) reads them the first time. Subscribers that
  // didn't re-render are notified after commit, before paint.
  scope.setOwn(variables)
  useLayoutEffect(() => {
    scope.commit()
  }, [scope, variables])

  const value = useMemo<NitroWindScopeValue>(
    () => Object.freeze({ ...parent, variables: scope }),
    [parent, scope],
  )

  return createElement(ScopeContext.Provider, { value }, children)
}
