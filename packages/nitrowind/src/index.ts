import { useColorScheme as useNitroColorScheme } from 'nitro-ui-renderer'
import { getNitroWind } from './core'
import { getColorScheme, platform } from './environment'
import type { ResolvedClasses } from './types'

export { cn, configure, createNitroWind, getNitroWind, type NitroWind, type NitroWindConfig } from './core'
export { mergeClassProps } from './props'
export { formatColor, parseColor, withAlpha, type PackedColor } from './color'
export { createTheme, tailwindTheme } from './theme'
export type * from './theme/types'
export type * from './types'

/**
 * Compiles classes to `{ layout, style, text }` outside of JSX, for example to pass
 * `tw('p-4').layout` to a component that takes NitroUI props.
 * `dark:` and `light:` use the color scheme at call time; prefer {@linkcode useTw} in components.
 */
export function tw(className: string | null | undefined): ResolvedClasses {
  const nitroWind = getNitroWind()
  const colorScheme = nitroWind.dependsOnColorScheme(className) ? getColorScheme() : undefined
  return nitroWind.resolve(className, { platform, colorScheme })
}

/** Compiles classes in a component and re-renders when the color scheme changes. */
export function useTw(className: string | null | undefined): ResolvedClasses {
  const colorScheme = useNitroColorScheme()
  return getNitroWind().resolve(className, { platform, colorScheme })
}

declare module 'nitro-ui-renderer' {
  interface ViewPropsExtension {
    /** Tailwind classes, compiled by NitroWind into `layout`, `style` and text props. */
    className?: string
  }
}
