import { useSyncExternalStore } from 'react'
import { getNitroWind } from './core'
import type { ResolveContext, ResolvedClasses, ThemeState } from './types'

export type UseSyncStore = <T>(
  subscribe: (onStoreChange: () => void) => () => void,
  getSnapshot: () => T,
  getServerSnapshot?: () => T,
) => T

const noopSubscribe: (onStoreChange: () => void) => () => void = () => () => {}

/**
 * Shared hook used by `NitroWindContext` and `useTw`.
 * Hooks run in a fixed order so adding or removing reactive classes never remounts a view.
 */
export function useResolvedClasses(
  className: string | null | undefined,
  useStore: UseSyncStore = useSyncExternalStore,
): ResolvedClasses {
  const nitroWind = getNitroWind()
  nitroWind.environment.useRoot?.()
  const deps = nitroWind.dependencies(className)
  const needsTheme = deps.colorScheme || deps.themes.length > 0 || deps.variables.length > 0
  const usesViewport = deps.breakpoints.length > 0

  const subscribeTheme = needsTheme ? nitroWind.store.subscribeTheme : noopSubscribe
  const getThemeSnapshot = (): string => {
    if (!needsTheme) return ''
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
      ? (() => {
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
