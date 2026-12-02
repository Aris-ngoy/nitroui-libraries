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

/** The environment that variants such as `dark:`, `ios:` and `md:` are matched against. */
export interface ResolveContext {
  colorScheme?: ColorScheme
  platform?: Platform
  viewport?: ViewportSize
}

/** What to do with a class NitroWind can't map onto NitroUI. */
export type UnknownClassBehavior = 'warn' | 'ignore' | 'throw'

/** Which context channels a class string depends on. */
export interface ClassDependencies {
  readonly colorScheme: boolean
  /** Sorted unique breakpoint widths (in points) tested by this class string. */
  readonly breakpoints: readonly number[]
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
  /** Optional React hook called by the render wrapper to bind to the host root view controller. */
  readonly useRoot?: () => void
  readonly native?: NitroWindNative
}
