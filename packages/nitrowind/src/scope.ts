import { createContext, createElement, useContext, useMemo, type ReactElement, type ReactNode } from 'react'
import { getNitroWind } from './core'
import type { ColorScheme, ThemeName } from './types'

/**
 * Memoized scope value shared by `ScopedTheme` and (later) `ScopedVariables`.
 * Stored in a single React context so scoped subtrees pay one context lookup.
 */
export interface NitroWindScopeValue {
  readonly theme?: ThemeName
  readonly colorScheme?: ColorScheme
}

export const ScopeContext = createContext<NitroWindScopeValue | null>(null)

/** Reads the nearest NitroWind scope, or `null` outside any scope. */
export function useNitroWindScope(): NitroWindScopeValue | null {
  return useContext(ScopeContext)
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
