/**
 * The platform-independent part of NitroWind: it turns a class string into
 * NitroUI props and never touches native code, so it runs in tests and tools.
 */
import { createTheme, type Theme, type ThemeConfig } from './theme'
import type { ResolveContext, ResolvedClasses, UnknownClassBehavior } from './types'
import { applyUtility, createDraft, finalizeDraft } from './utilities'

export interface NitroWindConfig {
  /** Theme tokens. Groups set here replace Tailwind's; groups under `extend` add to them. */
  theme?: ThemeConfig
  /**
   * What to do with classes NitroWind can't map onto NitroUI, such as `grid` or `hover:`.
   * Defaults to `'warn'` in development builds and `'ignore'` in release builds.
   */
  unknownClasses?: UnknownClassBehavior
}

export interface NitroWind {
  readonly theme: Theme
  /** Compiles a class string. Results are cached per class string and context. */
  resolve(className: string | null | undefined, context?: ResolveContext): ResolvedClasses
  /** Whether the class string has `dark:` or `light:` variants, so its result follows the color scheme. */
  dependsOnColorScheme(className: string | null | undefined): boolean
}

const VARIANTS: Record<string, (context: ResolveContext) => boolean> = {
  dark: (context) => context.colorScheme === 'dark',
  light: (context) => context.colorScheme !== 'dark',
  ios: (context) => context.platform === 'ios',
  android: (context) => context.platform === 'android',
}

const COLOR_SCHEME_VARIANTS = new Set(['dark', 'light'])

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

function freezeResult(draft: ReturnType<typeof createDraft>): ResolvedClasses {
  const result: ResolvedClasses = {}
  if (Object.keys(draft.layout).length > 0) result.layout = Object.freeze(draft.layout)
  if (Object.keys(draft.style).length > 0) result.style = Object.freeze(draft.style)
  if (Object.keys(draft.text).length > 0) result.text = Object.freeze(draft.text)
  return Object.freeze(result)
}

/** Creates an independent NitroWind instance with its own theme and caches. */
export function createNitroWind(config: NitroWindConfig = {}): NitroWind {
  const theme = createTheme(config.theme)
  const unknownClasses = config.unknownClasses ?? (isDevelopment() ? 'warn' : 'ignore')
  const parsedCache = new Map<string, ParsedClass[]>()
  const resultCache = new Map<string, ResolvedClasses>()
  const schemeCache = new Map<string, boolean>()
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

  function resolve(className: string | null | undefined, context: ResolveContext = {}): ResolvedClasses {
    if (!className) return EMPTY
    const key = `${context.colorScheme ?? ''}|${context.platform ?? ''}|${className}`
    const cached = resultCache.get(key)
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
      if (!applyUtility(parsed.utility, draft, theme)) {
        reportUnknown(parsed.raw, 'Unsupported class')
      }
    }
    finalizeDraft(draft)

    const result = freezeResult(draft)
    resultCache.set(key, result)
    return result
  }

  function dependsOnColorScheme(className: string | null | undefined): boolean {
    if (!className) return false
    let depends = schemeCache.get(className)
    if (depends === undefined) {
      depends = parse(className).some((parsed) => parsed.variants.some((v) => COLOR_SCHEME_VARIANTS.has(v)))
      schemeCache.set(className, depends)
    }
    return depends
  }

  return { theme, resolve, dependsOnColorScheme }
}

let instance: NitroWind = createNitroWind()

/**
 * Replaces the shared instance used by `className`, `tw` and `useTw`.
 * Call it once in your entry file, before the first render.
 */
export function configure(config: NitroWindConfig): NitroWind {
  instance = createNitroWind(config)
  return instance
}

/** The shared instance. */
export function getNitroWind(): NitroWind {
  return instance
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
