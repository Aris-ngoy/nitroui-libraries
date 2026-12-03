import type { EdgeInsets, ImageStyleProps, LayoutLength, StyleProps, TextProps, ViewProps } from 'nitro-ui-renderer'

export type { EdgeInsets, LayoutLength }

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

/** Describes how a `*ClassName` prop maps its compiled classes onto target component props. */
export interface ClassNameTargetMap {
  /** Target prop name to receive `resolved.layout` (shallow-merged, explicit wins). */
  readonly layout?: string
  /** Target prop name to receive `resolved.style` (shallow-merged, explicit wins). */
  readonly style?: string
  /** When true, `resolved.text` properties are spread onto top-level props (explicit wins). */
  readonly text?: boolean
  /** Target prop name to receive `Partial<EdgeInsets>` extracted from padding utilities (shallow-merged, explicit wins). */
  readonly edgeInsets?: string
}

/** Custom mapper function that turns compiled classes into props to merge onto the wrapped component. */
export type ClassNamePropMapper = (resolved: ResolvedClasses) => Record<string, unknown>

/**
 * Target for a `*ClassName` prop in `withNitroWind(Component, propMapping)`:
 * - `'layout'` or `'style'`: merges the matching group into that prop.
 * - Any other string: merges `{ ...resolved.layout, ...resolved.style }` into that target prop.
 * - `ClassNameTargetMap`: maps `layout`, `style`, `text`, and/or `edgeInsets` to explicit prop names.
 * - `ClassNamePropMapper`: custom function returning props to merge (explicit props win).
 */
export type PropMappingTarget = string | ClassNameTargetMap | ClassNamePropMapper

/** Maps `*ClassName` prop names to their target prop specifications. */
export type PropMapping = Readonly<Record<string, PropMappingTarget>>

/** Props of a component wrapped with `withNitroWind(Component, propMapping)`. */
export type WithNitroWindProps<P, K extends string = never> = P & {
  /** Tailwind classes, compiled by NitroWind into `layout` and `style` props. */
  className?: string
} & Partial<Record<K, string>>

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
// biome-ignore lint/suspicious/noEmptyInterface: users augment it through declaration merging.
export interface NitroWindThemes {}

export type BuiltInThemeName = 'light' | 'dark'
export type ThemeName = BuiltInThemeName | (keyof NitroWindThemes & string)
export type ThemePreference = ThemeName | 'system'

/**
 * Augment this interface via module declaration merging to type custom CSS variable names:
 * ```ts
 * declare module 'nitrowind' {
 *   interface NitroWindVariables {
 *     '--brand': string
 *     '--radius-card': number | string
 *   }
 * }
 * ```
 */
// biome-ignore lint/suspicious/noEmptyInterface: users augment it through declaration merging.
export interface NitroWindVariables {}

export type CSSVariableValue = string | number
export type CSSVariableName = (keyof NitroWindVariables & `--${string}`) | (`--${string}` & {})
export type CSSVariables = {
  [K in keyof NitroWindVariables]?: CSSVariableValue
} & {
  [K: `--${string}`]: CSSVariableValue | undefined
}

/** Options for `updateCSSVariables(variables, options)`. */
export interface UpdateCSSVariablesOptions {
  /** Theme to update. Omit to update the shared layer. */
  readonly theme?: ThemeName
}

/** Registration options for a named theme. */
export interface ThemeDefinition {
  readonly colorScheme: ColorScheme
  readonly variables?: Readonly<CSSVariables>
}

/** Snapshot of the active theme, its color scheme, and the configured preference. */
export interface ThemeState {
  readonly theme: ThemeName
  readonly colorScheme: ColorScheme
  readonly preference: ThemePreference
}

/** The environment that variants such as `dark:`, `ios:`, `<theme>:`, `md:`, `portrait:` and `motion-reduce:` are matched against. */
export interface ResolveContext {
  theme?: ThemeName | (string & {})
  colorScheme?: ColorScheme
  platform?: Platform
  reducedMotion?: boolean
  viewport?: ViewportSize
  /** The merged variables of the enclosing variable scopes inside the nearest `ScopedTheme`. They win over the theme's and the shared layer's values. */
  variables?: Readonly<CSSVariables>
  /**
   * The merged variables of variable scopes outside the nearest `ScopedTheme`.
   * The theme's own values win over these; variables not declared by the theme inherit from here
   * before falling back to the shared layer.
   */
  outerVariables?: Readonly<CSSVariables>
}

/** What to do with a class NitroWind can't map onto NitroUI. */
export type UnknownClassBehavior = 'warn' | 'ignore' | 'throw'

/** Which context channels a class string depends on. */
export interface ClassDependencies {
  readonly colorScheme: boolean
  readonly themes: readonly string[]
  readonly reducedMotion: boolean
  /** Sorted unique breakpoint widths (in points) tested by this class string. */
  readonly breakpoints: readonly number[]
  /** Sorted unique CSS variable names read by this class string. */
  readonly variables: readonly string[]
  readonly orientation: boolean
  /** True when the class string uses viewport-relative units (`vw`/`vh`) or `*-screen` sizing. */
  readonly viewport: boolean
}

export interface ViewportSize {
  readonly width: number
  readonly height: number
}

export type Unsubscribe = () => void

export type ThemeTransitionStyle = 'fade' | 'circle' | 'slide' | 'blur'
export type ThemeTransitionDirection = 'left' | 'right'
/** Transition values accepted by `setTheme` and `configure({ transition })`. */
export type ThemeTransition = ThemeTransitionStyle | false

/** A point in root-view coordinates (points on iOS, dp on Android). */
export interface ThemeTransitionPoint {
  readonly x: number
  readonly y: number
}

/** A NitroUI `View` (or any object exposing `getFrameInWindow`) whose center is used as a transition origin. */
export interface ThemeTransitionOriginView {
  getFrameInWindow(): {
    readonly x: number
    readonly y: number
    readonly width: number
    readonly height: number
  }
}

/** Origin for a `'circle'` theme transition: a point in root-view points, or a NitroUI `View`. */
export type ThemeTransitionOrigin = ThemeTransitionPoint | ThemeTransitionOriginView

/** Default transition settings for `configure({ transition })`. */
export interface ThemeTransitionConfig {
  /** Default transition style. Defaults to `false` (no animation). */
  readonly style?: ThemeTransition
  /** Default transition duration in milliseconds. Defaults to `400`. */
  readonly duration?: number
}

/** Per-call options for `setTheme(preference, options)`. */
export interface SetThemeOptions {
  /** Override the configured transition style (`'fade' | 'circle' | 'slide' | 'blur'` or `false` for instant). */
  readonly transition?: ThemeTransition
  /** Override the configured transition duration in milliseconds. */
  readonly duration?: number
  /** Starting point for `'circle'` transitions: a root-view point or a NitroUI `View` (uses its center). */
  readonly origin?: ThemeTransitionOrigin
  /** Slide direction for `'slide'` transitions (`'left'` or `'right'`). Defaults to `'left'`. */
  readonly direction?: ThemeTransitionDirection
}

export interface CaptureCoverOptions {
  readonly style: ThemeTransitionStyle
  readonly duration: number
  readonly origin?: ThemeTransitionPoint
  readonly direction?: ThemeTransitionDirection
}

/** Optional native capabilities provided by `nitrowind-native`. */
export interface NitroWindNative {
  /** Package version of `nitrowind-native`, checked against `nitrowind` in development. */
  readonly version: string
  /** Whether the user has enabled "reduce motion" in OS settings. */
  getReducedMotion(): boolean
  /** Subscribes to changes in the OS "reduce motion" setting. */
  subscribeReducedMotion(listener: (reducedMotion: boolean) => void): Unsubscribe
  /** Captures the current screen into a native cover overlay before a theme switch. */
  captureCover?(options: CaptureCoverOptions): boolean | Promise<boolean>
  /** Animates the native cover overlay away and removes it. */
  finishCover?(): Promise<void>
  /** Immediately removes any active native cover overlay. */
  cancelCover?(): void
  /** Reports whether a native cover overlay is currently on screen. */
  isCoverActive?(): boolean
}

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
  /** Optional frame scheduler used to wait for commit + paint before animating a cover away. */
  readonly scheduleFrame?: (callback: () => void) => Unsubscribe
  /**
   * Optional safety timeout (ms) before a stuck transition cover is removed automatically. Defaults to `1000`.
   * It applies to each step: the capture, the re-render and scheme change, and the first frame in the new theme.
   * The finish animation gets its duration plus this timeout.
   */
  readonly transitionTimeoutMs?: number
  readonly native?: NitroWindNative
}
