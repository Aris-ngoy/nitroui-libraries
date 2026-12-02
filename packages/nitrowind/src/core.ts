/**
 * The platform-independent part of NitroWind: it turns a class string into
 * NitroUI props and never touches native code, so it runs in tests and tools.
 */
import { createStore, type NitroWindStore } from './store'
import { createTokens, type Tokens, type TokensConfig } from './tokens'
import type {
  ClassDependencies,
  NitroWindEnvironment,
  NitroWindNative,
  ResolveContext,
  ResolvedClasses,
  UnknownClassBehavior,
} from './types'
import { applyUtility, createDraft, finalizeDraft } from './utilities'
import { VERSION } from './version'

export interface NitroWindConfig {
  /** Design tokens. Groups set here replace Tailwind's; groups under `extend` add to them. */
  tokens?: TokensConfig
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
  readonly environment: NitroWindEnvironment
  readonly store: NitroWindStore
  /** Compiles a class string. Results are cached by class string, then by signature. */
  resolve(className: string | null | undefined, context?: ResolveContext): ResolvedClasses
  /** Which context channels the class string depends on, derived from its parse and cached. */
  dependencies(className: string | null | undefined): ClassDependencies
  /** Cache key holding only the context values this class string depends on. */
  signature(className: string | null | undefined, context?: ResolveContext): string
}

const VARIANTS: Record<string, (context: ResolveContext) => boolean> = {
  dark: (context) => context.colorScheme === 'dark',
  light: (context) => context.colorScheme !== 'dark',
  ios: (context) => context.platform === 'ios',
  android: (context) => context.platform === 'android',
  'motion-reduce': (context) => context.reducedMotion === true,
  'motion-safe': (context) => context.reducedMotion !== true,
}

const COLOR_SCHEME_VARIANTS = new Set(['dark', 'light'])
const MOTION_VARIANTS = new Set(['motion-reduce', 'motion-safe'])

interface ParsedClass {
  raw: string
  variants: string[]
  utility: string
}

/** Splits `dark:ios:!bg-red-500` into variants and the utility, ignoring `:` inside brackets. */
function parseClass(raw: string): ParsedClass {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < raw.length; i++) {
    const char = raw[i]
    if (char === '[') depth++
    else if (char === ']') depth--
    else if (char === ':' && depth === 0) {
      parts.push(raw.slice(start, i))
      start = i + 1
    }
  }
  let utility = raw.slice(start)
  // Important modifiers have no meaning here: later classes already win.
  if (utility.startsWith('!')) utility = utility.slice(1)
  else if (utility.endsWith('!')) utility = utility.slice(0, -1)
  return { raw, variants: parts, utility }
}

function isDevelopment(): boolean {
  const dev = (globalThis as { __DEV__?: boolean }).__DEV__
  return dev !== false
}

const EMPTY: ResolvedClasses = Object.freeze({})
const NO_DEPENDENCIES: ClassDependencies = Object.freeze({ colorScheme: false, reducedMotion: false })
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
let configured = false

/** Creates an independent NitroWind instance with its own tokens, store and caches. */
export function createNitroWind(config: NitroWindConfig = {}): NitroWind {
  const tokens = createTokens(config.tokens)
  const baseEnvironment = config.environment ?? defaultEnvironment
  const environment = config.native !== undefined ? { ...baseEnvironment, native: config.native } : baseEnvironment
  if (environment.native !== undefined && environment.native.version !== VERSION && isDevelopment()) {
    console.warn(
      `[nitrowind] Version mismatch: nitrowind@${VERSION} was configured with nitrowind-native@${environment.native.version}. Keep both packages on the same version.`,
    )
  }
  const store = createStore(environment)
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

  function parse(className: string): ParsedClass[] {
    let parsed = parsedCache.get(className)
    if (parsed === undefined) {
      parsed = className.split(/\s+/).filter(Boolean).map(parseClass)
      parsedCache.set(className, parsed)
    }
    return parsed
  }

  function dependencies(className: string | null | undefined): ClassDependencies {
    if (!className) return NO_DEPENDENCIES
    let deps = dependencyCache.get(className)
    if (deps === undefined) {
      let colorScheme = false
      let reducedMotion = false
      for (const parsed of parse(className)) {
        for (const v of parsed.variants) {
          if (COLOR_SCHEME_VARIANTS.has(v)) colorScheme = true
          else if (MOTION_VARIANTS.has(v)) reducedMotion = true
        }
      }
      deps = colorScheme || reducedMotion ? Object.freeze({ colorScheme, reducedMotion }) : NO_DEPENDENCIES
      dependencyCache.set(className, deps)
    }
    return deps
  }

  function signature(className: string | null | undefined, context: ResolveContext = {}): string {
    const deps = dependencies(className)
    const parts: string[] = []
    if (deps.colorScheme) parts.push(`s:${context.colorScheme === 'dark' ? 'dark' : 'light'}`)
    if (deps.reducedMotion) parts.push(`m:${context.reducedMotion === true ? 'reduce' : 'safe'}`)
    return parts.join('|')
  }

  function resolve(className: string | null | undefined, context: ResolveContext = {}): ResolvedClasses {
    if (!className) return EMPTY
    const sig = signature(className, context)
    const cacheKey = `${context.platform ?? ''}|${sig}`
    let bySignature = resultCache.get(className)
    const cached = bySignature?.get(cacheKey)
    if (cached !== undefined) return cached

    const draft = createDraft()
    // Classes apply in order, so a later class overrides an earlier one.
    for (const parsed of parse(className)) {
      let matches = true
      for (const variant of parsed.variants) {
        const test = VARIANTS[variant]
        if (test === undefined) {
          reportUnknown(parsed.raw, `Unsupported variant "${variant}"`)
          matches = false
          break
        }
        if (!test(context)) matches = false
      }
      if (!matches) continue
      if (!applyUtility(parsed.utility, draft, tokens)) {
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

  return { tokens, environment, store, resolve, dependencies, signature }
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

/**
 * Compiles classes to `{ layout, style, text }` outside of JSX, for example to pass
 * `tw('p-4').layout` to a component that takes NitroUI props.
 * `dark:` and `light:` read the store once at call time; prefer `useTw` in components.
 */
export function tw(className: string | null | undefined): ResolvedClasses {
  const nitroWind = getNitroWind()
  const deps = nitroWind.dependencies(className)
  const colorScheme = deps.colorScheme ? nitroWind.store.getColorScheme() : undefined
  const reducedMotion = deps.reducedMotion ? nitroWind.store.getReducedMotion() : undefined
  return nitroWind.resolve(className, { platform: nitroWind.environment.platform, colorScheme, reducedMotion })
}

type ClassValue = string | false | null | undefined | 0 | ClassValue[]

/**
 * Joins class names, skipping falsy values. Later classes override earlier ones,
 * so `cn('p-4', compact && 'p-2')` behaves as expected.
 */
export function cn(...values: ClassValue[]): string {
  let out = ''
  for (const value of values) {
    if (!value) continue
    const next = Array.isArray(value) ? cn(...value) : value
    if (next) out = out ? `${out} ${next}` : next
  }
  return out
}
