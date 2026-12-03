import { registerNitroUIEnvironment } from './environment'
import { useCSSVariable, useResolvedClasses, useTheme } from './hooks'
import type { ResolvedClasses } from './types'

registerNitroUIEnvironment()

export { formatColor, type PackedColor, parseColor, withAlpha } from './color'
export {
  cn,
  configure,
  createNitroWind,
  getCSSVariable,
  getNitroWind,
  getTheme,
  type NitroWind,
  type NitroWindConfig,
  setTheme,
  subscribeTheme,
  tw,
  updateCSSVariables,
} from './core'
export {
  type CSSCustomClassDefinition,
  type CSSCustomClassEntry,
  type CSSCustomClassRank,
  type CSSLocation,
  CSSParseError,
  type CSSThemeEntry,
  type CSSTokenNamespace,
  type CSSTokenResets,
  type CSSWarning,
  type CSSWarningCode,
  type NitroWindCSSConfig,
  type ParseCSSOptions,
  parseCSS,
  type ResolvedImport,
} from './css'
export { mergeClassProps } from './props'
export { ScopedTheme, type ScopedThemeProps, ScopedVariables, type ScopedVariablesProps } from './scope'
export type { NitroWindStore } from './store'
export { createTokens, tailwindTokens } from './tokens'
export type * from './tokens/types'
export type * from './types'
export { withNitroWind } from './withNitroWind'
export { useCSSVariable, useTheme }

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
