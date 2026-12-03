import { registerNitroUIEnvironment } from './environment'
import { useCSSVariable, useResolvedClasses, useTheme } from './hooks'
import type { ResolvedClasses } from './types'

registerNitroUIEnvironment()

export {
  cn,
  configure,
  createNitroWind,
  getCSSVariable,
  getNitroWind,
  getTheme,
  setTheme,
  subscribeTheme,
  tw,
  updateCSSVariables,
  type NitroWind,
  type NitroWindConfig,
} from './core'
export { useCSSVariable, useTheme }
export { ScopedTheme, ScopedVariables, type ScopedThemeProps, type ScopedVariablesProps } from './scope'
export { mergeClassProps } from './props'
export { withNitroWind } from './withNitroWind'
export { formatColor, parseColor, withAlpha, type PackedColor } from './color'
export { createTokens, tailwindTokens } from './tokens'
export type { NitroWindStore } from './store'
export type * from './tokens/types'
export type * from './types'

/** Compiles classes in a component and re-renders when a channel the classes depend on changes. */
export function useTw(className: string | null | undefined): ResolvedClasses {
  return useResolvedClasses(className)
}

declare module 'nitro-ui-renderer' {
  interface ViewPropsExtension {
    /** Tailwind classes, compiled by NitroWind into `layout`, `style` and text props. */
    className?: string
  }
  interface ListProps<Types> {
    /** Tailwind padding classes (`p-*`, `px-*`, `py-*`, `pt-*`, `pr-*`, `pb-*`, `pl-*`), compiled by NitroWind into `contentPadding`. */
    contentPaddingClassName?: string
  }
}
