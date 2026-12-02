import type { ImageStyleProps, LayoutLength, StyleProps, TextProps, ViewProps } from 'nitro-ui-renderer'

export type { LayoutLength }

/** NitroUI's `layout` prop. */
export type LayoutProps = NonNullable<ViewProps['layout']>

/** NitroUI's `style` prop, including the `View`-only and `Image`-only keys. */
export type StyleOutput = StyleProps & Pick<ImageStyleProps, 'tintColor' | 'filter'>

/** Typography props that live directly on NitroUI's `Text`. */
export type TextOutput = Pick<
  TextProps,
  'color' | 'fontSize' | 'fontWeight' | 'lineHeight' | 'textAlign' | 'numberOfLines' | 'ellipsizeMode'
>

/** What a class string compiles to. Empty groups are omitted. */
export interface ResolvedClasses {
  layout?: LayoutProps
  style?: StyleOutput
  text?: TextOutput
}

export type ColorScheme = 'light' | 'dark'
export type Platform = 'ios' | 'android'

/**
 * Augment this interface via module declaration merging to type custom theme names:
 * ```ts
 * declare module 'nitrowind' {
 *   interface NitroWindThemes {
 *     premium: true
 *     ocean: true
 *   }
 * }
 * ```
 */
export interface NitroWindThemes {}

export type BuiltInThemeName = 'light' | 'dark'
export type ThemeName = BuiltInThemeName | (keyof NitroWindThemes & string)
export type ThemePreference = ThemeName | 'system'

/** Registration options for a named theme. */
export interface ThemeDefinition {
  readonly colorScheme: ColorScheme
}

/** Snapshot of the active theme, its color scheme, and the configured preference. */
export interface ThemeState {
  readonly theme: ThemeName
  readonly colorScheme: ColorScheme
  readonly preference: ThemePreference
}

/** The environment that variants such as `dark:`, `ios:` and `<theme>:` are matched against. */
export interface ResolveContext {
  theme?: ThemeName | (string & {})
  colorScheme?: ColorScheme
  platform?: Platform
}

/** What to do with a class NitroWind can't map onto NitroUI. */
export type UnknownClassBehavior = 'warn' | 'ignore' | 'throw'

/** Which context channels a class string depends on. */
export interface ClassDependencies {
  readonly colorScheme: boolean
  readonly themes: readonly string[]
}

export interface ViewportSize {
  readonly width: number
  readonly height: number
}

export type Unsubscribe = () => void

/** Optional native capabilities provided by `nitrowind-native`. */
export interface NitroWindNative {}

/** Platform and runtime signals injected into a NitroWind instance. */
export interface NitroWindEnvironment {
  readonly platform: Platform
  getColorScheme(): ColorScheme
  setColorScheme(colorScheme: ColorScheme | 'auto'): void
  subscribeColorScheme(listener: (colorScheme: ColorScheme) => void): Unsubscribe
  getViewportSize(): ViewportSize | undefined
  subscribeViewportSize(listener: (size: ViewportSize) => void): Unsubscribe
  readonly native?: NitroWindNative
}
