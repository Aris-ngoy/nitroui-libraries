import { useSyncExternalStore } from 'react'
import { getNitroWind } from './core'
import { useNitroWindScope, type NitroWindScopeValue } from './scope'
import type { ResolveContext, ResolvedClasses, ThemeState } from './types'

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
  const scope = useScope ? useScope() : useStore === useSyncExternalStore ? useNitroWindScope() : null
  const deps = nitroWind.dependencies(className)
  const scopedTheme = scope?.theme
  const scopedColorScheme = scope?.colorScheme
  const needsTheme = deps.colorScheme || deps.themes.length > 0 || deps.variables.length > 0
  const needsStoreTheme = needsTheme && scopedTheme === undefined
  const usesViewport = deps.breakpoints.length > 0 || deps.orientation

  const subscribeTheme = needsStoreTheme ? nitroWind.store.subscribeTheme : noopSubscribe
  const getThemeSnapshot = (): string => {
    if (!needsStoreTheme) return ''
    const { theme, colorScheme } = nitroWind.store.getTheme()
    return nitroWind.signature(className, { theme, colorScheme })
  }

  const subscribeMotion = deps.reducedMotion ? nitroWind.store.subscribeReducedMotion : noopSubscribe
  const getMotionSnapshot = (): boolean => (deps.reducedMotion ? nitroWind.store.getReducedMotion() : false)

  const subscribeViewport = usesViewport ? nitroWind.store.subscribeViewport : noopSubscribe
  const getViewportSnapshot = (): string =>
    usesViewport ? nitroWind.signature(className, { viewport: nitroWind.store.getViewportSize() }) : ''

  useStore(subscribeTheme, getThemeSnapshot, getThemeSnapshot)
  useStore(subscribeMotion, getMotionSnapshot, getMotionSnapshot)
  useStore(subscribeViewport, getViewportSnapshot, getViewportSnapshot)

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
  }

  return nitroWind.resolve(className, context)
}

/** Returns `{ theme, colorScheme, preference }` and re-renders when the active theme changes. */
export function useTheme(useStore: UseSyncStore = useSyncExternalStore): ThemeState {
  const nitroWind = getNitroWind()
  return useStore(nitroWind.store.subscribeTheme, nitroWind.store.getTheme, nitroWind.store.getTheme)
}
