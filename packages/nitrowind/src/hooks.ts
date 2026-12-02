import { useSyncExternalStore } from 'react'
import { getNitroWind } from './core'
import type { ResolveContext, ResolvedClasses } from './types'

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
  const usesViewport = deps.breakpoints.length > 0

  const subscribeTheme = deps.colorScheme ? nitroWind.store.subscribeTheme : noopSubscribe
  const getThemeSnapshot = (): string =>
    deps.colorScheme ? nitroWind.signature(className, { colorScheme: nitroWind.store.getColorScheme() }) : ''
  useStore(subscribeTheme, getThemeSnapshot, getThemeSnapshot)

  const subscribeViewport = usesViewport ? nitroWind.store.subscribeViewport : noopSubscribe
  const getViewportSnapshot = (): string =>
    usesViewport ? nitroWind.signature(className, { viewport: nitroWind.store.getViewportSize() }) : ''
  useStore(subscribeViewport, getViewportSnapshot, getViewportSnapshot)

  const context: ResolveContext = {
    platform: nitroWind.environment.platform,
    ...(deps.colorScheme ? { colorScheme: nitroWind.store.getColorScheme() } : {}),
    ...(usesViewport ? { viewport: nitroWind.store.getViewportSize() } : {}),
  }

  return nitroWind.resolve(className, context)
}
