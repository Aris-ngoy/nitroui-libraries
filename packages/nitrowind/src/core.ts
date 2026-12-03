/**
 * The platform-independent part of NitroWind: it turns a class string into
 * NitroUI props and never touches native code, so it runs in tests and tools.
 */
import {
  applyCSSTokenResets,
  applyRawDeclaration,
  type CSSCustomClassDefinition,
  type CSSCustomClassEntry,
  CSSParseError,
  classifyRawDeclaration,
  detectCustomClassCycles,
  formatLocation,
  type NitroWindCSSConfig,
  parseCSS,
} from './css'
import { evaluateMathInString, hasMathFunction, hasViewportUnit } from './math'
import { createStore, type NitroWindStore } from './store'
import { createTokens, parseBreakpointLength, type Tokens, type TokensConfig, tailwindTokens } from './tokens'
import { createThemeTransitionController } from './transition'
import type {
  ClassDependencies,
  CSSVariableName,
  CSSVariables,
  NitroWindEnvironment,
  NitroWindNative,
  ResolveContext,
  ResolvedClasses,
  SetThemeOptions,
  ThemeDefinition,
  ThemePreference,
  ThemeState,
  ThemeTransitionConfig,
  UnknownClassBehavior,
  Unsubscribe,
  UpdateCSSVariablesOptions,
} from './types'
import {
  applyUtility,
  classifyUtility,
  createDraft,
  extractUtilityVariableNames,
  finalizeDraft,
  type UtilityConflict,
  utilityUsesViewport,
  type VariableError,
  type VariableResolver,
} from './utilities'
import { createVariableRegistry, extractCSSVariableNames, type VariableRegistry } from './variables'
import { VERSION } from './version'

export interface NitroWindConfig {
  /** CSS stylesheet string or pre-parsed `NitroWindCSSConfig` (from `parseCSS` or `nitrowind/plugin`). */
  css?: string | NitroWindCSSConfig
  /** Design tokens. Groups set here replace Tailwind's; groups under `extend` add to them. */
  tokens?: TokensConfig
  /** Shared CSS variables available to every theme unless overridden by a theme's own `variables`. */
  variables?: Readonly<CSSVariables>
  /** Named themes, each declaring a color scheme and optional CSS variables. `light` and `dark` are built in. */
  themes?: Record<string, ThemeDefinition>
  /** Initial theme preference (`'system'` or a registered theme name). Defaults to `'system'`. */
  initialTheme?: ThemePreference
  /** Default transition settings for `setTheme`. Defaults to `{ style: false, duration: 400 }`. */
  transition?: ThemeTransitionConfig
  /**
   * What to do with classes NitroWind can't map onto NitroUI, such as `grid` or `hover:`.
   * Defaults to `'warn'` in development builds and `'ignore'` in release builds.
   */
  unknownClasses?: UnknownClassBehavior
  /** Optional native capabilities from `nitrowind-native` (reduced motion, animated theme transitions). */
  native?: NitroWindNative
  /** Platform and runtime signals. Defaults to the NitroUI-backed environment. */
  environment?: NitroWindEnvironment
}

export interface NitroWind {
  readonly tokens: Tokens
  readonly themes: Readonly<Record<string, ThemeDefinition>>
  readonly environment: NitroWindEnvironment
  readonly store: NitroWindStore
  /** Switches the active theme preference (`'system'` or a registered theme name). */
  setTheme(preference: ThemePreference, options?: SetThemeOptions): Promise<void>
  /** Returns `{ theme, colorScheme, preference }` for the active theme. */
  getTheme(): ThemeState
  /** Subscribes to theme changes; the listener receives the new `ThemeState`. */
  subscribeTheme(listener: (state: ThemeState) => void): Unsubscribe
  /** Returns the active (or specified) theme's expanded value for a CSS variable, or `undefined` if unset or cyclic. */
  getCSSVariable(name: CSSVariableName, theme?: string): string | undefined
  /** Merges runtime CSS variable updates into the shared layer or a specific theme. */
  updateCSSVariables(variables: Readonly<CSSVariables>, options?: UpdateCSSVariablesOptions): void
  /** Compiles a class string. Results are cached by class string, then by signature. */
  resolve(className: string | null | undefined, context?: ResolveContext): ResolvedClasses
  /** Which context channels the class string depends on, derived from its parse and cached. */
  dependencies(className: string | null | undefined): ClassDependencies
  /** Cache key holding only the context values this class string depends on. */
  signature(className: string | null | undefined, context?: ResolveContext): string
}

const RESERVED_THEME_NAMES = new Set([
  'system',
  'ios',
  'android',
  'sm',
  'md',
  'lg',
  'xl',
  '2xl',
  'portrait',
  'landscape',
  'motion-reduce',
  'motion-safe',
])

function validateThemeName(name: string): void {
  if (!name || /[\s:[\]]/.test(name)) {
    throw new Error(`[nitrowind] Invalid theme name "${name}"`)
  }
  if (RESERVED_THEME_NAMES.has(name) || name.startsWith('min-') || name.startsWith('max-')) {
    throw new Error(`[nitrowind] Theme name "${name}" clashes with a reserved variant name`)
  }
}

function buildThemes(configured?: Record<string, ThemeDefinition>): Readonly<Record<string, ThemeDefinition>> {
  const result: Record<string, ThemeDefinition> = {
    light: Object.freeze({ colorScheme: 'light' }),
    dark: Object.freeze({ colorScheme: 'dark' }),
  }
  if (!configured) return Object.freeze(result)
  for (const [name, definition] of Object.entries(configured)) {
    validateThemeName(name)
    if (name === 'light' && definition.colorScheme !== 'light') {
      throw new Error('[nitrowind] Built-in theme "light" must have colorScheme "light"')
    }
    if (name === 'dark' && definition.colorScheme !== 'dark') {
      throw new Error('[nitrowind] Built-in theme "dark" must have colorScheme "dark"')
    }
    if (definition.colorScheme !== 'light' && definition.colorScheme !== 'dark') {
      throw new Error(`[nitrowind] Invalid colorScheme "${String(definition.colorScheme)}" for theme "${name}"`)
    }
    result[name] = Object.freeze({ ...definition })
  }
  return Object.freeze(result)
}

const VARIANTS: Record<string, (context: ResolveContext) => boolean> = {
  dark: (context) => context.colorScheme === 'dark',
  light: (context) => context.colorScheme !== 'dark',
  ios: (context) => context.platform === 'ios',
  android: (context) => context.platform === 'android',
  portrait: (context) => context.viewport !== undefined && context.viewport.height >= context.viewport.width,
  landscape: (context) => context.viewport !== undefined && context.viewport.width > context.viewport.height,
  'motion-reduce': (context) => context.reducedMotion === true,
  'motion-safe': (context) => context.reducedMotion !== true,
}

const COLOR_SCHEME_VARIANTS = new Set(['dark', 'light'])
const ORIENTATION_VARIANTS = new Set(['portrait', 'landscape'])
const MOTION_VARIANTS = new Set(['motion-reduce', 'motion-safe'])

interface BreakpointCondition {
  readonly kind: 'min' | 'max'
  readonly value: number
}

export interface BreakpointRank {
  /** 0 for max-only classes (applied first), 1 for min classes (applied after max-only). */
  readonly group: 0 | 1
  /** For max-only: -minMax (larger max first, smaller max wins). For min: maxMin (smaller min first, larger min wins). */
  readonly primary: number
  /** 1 when a min class also has a max bound (e.g. `md:max-xl:`), 0 otherwise. */
  readonly hasMax: 0 | 1
  /** Secondary tie-breaker for min+max ranges: -minMax (tighter upper bound wins). */
  readonly secondary: number
}

export interface ClassPrecedence {
  /** 0 = component (@layer components / top-level .class), 1 = utility (built-in / @utility). Defaults to 1. */
  readonly rank?: 0 | 1
  /** 0 = unconditional/scheme/platform/orientation/motion, 1 = breakpoint, 2 = theme-name. */
  readonly tier: 0 | 1 | 2
  readonly breakpointRank: BreakpointRank | null
  readonly position: number
}

/**
 * Precedence sort comparator: earlier classes are applied first, later classes win.
 * Utility rank (1) beats component rank (0). Within each rank, Tier 2 (theme-name) beats
 * Tier 1 (breakpoint), which beats Tier 0 (unconditional/other). Inside Tier 1 (and Tier 2),
 * `max-*` sort largest-first, then `min` sort smallest-first.
 */
export function compareClassPrecedence(a: ClassPrecedence, b: ClassPrecedence): number {
  const rankA = a.rank ?? 1
  const rankB = b.rank ?? 1
  if (rankA !== rankB) return rankA - rankB
  if (a.tier !== b.tier) return a.tier - b.tier
  if (a.breakpointRank !== b.breakpointRank) {
    if (a.breakpointRank === null) return -1
    if (b.breakpointRank === null) return 1
    if (a.breakpointRank.group !== b.breakpointRank.group) return a.breakpointRank.group - b.breakpointRank.group
    if (a.breakpointRank.primary !== b.breakpointRank.primary)
      return a.breakpointRank.primary - b.breakpointRank.primary
    if (a.breakpointRank.hasMax !== b.breakpointRank.hasMax) return a.breakpointRank.hasMax - b.breakpointRank.hasMax
    if (a.breakpointRank.secondary !== b.breakpointRank.secondary) {
      return a.breakpointRank.secondary - b.breakpointRank.secondary
    }
  }
  return a.position - b.position
}

function hasOwn(record: Record<string, number>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key)
}

function parseBreakpointVariant(variant: string, breakpoints: Record<string, number>): BreakpointCondition | null {
  if (variant.startsWith('min-[') && variant.endsWith(']')) {
    const value = parseBreakpointLength(variant.slice(5, -1))
    return value === null ? null : { kind: 'min', value }
  }
  if (variant.startsWith('max-[') && variant.endsWith(']')) {
    const value = parseBreakpointLength(variant.slice(5, -1))
    return value === null ? null : { kind: 'max', value }
  }
  if (variant.startsWith('max-')) {
    const name = variant.slice(4)
    return hasOwn(breakpoints, name) ? { kind: 'max', value: breakpoints[name]! } : null
  }
  if (variant.startsWith('min-')) {
    const name = variant.slice(4)
    return hasOwn(breakpoints, name) ? { kind: 'min', value: breakpoints[name]! } : null
  }
  if (hasOwn(breakpoints, variant)) {
    return { kind: 'min', value: breakpoints[variant]! }
  }
  return null
}

function computeBreakpointRank(conditions: readonly BreakpointCondition[]): BreakpointRank | null {
  if (conditions.length === 0) return null
  let maxMin = -Infinity
  let minMax = Infinity
  for (const cond of conditions) {
    if (cond.kind === 'min' && cond.value > maxMin) maxMin = cond.value
    if (cond.kind === 'max' && cond.value < minMax) minMax = cond.value
  }
  const hasMin = maxMin !== -Infinity
  const hasMax = minMax !== Infinity
  if (!hasMin) {
    return { group: 0, primary: -minMax, hasMax: 1, secondary: 0 }
  }
  return { group: 1, primary: maxMin, hasMax: hasMax ? 1 : 0, secondary: hasMax ? -minMax : 0 }
}

interface ParsedClass extends ClassPrecedence {
  readonly rank: 0 | 1
  readonly kind: 'utility' | 'declaration'
  raw: string
  variants: string[]
  breakpoints: BreakpointCondition[]
  themeVariants: string[]
  otherVariants: string[]
  unknownVariant: string | null
  utility: string
  property?: string
  value?: string
  variables: string[]
  usesViewport: boolean
}

/** Splits `dark:ios:!bg-red-500` into variant prefixes and the bare utility, ignoring `:` inside brackets or parentheses. */
function splitRawClass(raw: string): [variants: string[], utility: string] {
  const parts: string[] = []
  let bracketDepth = 0
  let parenDepth = 0
  let start = 0
  for (let i = 0; i < raw.length; i++) {
    const char = raw[i]
    if (char === '[') bracketDepth++
    else if (char === ']') bracketDepth = Math.max(0, bracketDepth - 1)
    else if (char === '(') parenDepth++
    else if (char === ')') parenDepth = Math.max(0, parenDepth - 1)
    else if (char === ':' && bracketDepth === 0 && parenDepth === 0) {
      parts.push(raw.slice(start, i))
      start = i + 1
    }
  }
  let utility = raw.slice(start)
  // Important modifiers have no meaning here: later classes already win.
  if (utility.startsWith('!')) utility = utility.slice(1)
  else if (utility.endsWith('!')) utility = utility.slice(0, -1)
  return [parts, utility]
}

function classifyVariants(
  variants: readonly string[],
  tokens: Tokens,
  customThemeNames: ReadonlySet<string>,
): {
  breakpoints: BreakpointCondition[]
  themeVariants: string[]
  otherVariants: string[]
  unknownVariant: string | null
  breakpointRank: BreakpointRank | null
  tier: 0 | 1 | 2
} {
  const bpConditions: BreakpointCondition[] = []
  const themeVariants: string[] = []
  const otherVariants: string[] = []
  let unknownVariant: string | null = null

  for (const variant of variants) {
    if (VARIANTS[variant] !== undefined) {
      otherVariants.push(variant)
    } else if (customThemeNames.has(variant)) {
      themeVariants.push(variant)
    } else {
      const bp = parseBreakpointVariant(variant, tokens.breakpoints)
      if (bp !== null) {
        bpConditions.push(bp)
      } else if (unknownVariant === null) {
        unknownVariant = variant
      }
    }
  }

  const breakpointRank = computeBreakpointRank(bpConditions)
  const tier: 0 | 1 | 2 = themeVariants.length > 0 ? 2 : breakpointRank !== null ? 1 : 0
  return { breakpoints: bpConditions, themeVariants, otherVariants, unknownVariant, breakpointRank, tier }
}

function buildParsedUtility(
  raw: string,
  variants: string[],
  utility: string,
  rank: 0 | 1,
  position: number,
  tokens: Tokens,
  customThemeNames: ReadonlySet<string>,
): ParsedClass {
  const classified = classifyVariants(variants, tokens, customThemeNames)
  return {
    kind: 'utility',
    raw,
    variants,
    ...classified,
    utility,
    variables: extractUtilityVariableNames(utility, tokens),
    usesViewport: utilityUsesViewport(utility),
    rank,
    position,
  }
}

function buildParsedDeclaration(
  raw: string,
  variants: string[],
  property: string,
  value: string,
  rank: 0 | 1,
  position: number,
  tokens: Tokens,
  customThemeNames: ReadonlySet<string>,
): ParsedClass {
  const classified = classifyVariants(variants, tokens, customThemeNames)
  return {
    kind: 'declaration',
    raw,
    variants,
    ...classified,
    utility: '',
    property,
    value,
    variables: extractCSSVariableNames(value),
    usesViewport: hasViewportUnit(value),
    rank,
    position,
  }
}

function expandCustomClassEntries(
  entries: readonly CSSCustomClassEntry[],
  rawOrigin: string,
  enclosingVariants: readonly string[],
  rank: 0 | 1,
  tokens: Tokens,
  customThemeNames: ReadonlySet<string>,
  customClasses: Readonly<Record<string, CSSCustomClassDefinition>>,
  out: ParsedClass[],
  visiting: Set<string>,
): void {
  for (const entry of entries) {
    if (entry.kind === 'variant') {
      expandCustomClassEntries(
        entry.entries,
        rawOrigin,
        [...enclosingVariants, entry.variant],
        rank,
        tokens,
        customThemeNames,
        customClasses,
        out,
        visiting,
      )
      continue
    }
    if (entry.kind === 'declaration') {
      out.push(
        buildParsedDeclaration(
          `${rawOrigin} (${entry.property}: ${entry.value})`,
          [...enclosingVariants],
          entry.property,
          entry.value,
          rank,
          out.length,
          tokens,
          customThemeNames,
        ),
      )
      continue
    }
    if (entry.kind === 'apply') {
      for (const applied of entry.classes) {
        const [applyVariants, applyUtility] = splitRawClass(applied)
        const combinedVariants = [...enclosingVariants, ...applyVariants]
        if (Object.prototype.hasOwnProperty.call(customClasses, applyUtility)) {
          if (visiting.has(applyUtility)) continue
          visiting.add(applyUtility)
          expandCustomClassEntries(
            customClasses[applyUtility]!.entries,
            rawOrigin,
            combinedVariants,
            rank,
            tokens,
            customThemeNames,
            customClasses,
            out,
            visiting,
          )
          visiting.delete(applyUtility)
        } else {
          out.push(
            buildParsedUtility(
              `${rawOrigin} (@apply ${applied})`,
              combinedVariants,
              applyUtility,
              rank,
              out.length,
              tokens,
              customThemeNames,
            ),
          )
        }
      }
    }
  }
}

function parseClassList(
  className: string,
  tokens: Tokens,
  customThemeNames: ReadonlySet<string>,
  customClasses: Readonly<Record<string, CSSCustomClassDefinition>> | undefined,
): ParsedClass[] {
  const out: ParsedClass[] = []
  for (const raw of className.split(/\s+/)) {
    if (!raw) continue
    const [variants, utility] = splitRawClass(raw)
    if (customClasses !== undefined && Object.prototype.hasOwnProperty.call(customClasses, utility)) {
      const outerClassified = classifyVariants(variants, tokens, customThemeNames)
      if (outerClassified.unknownVariant !== null) {
        out.push(buildParsedUtility(raw, variants, utility, 1, out.length, tokens, customThemeNames))
        continue
      }
      const def = customClasses[utility]!
      const rank: 0 | 1 = def.rank === 'utility' ? 1 : 0
      const visiting = new Set<string>([utility])
      expandCustomClassEntries(def.entries, raw, variants, rank, tokens, customThemeNames, customClasses, out, visiting)
      continue
    }
    out.push(buildParsedUtility(raw, variants, utility, 1, out.length, tokens, customThemeNames))
  }
  return out.sort(compareClassPrecedence)
}

function isDevelopment(): boolean {
  const dev = (globalThis as { __DEV__?: boolean }).__DEV__
  return dev !== false
}

const EMPTY: ResolvedClasses = Object.freeze({})
const EMPTY_STRINGS: readonly string[] = Object.freeze([])
const EMPTY_NUMBERS: readonly number[] = Object.freeze([])
const NO_DEPENDENCIES: ClassDependencies = Object.freeze({
  colorScheme: false,
  themes: EMPTY_STRINGS,
  reducedMotion: false,
  breakpoints: EMPTY_NUMBERS,
  variables: EMPTY_STRINGS,
  orientation: false,
  viewport: false,
})
const MAX_SIGNATURES_PER_CLASS = 16

function freezeResult(draft: ReturnType<typeof createDraft>): ResolvedClasses {
  const result: ResolvedClasses = {}
  if (Object.keys(draft.layout).length > 0) result.layout = Object.freeze(draft.layout)
  if (Object.keys(draft.style).length > 0) result.style = Object.freeze(draft.style)
  if (Object.keys(draft.text).length > 0) result.text = Object.freeze(draft.text)
  return Object.freeze(result)
}

const FALLBACK_ENVIRONMENT: NitroWindEnvironment = {
  platform: 'ios',
  getColorScheme: () => 'light',
  setColorScheme: () => {},
  subscribeColorScheme: () => () => {},
  getViewportSize: () => undefined,
  subscribeViewportSize: () => () => {},
  native: undefined,
}

let defaultEnvironment: NitroWindEnvironment = FALLBACK_ENVIRONMENT
/** Each instance's variable registry, for internal callers that need more than the public interface. */
const registries = new WeakMap<NitroWind, VariableRegistry>()
/** Each instance's CSS custom classes, for `cn()` precedence and deduplication. */
const customClassesByInstance = new WeakMap<NitroWind, Readonly<Record<string, CSSCustomClassDefinition>>>()
let configured = false

function mergeThemesWithCSS(
  cssConfig: NitroWindCSSConfig | undefined,
  jsThemes: Record<string, ThemeDefinition> | undefined,
): Record<string, ThemeDefinition> | undefined {
  const cssThemes = cssConfig?.themes
  if (!cssThemes || Object.keys(cssThemes).length === 0) return jsThemes

  const merged: Record<string, ThemeDefinition> = {}
  const allNames = new Set([...Object.keys(cssThemes), ...Object.keys(jsThemes ?? {})])
  for (const name of allNames) {
    const cssEntry = cssThemes[name]
    const jsEntry = jsThemes?.[name]
    const colorScheme =
      jsEntry?.colorScheme ??
      cssEntry?.colorScheme ??
      (name === 'light' ? 'light' : name === 'dark' ? 'dark' : undefined)
    if (colorScheme === undefined) {
      const message = `Custom theme "@variant ${name}" must declare "color-scheme: light;" or "color-scheme: dark;" (or provide colorScheme in JS themes)`
      if (cssEntry?.location) {
        throw new CSSParseError(message, cssEntry.location)
      }
      throw new Error(`[nitrowind] ${message}`)
    }
    const variables =
      cssEntry?.variables || jsEntry?.variables ? { ...cssEntry?.variables, ...jsEntry?.variables } : undefined
    merged[name] = variables !== undefined ? { colorScheme, variables } : { colorScheme }
  }
  return merged
}

/** Creates an independent NitroWind instance with its own tokens, themes, store and caches. */
export function createNitroWind(config: NitroWindConfig = {}): NitroWind {
  const isDev = isDevelopment()
  const cssConfig: NitroWindCSSConfig | undefined =
    typeof config.css === 'string'
      ? parseCSS(config.css, {
          onWarning: isDev
            ? (warning) => {
                // Variable parity is validated below against the final merged shared + theme layers.
                if (warning.code === 'variable-parity') return
                console.warn(`[nitrowind] ${warning.message} (${formatLocation(warning)})`)
              }
            : undefined,
        })
      : config.css
  const cssBaseTokens =
    cssConfig !== undefined
      ? createTokens(cssConfig.tokens, applyCSSTokenResets(tailwindTokens, cssConfig.tokenResets))
      : tailwindTokens
  const tokens = createTokens(config.tokens, cssBaseTokens)
  const themes = buildThemes(mergeThemesWithCSS(cssConfig, config.themes))
  const mergedVariables =
    cssConfig?.variables || config.variables ? { ...cssConfig?.variables, ...config.variables } : undefined
  const variables = createVariableRegistry(mergedVariables, themes, isDev)
  const initialTheme = config.initialTheme ?? 'system'
  if (initialTheme !== 'system' && !Object.prototype.hasOwnProperty.call(themes, initialTheme)) {
    throw new Error(`[nitrowind] Unregistered initialTheme "${initialTheme}"`)
  }
  const baseEnvironment = config.environment ?? defaultEnvironment
  const environment = config.native !== undefined ? { ...baseEnvironment, native: config.native } : baseEnvironment
  if (environment.native !== undefined && environment.native.version !== VERSION && isDevelopment()) {
    console.warn(
      `[nitrowind] Version mismatch: nitrowind@${VERSION} was configured with nitrowind-native@${environment.native.version}. Keep both packages on the same version.`,
    )
  }
  const store = createStore(environment, themes, initialTheme)
  const transitions = createThemeTransitionController(environment, store, themes, config.transition, isDevelopment)
  const customClasses = cssConfig?.customClasses
  if (customClasses !== undefined) {
    detectCustomClassCycles(customClasses)
  }
  const customThemeNames = new Set(Object.keys(themes).filter((name) => name !== 'light' && name !== 'dark'))
  const unknownClasses = config.unknownClasses ?? (isDevelopment() ? 'warn' : 'ignore')
  const parsedCache = new Map<string, ParsedClass[]>()
  const dependencyCache = new Map<string, ClassDependencies>()
  const resultCache = new Map<string, Map<string, ResolvedClasses>>()
  const warned = new Set<string>()

  function reportUnknown(raw: string, reason: string): void {
    if (unknownClasses === 'ignore') return
    const message = `[nitrowind] ${reason}: "${raw}"`
    if (unknownClasses === 'throw') throw new Error(message)
    if (!warned.has(raw)) {
      warned.add(raw)
      console.warn(message)
    }
  }

  function reportVariableError(raw: string, theme: string, error: VariableError): void {
    if (unknownClasses === 'ignore') return
    let message: string
    switch (error.kind) {
      case 'missing':
        message = `[nitrowind] Missing CSS variable "${error.variable ?? ''}" in theme "${theme}" (used by "${raw}")`
        break
      case 'cycle':
        message = `[nitrowind] Cyclic CSS variable "${error.variable ?? ''}" in theme "${theme}" (used by "${raw}")`
        break
      case 'calc':
        message = error.variable
          ? `[nitrowind] Cannot evaluate CSS math in variable "${error.variable}" in theme "${theme}" (used by "${raw}"): ${error.reason ?? error.value ?? 'invalid expression'}`
          : `[nitrowind] Cannot evaluate CSS math in "${raw}": ${error.reason ?? error.value ?? 'invalid expression'}`
        break
      case 'invalid':
        message = `[nitrowind] Invalid ${error.expected ?? 'value'} "${error.value ?? ''}" for CSS variable "${error.variable ?? ''}" in theme "${theme}" (used by "${raw}")`
        break
    }
    if (unknownClasses === 'throw') throw new Error(message)
    const key = error.variable !== undefined ? `var:${error.variable}:${theme}` : `raw:${raw}`
    if (!warned.has(key)) {
      warned.add(key)
      console.warn(message)
    }
  }

  function resolveThemeAndScheme(context: ResolveContext): { theme: string; colorScheme: 'light' | 'dark' } {
    const registered = context.theme !== undefined ? themes[context.theme] : undefined
    const colorScheme = context.colorScheme ?? registered?.colorScheme ?? 'light'
    const theme = context.theme ?? colorScheme
    return { theme, colorScheme }
  }

  function parse(className: string): ParsedClass[] {
    let parsed = parsedCache.get(className)
    if (parsed === undefined) {
      parsed = parseClassList(className, tokens, customThemeNames, customClasses)
      parsedCache.set(className, parsed)
    }
    return parsed
  }

  function dependencies(className: string | null | undefined): ClassDependencies {
    if (!className) return NO_DEPENDENCIES
    let deps = dependencyCache.get(className)
    if (deps === undefined) {
      let colorScheme = false
      let themeSet: Set<string> | undefined
      let reducedMotion = false
      let bpSet: Set<number> | undefined
      let varSet: Set<string> | undefined
      let orientation = false
      let viewport = false
      for (const parsed of parse(className)) {
        for (const variant of parsed.otherVariants) {
          if (COLOR_SCHEME_VARIANTS.has(variant)) colorScheme = true
          else if (ORIENTATION_VARIANTS.has(variant)) orientation = true
          else if (MOTION_VARIANTS.has(variant)) reducedMotion = true
        }
        for (const themeVariant of parsed.themeVariants) {
          if (themeSet === undefined) themeSet = new Set()
          themeSet.add(themeVariant)
        }
        for (const bp of parsed.breakpoints) {
          if (bpSet === undefined) bpSet = new Set()
          bpSet.add(bp.value)
        }
        for (const variable of parsed.variables) {
          if (varSet === undefined) varSet = new Set()
          varSet.add(variable)
        }
        if (parsed.usesViewport) viewport = true
      }
      if (
        !colorScheme &&
        !reducedMotion &&
        !orientation &&
        !viewport &&
        themeSet === undefined &&
        bpSet === undefined &&
        varSet === undefined
      ) {
        deps = NO_DEPENDENCIES
      } else {
        const themeList = themeSet ? Object.freeze([...themeSet].sort()) : EMPTY_STRINGS
        const breakpoints = bpSet ? Object.freeze([...bpSet].sort((a, b) => a - b)) : EMPTY_NUMBERS
        const variableList = varSet ? Object.freeze([...varSet].sort()) : EMPTY_STRINGS
        deps = Object.freeze({
          colorScheme,
          themes: themeList,
          reducedMotion,
          breakpoints,
          variables: variableList,
          orientation,
          viewport,
        })
      }
      dependencyCache.set(className, deps)
    }
    return deps
  }

  function signature(className: string | null | undefined, context: ResolveContext = {}): string {
    const deps = dependencies(className)
    if (
      !deps.colorScheme &&
      deps.themes.length === 0 &&
      !deps.reducedMotion &&
      deps.breakpoints.length === 0 &&
      deps.variables.length === 0 &&
      !deps.orientation &&
      !deps.viewport
    ) {
      return ''
    }
    const parts: string[] = []
    let resolvedTheme: { theme: string; colorScheme: 'light' | 'dark' } | undefined
    if (deps.colorScheme || deps.themes.length > 0 || deps.variables.length > 0) {
      resolvedTheme = resolveThemeAndScheme(context)
      if (deps.colorScheme) parts.push(`s:${resolvedTheme.colorScheme}`)
      if (deps.themes.length > 0) {
        parts.push(`t:${deps.themes.includes(resolvedTheme.theme) ? resolvedTheme.theme : ''}`)
      }
    }
    if (deps.reducedMotion) parts.push(`m:${context.reducedMotion === true ? 'reduce' : 'safe'}`)
    if (deps.breakpoints.length > 0) {
      if (context.viewport === undefined) {
        parts.push('b:-')
      } else {
        const width = context.viewport.width
        let bucket = 0
        for (const bp of deps.breakpoints) {
          if (width >= bp) bucket++
          else break
        }
        parts.push(`b:${bucket}`)
      }
    }
    let varsUseViewport = false
    if (deps.variables.length > 0) {
      const theme = resolvedTheme!.theme
      const varParts = deps.variables.map((name) => {
        const expanded = variables.expandVariable(name, theme, context.variables, {
          outerScope: context.outerVariables,
        })
        if (expanded.ok && hasViewportUnit(expanded.value)) varsUseViewport = true
        return expanded.ok ? `${name}=${JSON.stringify(expanded.value)}` : `${name}=${expanded.kind}`
      })
      parts.push(`v:${varParts.join(',')}`)
    }
    if (deps.orientation) {
      if (context.viewport === undefined) {
        parts.push('o:-')
      } else {
        parts.push(context.viewport.height >= context.viewport.width ? 'o:p' : 'o:l')
      }
    }
    if (deps.viewport || varsUseViewport) {
      if (context.viewport === undefined) {
        parts.push('vp:-')
      } else {
        parts.push(`vp:${context.viewport.width}x${context.viewport.height}`)
      }
    }
    return parts.join('|')
  }

  function resolve(className: string | null | undefined, context: ResolveContext = {}): ResolvedClasses {
    if (!className) return EMPTY
    const deps = dependencies(className)
    const sig = signature(className, context)
    const { theme, colorScheme } = resolveThemeAndScheme(context)
    const cacheKey =
      deps.variables.length > 0 && unknownClasses !== 'ignore'
        ? `${context.platform ?? ''}|${theme}|${sig}`
        : `${context.platform ?? ''}|${sig}`
    let bySignature = resultCache.get(className)
    const cached = bySignature?.get(cacheKey)
    if (cached !== undefined) return cached

    const effectiveContext: ResolveContext = {
      platform: context.platform,
      theme,
      colorScheme,
      reducedMotion: context.reducedMotion,
      viewport: context.viewport,
      variables: context.variables,
      outerVariables: context.outerVariables,
    }
    const draft = createDraft()
    let currentRaw = ''
    let hadVariableError = false
    let missingViewport = false
    const resolveExpandedMath = (
      value: string,
      vars: readonly string[],
      variable?: string,
    ): { readonly value: string; readonly variables: readonly string[] } | null => {
      if (!hasMathFunction(value)) return { value, variables: vars }
      const evaluated = evaluateMathInString(value, effectiveContext.viewport)
      if (evaluated.ok) return { value: evaluated.value, variables: vars }
      if (evaluated.reason === 'missing-viewport') {
        missingViewport = true
        return null
      }
      hadVariableError = true
      reportVariableError(currentRaw, theme, {
        kind: 'calc',
        variable,
        value,
        reason: evaluated.message,
      })
      return null
    }
    const varResolver: VariableResolver = {
      expand(expr) {
        const result = variables.expandExpression(expr, theme, context.variables, {
          outerScope: context.outerVariables,
        })
        if (!result.ok) {
          hadVariableError = true
          reportVariableError(currentRaw, theme, result)
          return null
        }
        return resolveExpandedMath(result.value, result.variables, result.variables[0])
      },
      tryVariable(name) {
        if (variables.lookupRaw(name, theme, context.variables, context.outerVariables) === undefined) return null
        const result = variables.expandVariable(name, theme, context.variables, {
          outerScope: context.outerVariables,
        })
        if (!result.ok) {
          hadVariableError = true
          reportVariableError(currentRaw, theme, result)
          return null
        }
        return resolveExpandedMath(result.value, result.variables, result.variables[0] ?? name)
      },
      reportError(error) {
        hadVariableError = true
        reportVariableError(currentRaw, theme, error)
      },
      hasError() {
        return hadVariableError
      },
      isMissingViewport() {
        return missingViewport
      },
    }
    // Classes are pre-sorted by tier, breakpoint rank, and position so later classes override earlier ones.
    for (const parsed of parse(className)) {
      if (parsed.unknownVariant !== null) {
        reportUnknown(parsed.raw, `Unsupported variant "${parsed.unknownVariant}"`)
        continue
      }
      let matches = true
      for (const variant of parsed.otherVariants) {
        if (!VARIANTS[variant]!(effectiveContext)) {
          matches = false
          break
        }
      }
      if (!matches) continue
      for (const themeVariant of parsed.themeVariants) {
        if (theme !== themeVariant) {
          matches = false
          break
        }
      }
      if (!matches) continue
      if (parsed.breakpoints.length > 0) {
        if (effectiveContext.viewport === undefined) continue
        const width = effectiveContext.viewport.width
        for (const bp of parsed.breakpoints) {
          if (bp.kind === 'min' ? width < bp.value : width >= bp.value) {
            matches = false
            break
          }
        }
        if (!matches) continue
      }
      currentRaw = parsed.raw
      hadVariableError = false
      missingViewport = false
      if (parsed.kind === 'declaration') {
        if (
          !applyRawDeclaration(parsed.property!, parsed.value!, draft, varResolver, effectiveContext.viewport) &&
          !hadVariableError &&
          !missingViewport
        ) {
          reportUnknown(parsed.raw, 'Unsupported declaration')
        }
      } else if (
        !applyUtility(parsed.utility, draft, tokens, varResolver, effectiveContext.viewport) &&
        !hadVariableError &&
        !missingViewport
      ) {
        reportUnknown(parsed.raw, 'Unsupported class')
      }
    }
    finalizeDraft(draft)

    const result = freezeResult(draft)
    if (bySignature === undefined) {
      bySignature = new Map()
      resultCache.set(className, bySignature)
    } else if (bySignature.size >= MAX_SIGNATURES_PER_CLASS) {
      const oldest = bySignature.keys().next().value
      if (oldest !== undefined) bySignature.delete(oldest)
    }
    bySignature.set(cacheKey, result)
    return result
  }

  function setTheme(preference: ThemePreference, options?: SetThemeOptions): Promise<void> {
    return transitions.setTheme(preference, options)
  }

  function getTheme(): ThemeState {
    return store.getTheme()
  }

  function subscribeTheme(listener: (state: ThemeState) => void): Unsubscribe {
    return store.subscribeTheme(() => listener(store.getTheme()))
  }

  function getCSSVariable(name: CSSVariableName, theme?: string): string | undefined {
    return variables.getCSSVariable(name, theme ?? store.getTheme().theme)
  }

  function updateCSSVariables(updates: Readonly<CSSVariables>, options?: UpdateCSSVariablesOptions): void {
    const activeTheme = store.getTheme().theme
    const subscribedThemes = [...store.getSubscribedVariableThemes()]
    const affectedByTheme = variables.update(updates, activeTheme, options?.theme, subscribedThemes)
    const activeAffected = affectedByTheme.get(activeTheme)
    if (activeAffected !== undefined && activeAffected.size > 0) {
      store.notifyVariables(activeAffected)
    }
    for (const theme of subscribedThemes) {
      const scopedAffected = affectedByTheme.get(theme)
      if (scopedAffected !== undefined && scopedAffected.size > 0) {
        store.notifyVariables(scopedAffected, theme)
      }
    }
  }

  const nitroWind: NitroWind = {
    tokens,
    themes,
    environment,
    store,
    setTheme,
    getTheme,
    subscribeTheme,
    getCSSVariable,
    updateCSSVariables,
    resolve,
    dependencies,
    signature,
  }
  registries.set(nitroWind, variables)
  if (customClasses !== undefined) {
    customClassesByInstance.set(nitroWind, customClasses)
  }
  return nitroWind
}

/**
 * Internal: `getCSSVariable` inside a variable scope, whose merged values win over the theme's.
 * `useCSSVariable` calls it; the public `getCSSVariable` never sees a scope.
 */
export function getScopedCSSVariable(
  nitroWind: NitroWind,
  name: CSSVariableName,
  theme: string,
  scope: Readonly<CSSVariables> | undefined,
  outerScope?: Readonly<CSSVariables>,
): string | undefined {
  const registry = registries.get(nitroWind)
  return registry !== undefined
    ? registry.getCSSVariable(name, theme, scope, outerScope)
    : nitroWind.getCSSVariable(name, theme)
}

/** Internal: returns true if any of `names` currently expands to a value using `vw` or `vh`. */
export function variablesUseViewport(
  nitroWind: NitroWind,
  names: readonly string[],
  theme: string,
  scope?: Readonly<CSSVariables>,
  outerScope?: Readonly<CSSVariables>,
): boolean {
  const registry = registries.get(nitroWind)
  if (registry === undefined) return false
  for (const name of names) {
    const value = registry.getCSSVariable(name, theme, scope, outerScope)
    if (value !== undefined && hasViewportUnit(value)) return true
  }
  return false
}

let instance: NitroWind = createNitroWind()

/** Registers the runtime's default environment (NitroUI in apps). */
export function setDefaultEnvironment(environment: NitroWindEnvironment): void {
  defaultEnvironment = environment
  if (!configured) {
    instance = createNitroWind({ environment })
  }
}

/**
 * Replaces the shared instance used by `className`, `tw` and `useTw`.
 * Call it once in your entry file, before the first render.
 */
export function configure(config: NitroWindConfig): NitroWind {
  configured = true
  instance = createNitroWind(config)
  return instance
}

/** The shared instance. */
export function getNitroWind(): NitroWind {
  return instance
}

/** Switches the active theme preference on the shared instance (`'system'` or a registered theme name). */
export function setTheme(preference: ThemePreference, options?: SetThemeOptions): Promise<void> {
  return getNitroWind().setTheme(preference, options)
}

/** Returns `{ theme, colorScheme, preference }` from the shared instance. */
export function getTheme(): ThemeState {
  return getNitroWind().getTheme()
}

/** Subscribes to theme changes on the shared instance. */
export function subscribeTheme(listener: (state: ThemeState) => void): Unsubscribe {
  return getNitroWind().subscribeTheme(listener)
}

/** Returns the active theme's expanded value for a CSS variable on the shared instance. */
export function getCSSVariable(name: CSSVariableName): string | undefined {
  return getNitroWind().getCSSVariable(name)
}

/** Merges runtime CSS variable updates into the shared layer or a specific theme on the shared instance. */
export function updateCSSVariables(variables: Readonly<CSSVariables>, options?: UpdateCSSVariablesOptions): void {
  getNitroWind().updateCSSVariables(variables, options)
}

/**
 * Compiles classes to `{ layout, style, text }` outside of JSX, for example to pass
 * `tw('p-4').layout` to a component that takes NitroUI props.
 * Theme and scheme variants read the store once at call time; prefer `useTw` in components.
 */
export function tw(className: string | null | undefined): ResolvedClasses {
  const nitroWind = getNitroWind()
  const deps = nitroWind.dependencies(className)
  const needsTheme = deps.colorScheme || deps.themes.length > 0 || deps.variables.length > 0
  const themeState = needsTheme ? nitroWind.store.getTheme() : undefined
  const reducedMotion = deps.reducedMotion ? nitroWind.store.getReducedMotion() : undefined
  const viewport =
    deps.breakpoints.length > 0 || deps.orientation || deps.viewport || deps.variables.length > 0
      ? nitroWind.store.getViewportSize()
      : undefined
  return nitroWind.resolve(className, {
    platform: nitroWind.environment.platform,
    theme: themeState?.theme,
    colorScheme: themeState?.colorScheme,
    reducedMotion,
    viewport,
  })
}

type ClassValue = string | false | null | undefined | 0 | ClassValue[]

function flattenClassValues(values: readonly ClassValue[], out: string[]): void {
  for (const value of values) {
    if (!value) continue
    if (Array.isArray(value)) {
      flattenClassValues(value, out)
    } else {
      for (const token of value.split(/\s+/)) {
        if (token) out.push(token)
      }
    }
  }
}

/** Splits a raw class token into its canonical variant key and bare utility (without `!`). */
function splitVariantAndUtility(raw: string): [variantKey: string, utility: string] {
  const variants: string[] = []
  let bracketDepth = 0
  let parenDepth = 0
  let start = 0
  for (let i = 0; i < raw.length; i++) {
    const char = raw[i]
    if (char === '[') bracketDepth++
    else if (char === ']') bracketDepth = Math.max(0, bracketDepth - 1)
    else if (char === '(') parenDepth++
    else if (char === ')') parenDepth = Math.max(0, parenDepth - 1)
    else if (char === ':' && bracketDepth === 0 && parenDepth === 0) {
      variants.push(raw.slice(start, i))
      start = i + 1
    }
  }
  let utility = raw.slice(start)
  if (utility.startsWith('!')) utility = utility.slice(1)
  else if (utility.endsWith('!')) utility = utility.slice(0, -1)
  const variantKey = variants.length === 0 ? '' : variants.length === 1 ? variants[0]! : variants.sort().join(':')
  return [variantKey, utility]
}

interface CustomUtilityConflicts {
  readonly conflicts: readonly UtilityConflict[]
  /** True when the custom utility has nested `@variant`, variant-prefixed `@apply`, or unclassifiable declarations. */
  readonly opaque: boolean
}

function collectCustomUtilityConflicts(
  def: CSSCustomClassDefinition,
  tokens: Tokens,
  customClasses: Readonly<Record<string, CSSCustomClassDefinition>>,
  visiting = new Set<string>(),
): CustomUtilityConflicts {
  const conflicts: UtilityConflict[] = []
  let opaque = false

  for (const entry of def.entries) {
    if (entry.kind === 'variant') {
      opaque = true
      continue
    }
    if (entry.kind === 'declaration') {
      const conflict = classifyRawDeclaration(entry.property)
      if (conflict === null) opaque = true
      else conflicts.push(conflict)
      continue
    }
    for (const applied of entry.classes) {
      const [variants, util] = splitRawClass(applied)
      if (variants.length > 0) {
        opaque = true
        continue
      }
      if (Object.prototype.hasOwnProperty.call(customClasses, util)) {
        if (visiting.has(util)) continue
        visiting.add(util)
        const nested = collectCustomUtilityConflicts(customClasses[util]!, tokens, customClasses, visiting)
        visiting.delete(util)
        if (nested.opaque) opaque = true
        for (const c of nested.conflicts) conflicts.push(c)
      } else {
        const conflict = classifyUtility(util, tokens)
        if (conflict === null) opaque = true
        else conflicts.push(conflict)
      }
    }
  }

  return { conflicts, opaque }
}

/**
 * Joins class names, skipping falsy values, enforcing component-vs-utility rank
 * (`.class` / `@layer components` always precede utilities and `@utility`), and
 * deduplicating conflicting utilities under the same variant so later classes win.
 */
export function cn(...values: ClassValue[]): string {
  const rawTokens: string[] = []
  flattenClassValues(values, rawTokens)
  if (rawTokens.length <= 1) return rawTokens[0] ?? ''

  const nitroWind = getNitroWind()
  const tokens = nitroWind.tokens
  const customClasses = customClassesByInstance.get(nitroWind)
  const superseded = new Set<string>()
  const seenComponents = new Set<string>()
  const seenCustomUtilities = new Set<string>()
  const keptComponents: string[] = []
  const keptUtilities: string[] = []

  for (let i = rawTokens.length - 1; i >= 0; i--) {
    const raw = rawTokens[i]!
    const [variantKey, utility] = splitVariantAndUtility(raw)
    const customDef =
      customClasses !== undefined && Object.prototype.hasOwnProperty.call(customClasses, utility)
        ? customClasses[utility]
        : undefined

    if (customDef !== undefined && customDef.rank === 'component') {
      const compKey = `${variantKey}\0${utility}`
      if (seenComponents.has(compKey)) continue
      seenComponents.add(compKey)
      keptComponents.push(raw)
      continue
    }

    if (customDef !== undefined && customDef.rank === 'utility') {
      const customKey = `${variantKey}\0${utility}`
      if (seenCustomUtilities.has(customKey)) continue
      const { conflicts, opaque } = collectCustomUtilityConflicts(customDef, tokens, customClasses!, new Set([utility]))
      if (!opaque && conflicts.length > 0 && conflicts.every((c) => superseded.has(`${variantKey}\0${c.group}`))) {
        continue
      }
      seenCustomUtilities.add(customKey)
      keptUtilities.push(raw)
      for (const conflict of conflicts) {
        superseded.add(`${variantKey}\0${conflict.group}`)
        if (conflict.overrides !== undefined) {
          for (const overridden of conflict.overrides) {
            superseded.add(`${variantKey}\0${overridden}`)
          }
        }
      }
      continue
    }

    const conflict = classifyUtility(utility, tokens)
    if (conflict === null) {
      keptUtilities.push(raw)
      continue
    }
    const key = `${variantKey}\0${conflict.group}`
    if (superseded.has(key)) continue
    keptUtilities.push(raw)
    superseded.add(key)
    if (conflict.overrides !== undefined) {
      for (const overridden of conflict.overrides) {
        superseded.add(`${variantKey}\0${overridden}`)
      }
    }
  }

  keptComponents.reverse()
  keptUtilities.reverse()
  if (keptComponents.length === 0) return keptUtilities.join(' ')
  if (keptUtilities.length === 0) return keptComponents.join(' ')
  return `${keptComponents.join(' ')} ${keptUtilities.join(' ')}`
}
