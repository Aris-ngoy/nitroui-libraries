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
  const deps = nitroWind.dependencies(className)

  const subscribeTheme = deps.colorScheme ? nitroWind.store.subscribeTheme : noopSubscribe
  const getThemeSnapshot = (): string =>
    deps.colorScheme ? nitroWind.signature(className, { colorScheme: nitroWind.store.getColorScheme() }) : ''

  useStore(subscribeTheme, getThemeSnapshot, getThemeSnapshot)

  const context: ResolveContext = deps.colorScheme
    ? { platform: nitroWind.environment.platform, colorScheme: nitroWind.store.getColorScheme() }
    : { platform: nitroWind.environment.platform }

  return nitroWind.resolve(className, context)
}
