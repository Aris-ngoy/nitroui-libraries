/**
 * The platform-independent part of NitroWind: it turns a class string into
 * NitroUI props and never touches native code, so it runs in tests and tools.
 */
import { createStore, type NitroWindStore } from './store'
import { createTokens, parseBreakpointLength, type Tokens, type TokensConfig } from './tokens'
import type {
  ClassDependencies,
  NitroWindEnvironment,
  ResolveContext,
  ResolvedClasses,
  UnknownClassBehavior,
} from './types'
import { applyUtility, createDraft, finalizeDraft } from './utilities'

export interface NitroWindConfig {
  /** Design tokens. Groups set here replace Tailwind's; groups under `extend` add to them. */
  tokens?: TokensConfig
  /**
   * What to do with classes NitroWind can't map onto NitroUI, such as `grid` or `hover:`.
   * Defaults to `'warn'` in development builds and `'ignore'` in release builds.
   */
  unknownClasses?: UnknownClassBehavior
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
}

const COLOR_SCHEME_VARIANTS = new Set(['dark', 'light'])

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
  /** 0 = unconditional/scheme/platform/orientation/motion, 1 = breakpoint, 2 = theme-name. */
  readonly tier: 0 | 1 | 2
  readonly breakpointRank: BreakpointRank | null
  readonly position: number
}

/**
 * Precedence sort comparator: earlier classes are applied first, later classes win.
 * Tier 2 (theme-name) beats Tier 1 (breakpoint), which beats Tier 0 (unconditional/other).
 * Inside Tier 1 (and Tier 2), `max-*` sort largest-first, then `min` sort smallest-first.
 */
export function compareClassPrecedence(a: ClassPrecedence, b: ClassPrecedence): number {
  if (a.tier !== b.tier) return a.tier - b.tier
  if (a.breakpointRank !== b.breakpointRank) {
    if (a.breakpointRank === null) return -1
    if (b.breakpointRank === null) return 1
    if (a.breakpointRank.group !== b.breakpointRank.group) return a.breakpointRank.group - b.breakpointRank.group
    if (a.breakpointRank.primary !== b.breakpointRank.primary) return a.breakpointRank.primary - b.breakpointRank.primary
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

function parseBreakpointVariant(
  variant: string,
  breakpoints: Record<string, number>,
): BreakpointCondition | null {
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
  raw: string
  variants: string[]
  breakpoints: BreakpointCondition[]
  otherVariants: string[]
  unknownVariant: string | null
  utility: string
}

/** Splits `dark:ios:!bg-red-500` into variants and the utility, ignoring `:` inside brackets. */
function parseClass(raw: string, position: number, breakpoints: Record<string, number>): ParsedClass {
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

  const bpConditions: BreakpointCondition[] = []
  const otherVariants: string[] = []
  let unknownVariant: string | null = null

  for (const variant of parts) {
    if (VARIANTS[variant] !== undefined) {
      otherVariants.push(variant)
    } else {
      const bp = parseBreakpointVariant(variant, breakpoints)
      if (bp !== null) {
        bpConditions.push(bp)
      } else if (unknownVariant === null) {
        unknownVariant = variant
      }
    }
  }

  const breakpointRank = computeBreakpointRank(bpConditions)
  const tier: 0 | 1 | 2 = breakpointRank !== null ? 1 : 0

  return {
    raw,
    variants: parts,
    breakpoints: bpConditions,
    otherVariants,
    unknownVariant,
    utility,
    tier,
    breakpointRank,
    position,
  }
}

function isDevelopment(): boolean {
  const dev = (globalThis as { __DEV__?: boolean }).__DEV__
  return dev !== false
}

const EMPTY: ResolvedClasses = Object.freeze({})
const EMPTY_NUMBERS: readonly number[] = Object.freeze([])
const NO_DEPENDENCIES: ClassDependencies = Object.freeze({ colorScheme: false, breakpoints: EMPTY_NUMBERS })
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
  const environment = config.environment ?? defaultEnvironment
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
      parsed = className
        .split(/\s+/)
        .filter(Boolean)
        .map((raw, index) => parseClass(raw, index, tokens.breakpoints))
        .sort(compareClassPrecedence)
      parsedCache.set(className, parsed)
    }
    return parsed
  }

  function dependencies(className: string | null | undefined): ClassDependencies {
    if (!className) return NO_DEPENDENCIES
    let deps = dependencyCache.get(className)
    if (deps === undefined) {
      let colorScheme = false
      const bpSet = new Set<number>()
      for (const parsed of parse(className)) {
        for (const v of parsed.otherVariants) {
          if (COLOR_SCHEME_VARIANTS.has(v)) colorScheme = true
        }
        for (const bp of parsed.breakpoints) {
          bpSet.add(bp.value)
        }
      }
      if (!colorScheme && bpSet.size === 0) {
        deps = NO_DEPENDENCIES
      } else {
        const breakpoints = bpSet.size > 0 ? Object.freeze([...bpSet].sort((a, b) => a - b)) : EMPTY_NUMBERS
        deps = Object.freeze({ colorScheme, breakpoints })
      }
      dependencyCache.set(className, deps)
    }
    return deps
  }

  function signature(className: string | null | undefined, context: ResolveContext = {}): string {
    const deps = dependencies(className)
    let sig = ''
    if (deps.colorScheme) {
      sig = `s:${context.colorScheme === 'dark' ? 'dark' : 'light'}`
    }
    if (deps.breakpoints.length > 0) {
      let bucketPart: string
      if (context.viewport === undefined) {
        bucketPart = 'b:-'
      } else {
        const width = context.viewport.width
        let bucket = 0
        for (const bp of deps.breakpoints) {
          if (width >= bp) bucket++
          else break
        }
        bucketPart = `b:${bucket}`
      }
      sig = sig ? `${sig}|${bucketPart}` : bucketPart
    }
    return sig
  }

  function resolve(className: string | null | undefined, context: ResolveContext = {}): ResolvedClasses {
    if (!className) return EMPTY
    const sig = signature(className, context)
    const cacheKey = `${context.platform ?? ''}|${sig}`
    let bySignature = resultCache.get(className)
    const cached = bySignature?.get(cacheKey)
    if (cached !== undefined) return cached

    const draft = createDraft()
    // Classes are pre-sorted by tier, breakpoint rank, and position so later classes override earlier ones.
    for (const parsed of parse(className)) {
      if (parsed.unknownVariant !== null) {
        reportUnknown(parsed.raw, `Unsupported variant "${parsed.unknownVariant}"`)
        continue
      }
      let matches = true
      for (const variant of parsed.otherVariants) {
        if (!VARIANTS[variant]!(context)) {
          matches = false
          break
        }
      }
      if (!matches) continue
      if (parsed.breakpoints.length > 0) {
        if (context.viewport === undefined) continue
        const width = context.viewport.width
        for (const bp of parsed.breakpoints) {
          if (bp.kind === 'min' ? width < bp.value : width >= bp.value) {
            matches = false
            break
          }
        }
        if (!matches) continue
      }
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
  const viewport = deps.breakpoints.length > 0 ? nitroWind.store.getViewportSize() : undefined
  return nitroWind.resolve(className, { platform: nitroWind.environment.platform, colorScheme, viewport })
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
