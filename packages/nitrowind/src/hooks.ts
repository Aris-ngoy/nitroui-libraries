import { useSyncExternalStore } from 'react'
import { getNitroWind, getScopedCSSVariable, variablesUseViewport } from './core'
import { type NitroWindScopeValue, useNitroWindScope } from './scope'
import type { CSSVariableName, ResolveContext, ResolvedClasses, ThemeState } from './types'

export type UseSyncStore = <T>(
  subscribe: (onStoreChange: () => void) => () => void,
  getSnapshot: () => T,
  getServerSnapshot?: () => T,
) => T

export type UseScope = () => NitroWindScopeValue | null

const noopSubscribe: (onStoreChange: () => void) => () => void = () => () => {}

/**
 * Shared hook used by `NitroWindContext` and `useTw`.
 * Hooks run in a fixed order so adding or removing reactive classes never remounts a view.
 */
export function useResolvedClasses(
  className: string | null | undefined,
  useStore: UseSyncStore = useSyncExternalStore,
  useScope?: UseScope,
): ResolvedClasses {
  const nitroWind = getNitroWind()
  nitroWind.environment.useRoot?.()
  // biome-ignore lint/correctness/useHookAtTopLevel: `useStore` and `useScope` are fixed per caller, so the same hook runs on every render.
  const scope = useScope ? useScope() : useStore === useSyncExternalStore ? useNitroWindScope() : null
  const deps = nitroWind.dependencies(className)
  const scopedTheme = scope?.theme
  const scopedColorScheme = scope?.colorScheme
  const scopedVariables = scope?.variables
  const needsTheme = deps.colorScheme || deps.themes.length > 0 || deps.variables.length > 0
  const needsStoreTheme = needsTheme && scopedTheme === undefined
  const usesVariables = deps.variables.length > 0
  const layers = usesVariables && scopedVariables !== undefined ? scopedVariables.getLayers() : undefined
  const varsUseViewport =
    usesVariables &&
    variablesUseViewport(
      nitroWind,
      deps.variables,
      scopedTheme ?? nitroWind.store.getTheme().theme,
      layers?.inner,
      layers?.outer,
    )
  const usesViewport = deps.breakpoints.length > 0 || deps.orientation || deps.viewport || varsUseViewport

  const subscribeTheme = needsStoreTheme ? nitroWind.store.subscribeTheme : noopSubscribe
  const getThemeSnapshot = (): string => {
    if (!needsStoreTheme) return ''
    const { theme, colorScheme } = nitroWind.store.getTheme()
    const currentLayers = scopedVariables?.getLayers()
    return nitroWind.signature(className, {
      theme,
      colorScheme,
      variables: currentLayers?.inner,
      outerVariables: currentLayers?.outer,
    })
  }

  const subscribeMotion = deps.reducedMotion ? nitroWind.store.subscribeReducedMotion : noopSubscribe
  const getMotionSnapshot = (): boolean => (deps.reducedMotion ? nitroWind.store.getReducedMotion() : false)

  const subscribeViewport = usesViewport ? nitroWind.store.subscribeViewport : noopSubscribe
  const getViewportSnapshot = (): string => {
    if (!usesViewport) return ''
    if (!usesVariables) return nitroWind.signature(className, { viewport: nitroWind.store.getViewportSize() })
    const { theme, colorScheme } =
      scopedTheme !== undefined ? { theme: scopedTheme, colorScheme: scopedColorScheme } : nitroWind.store.getTheme()
    const currentLayers = scopedVariables?.getLayers()
    return nitroWind.signature(className, {
      theme,
      colorScheme,
      viewport: nitroWind.store.getViewportSize(),
      variables: currentLayers?.inner,
      outerVariables: currentLayers?.outer,
    })
  }

  const subscribeVariables = usesVariables
    ? nitroWind.store.getVariablesSubscriber(deps.variables, scopedTheme)
    : noopSubscribe
  const subscribeScopedVariables =
    usesVariables && scopedVariables !== undefined ? scopedVariables.getSubscriber(scopedTheme) : noopSubscribe
  const getVariablesSnapshot = (): string => {
    if (!usesVariables) return ''
    const { theme, colorScheme } =
      scopedTheme !== undefined ? { theme: scopedTheme, colorScheme: scopedColorScheme } : nitroWind.store.getTheme()
    const currentLayers = scopedVariables?.getLayers()
    return nitroWind.signature(className, {
      theme,
      colorScheme,
      variables: currentLayers?.inner,
      outerVariables: currentLayers?.outer,
    })
  }

  useStore(subscribeTheme, getThemeSnapshot, getThemeSnapshot)
  useStore(subscribeMotion, getMotionSnapshot, getMotionSnapshot)
  useStore(subscribeViewport, getViewportSnapshot, getViewportSnapshot)
  useStore(subscribeVariables, getVariablesSnapshot, getVariablesSnapshot)
  useStore(subscribeScopedVariables, getVariablesSnapshot, getVariablesSnapshot)

  const currentLayers = usesVariables && scopedVariables !== undefined ? scopedVariables.getLayers() : undefined
  const context: ResolveContext = {
    platform: nitroWind.environment.platform,
    ...(needsTheme
      ? scopedTheme !== undefined
        ? { theme: scopedTheme, colorScheme: scopedColorScheme }
        : (() => {
            const { theme, colorScheme } = nitroWind.store.getTheme()
            return { theme, colorScheme }
          })()
      : undefined),
    ...(deps.reducedMotion ? { reducedMotion: nitroWind.store.getReducedMotion() } : undefined),
    ...(usesViewport ? { viewport: nitroWind.store.getViewportSize() } : undefined),
    ...(currentLayers !== undefined
      ? { variables: currentLayers.inner, outerVariables: currentLayers.outer }
      : undefined),
  }

  return nitroWind.resolve(className, context)
}

/** Returns `{ theme, colorScheme, preference }` and re-renders when the active theme changes. */
export function useTheme(useStore: UseSyncStore = useSyncExternalStore): ThemeState {
  const nitroWind = getNitroWind()
  return useStore(nitroWind.store.subscribeTheme, nitroWind.store.getTheme, nitroWind.store.getTheme)
}

/** Internal helper behind `useCSSVariable` allowing store/scope injection in unit tests. */
export function useCSSVariableWithStore(
  nameOrNames: CSSVariableName | readonly CSSVariableName[],
  useStore: UseSyncStore = useSyncExternalStore,
  useScope?: UseScope,
): string | undefined | (string | undefined)[] {
  const nitroWind = getNitroWind()
  // biome-ignore lint/correctness/useHookAtTopLevel: `useStore` and `useScope` are fixed per caller, so the same hook runs on every render.
  const scope = useScope ? useScope() : useStore === useSyncExternalStore ? useNitroWindScope() : null
  const scopedTheme = scope?.theme
  const scopedVariables = scope?.variables
  const isList = Array.isArray(nameOrNames)
  const names = isList ? (nameOrNames as readonly string[]) : [nameOrNames as string]

  const readSnapshot = (): string => {
    const theme = scopedTheme ?? nitroWind.store.getTheme().theme
    if (names.length === 0) return ''
    const layers = scopedVariables?.getLayers()
    let out = ''
    for (let i = 0; i < names.length; i++) {
      const val = getScopedCSSVariable(nitroWind, names[i]! as CSSVariableName, theme, layers?.inner, layers?.outer)
      if (i > 0) out += '\x01'
      out += val === undefined ? '\x00u' : `\x00s${val}`
    }
    return out
  }

  const subscribeTheme = scopedTheme === undefined && names.length > 0 ? nitroWind.store.subscribeTheme : noopSubscribe
  const subscribeVariables =
    names.length > 0 ? nitroWind.store.getVariablesSubscriber(names, scopedTheme) : noopSubscribe
  const subscribeScopedVariables =
    names.length > 0 && scopedVariables !== undefined ? scopedVariables.getSubscriber(scopedTheme) : noopSubscribe

  useStore(subscribeTheme, readSnapshot, readSnapshot)
  useStore(subscribeVariables, readSnapshot, readSnapshot)
  useStore(subscribeScopedVariables, readSnapshot, readSnapshot)

  const theme = scopedTheme ?? nitroWind.store.getTheme().theme
  const layers = scopedVariables?.getLayers()
  if (!isList) {
    return getScopedCSSVariable(nitroWind, nameOrNames as CSSVariableName, theme, layers?.inner, layers?.outer)
  }
  return names.map((name) =>
    getScopedCSSVariable(nitroWind, name as CSSVariableName, theme, layers?.inner, layers?.outer),
  )
}

/**
 * Returns the expanded value(s) of one or more CSS variables for the active (or scoped) theme,
 * and re-renders when any of those variables change.
 */
export function useCSSVariable(name: CSSVariableName): string | undefined
export function useCSSVariable<const T extends readonly CSSVariableName[]>(
  names: T,
): { -readonly [K in keyof T]: string | undefined }
export function useCSSVariable(
  nameOrNames: CSSVariableName | readonly CSSVariableName[],
): string | undefined | (string | undefined)[] {
  return useCSSVariableWithStore(nameOrNames)
}
