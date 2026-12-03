/**
 * CSS variable storage, layering, `var()` expansion with cycle detection,
 * and class-level variable syntax parsing.
 */
import type { CSSVariables, CSSVariableValue, ThemeDefinition } from './types'

export type TypeHint = 'color' | 'length'

export interface ParsedDynamicValue {
  /** Expression ready for `var()` expansion (e.g. `var(--brand)` or `#ff0` or `rgb(var(--r) 0 0)`). */
  readonly expr: string
  /** Explicit `(color:...)` / `(length:...)` / `[color:...]` / `[length:...]` hint, if any. */
  readonly hint: TypeHint | null
  /** True when the expression comes from `(--x)` shorthand or contains `var(...)`. */
  readonly isVar: boolean
  /** True when written with `(...)` shorthand rather than `[...]` arbitrary syntax. */
  readonly isShorthand: boolean
}

export type ExpandResult =
  | { readonly ok: true; readonly value: string; readonly variables: readonly string[] }
  | { readonly ok: false; readonly kind: 'missing' | 'cycle'; readonly variable?: string }

export interface VariableRegistry {
  lookupRaw(
    name: string,
    theme: string,
    scope?: Readonly<CSSVariables>,
    outerScope?: Readonly<CSSVariables>,
  ): CSSVariableValue | undefined
  expandExpression(
    expr: string,
    theme: string,
    scope?: Readonly<CSSVariables>,
    options?: { outerScope?: Readonly<CSSVariables> },
  ): ExpandResult
  expandVariable(
    name: string,
    theme: string,
    scope?: Readonly<CSSVariables>,
    options?: { outerScope?: Readonly<CSSVariables> },
  ): ExpandResult
  getCSSVariable(
    name: string,
    theme: string,
    scope?: Readonly<CSSVariables>,
    outerScope?: Readonly<CSSVariables>,
  ): string | undefined
  /**
   * Merges runtime variable updates into the shared layer (when `targetTheme` is omitted)
   * or a specific theme's layer. Returns affected variable names (including transitive `var()`
   * chains) per theme across `activeTheme` and any `observedThemes`.
   */
  update(
    updates: Readonly<CSSVariables>,
    activeTheme: string,
    targetTheme?: string,
    observedThemes?: Iterable<string>,
  ): ReadonlyMap<string, ReadonlySet<string>>
}

const VAR_RE = /(?:^|[^A-Za-z0-9_-])var\s*\(/i
const HINT_RE = /^(color|length):(.*)$/
const VAR_NAME_RE = /^--[^\s,()[\]/]+$/

export function hasVarCall(value: string): boolean {
  return VAR_RE.test(value)
}

export function isValidVariableName(name: string): boolean {
  return name.startsWith('--') && name.length >= 3 && !/\s/.test(name)
}

export function validateVariableName(name: string): void {
  if (!isValidVariableName(name)) {
    throw new Error(`[nitrowind] CSS variable name must start with "--": "${name}"`)
  }
}

function copyVariables(source?: Readonly<CSSVariables>): Record<string, CSSVariableValue> {
  const out: Record<string, CSSVariableValue> = {}
  if (!source) return out
  for (const [name, value] of Object.entries(source)) {
    if (value === undefined) continue
    validateVariableName(name)
    out[name] = value
  }
  return out
}

function findMatchingClose(input: string, openIndex: number, openChar: string, closeChar: string): number {
  let depth = 0
  for (let i = openIndex; i < input.length; i++) {
    const ch = input[i]
    if (ch === openChar) depth++
    else if (ch === closeChar) {
      depth--
      if (depth === 0) return i
    }
  }
  return -1
}

/** Splits `var(...)` inner arguments on the first top-level comma. */
function splitVarArgs(inner: string): { name: string; fallback?: string } | null {
  let depth = 0
  let commaIndex = -1
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]
    if (ch === '(') depth++
    else if (ch === ')') depth = Math.max(0, depth - 1)
    else if (ch === ',' && depth === 0) {
      commaIndex = i
      break
    }
  }
  const name = (commaIndex === -1 ? inner : inner.slice(0, commaIndex)).trim()
  if (!VAR_NAME_RE.test(name)) return null
  if (commaIndex === -1) return { name }
  return { name, fallback: inner.slice(commaIndex + 1).trim() }
}

/**
 * Parses `(--x)`, `(color:--x)`, `(length:--x)`, `(--x,#fff)`, `[var(--x)]`,
 * `[color:var(--x)]`, `[length:16px]`, `[#ff0]`, etc.
 * Returns `null` for plain token values.
 */
export function parseDynamicValue(value: string): ParsedDynamicValue | null {
  if (value.startsWith('(') && value.endsWith(')')) {
    if (findMatchingClose(value, 0, '(', ')') !== value.length - 1) return null
    const inner = value.slice(1, -1).replace(/_/g, ' ').trim()
    const hintMatch = HINT_RE.exec(inner)
    const hint = (hintMatch ? hintMatch[1] : null) as TypeHint | null
    const body = (hintMatch ? hintMatch[2]! : inner).trim()
    if (!body.startsWith('--')) return null
    return { expr: `var(${body})`, hint, isVar: true, isShorthand: true }
  }
  if (value.startsWith('[') && value.endsWith(']')) {
    if (findMatchingClose(value, 0, '[', ']') !== value.length - 1) return null
    const inner = value.slice(1, -1).replace(/_/g, ' ').trim()
    const hintMatch = HINT_RE.exec(inner)
    const hint = (hintMatch ? hintMatch[1] : null) as TypeHint | null
    const expr = (hintMatch ? hintMatch[2]! : inner).trim()
    return { expr, hint, isVar: hasVarCall(expr), isShorthand: false }
  }
  return null
}

/** Extracts all CSS variable names (`--...`) referenced by `var(...)` calls in a raw CSS value. */
export function extractCSSVariableNames(cssValue: string): string[] {
  if (!hasVarCall(cssValue)) return []
  const names = new Set<string>()
  const scan = (text: string): void => {
    for (let i = 0; i < text.length; i++) {
      if (
        (text[i] === 'v' || text[i] === 'V') &&
        text.slice(i, i + 4).toLowerCase() === 'var(' &&
        (i === 0 || !/[A-Za-z0-9_-]/.test(text[i - 1]!))
      ) {
        const close = findMatchingClose(text, i + 3, '(', ')')
        if (close === -1) continue
        const inner = text.slice(i + 4, close)
        const parsed = splitVarArgs(inner)
        if (parsed) {
          names.add(parsed.name)
          if (parsed.fallback !== undefined) scan(parsed.fallback)
        }
        i = close
      }
    }
  }
  scan(cssValue)
  return [...names]
}

/** Extracts all CSS variable names (`--...`) referenced by a utility token. */
export function extractVariableNames(utility: string): string[] {
  const names = new Set<string>()
  const scan = (text: string): void => {
    for (let i = 0; i < text.length; i++) {
      // Match `var(--name...)`
      if (
        (text[i] === 'v' || text[i] === 'V') &&
        text.slice(i, i + 4).toLowerCase() === 'var(' &&
        (i === 0 || !/[A-Za-z0-9_-]/.test(text[i - 1]!))
      ) {
        const close = findMatchingClose(text, i + 3, '(', ')')
        if (close === -1) continue
        const inner = text.slice(i + 4, close).replace(/_/g, ' ')
        const parsed = splitVarArgs(inner)
        if (parsed) {
          names.add(parsed.name)
          if (parsed.fallback !== undefined) scan(parsed.fallback)
        }
        i = close
        continue
      }
      // Match shorthand `(--name...)`, `(color:--name...)`, `(length:--name...)`
      if (text[i] === '(' && (i === 0 || text[i - 1] === '-' || text[i - 1] === '/')) {
        const close = findMatchingClose(text, i, '(', ')')
        if (close === -1) continue
        const inner = text
          .slice(i + 1, close)
          .replace(/_/g, ' ')
          .trim()
        const hintMatch = HINT_RE.exec(inner)
        const body = (hintMatch ? hintMatch[2]! : inner).trim()
        if (body.startsWith('--')) {
          const parsed = splitVarArgs(body)
          if (parsed) {
            names.add(parsed.name)
            if (parsed.fallback !== undefined) scan(parsed.fallback)
          }
          i = close
        }
      }
    }
  }
  scan(utility)
  return [...names]
}

const EMPTY_SCOPE: Readonly<CSSVariables> = Object.freeze({})

/**
 * Merges a variable scope's own values over its parent scope's merged values, so nested
 * scopes merge and the innermost wins. Names without `--` warn and are skipped. Returns
 * frozen plain data, reusing `parent` when the child sets nothing.
 */
export function mergeScopedVariables(
  parent: Readonly<CSSVariables> | undefined,
  own: Readonly<CSSVariables>,
): Readonly<CSSVariables> {
  let merged: Record<string, CSSVariableValue> | undefined
  for (const [name, value] of Object.entries(own)) {
    if (value === undefined) continue
    if (!isValidVariableName(name)) {
      console.warn(`[nitrowind] CSS variable name must start with "--": "${name}"`)
      continue
    }
    if (merged === undefined) merged = { ...parent } as Record<string, CSSVariableValue>
    merged[name] = value
  }
  if (merged === undefined) return parent ?? EMPTY_SCOPE
  return Object.freeze(merged) as Readonly<CSSVariables>
}

/** The CSS variable names that the `var()` calls in `values` read, sorted. */
export function referencedVariableNames(values: Readonly<CSSVariables>): string[] {
  const names = new Set<string>()
  for (const value of Object.values(values)) {
    if (typeof value !== 'string' || !hasVarCall(value)) continue
    for (const name of extractVariableNames(value)) names.add(name)
  }
  return [...names].sort()
}

/** Creates the variable registry for a NitroWind instance and validates variable names / theme coverage. */
export function createVariableRegistry(
  shared: Readonly<CSSVariables> | undefined,
  themes: Readonly<Record<string, ThemeDefinition>>,
  isDev: boolean,
): VariableRegistry {
  const sharedVars: Record<string, CSSVariableValue> = copyVariables(shared)
  const themeVars: Record<string, Record<string, CSSVariableValue>> = {}
  const allThemeDeclared = new Set<string>()
  const themeNames = Object.keys(themes)

  for (const themeName of themeNames) {
    const vars = copyVariables(themes[themeName]?.variables)
    themeVars[themeName] = vars
    for (const key of Object.keys(vars)) allThemeDeclared.add(key)
  }

  if (isDev && allThemeDeclared.size > 0) {
    for (const varName of [...allThemeDeclared].sort()) {
      if (Object.prototype.hasOwnProperty.call(sharedVars, varName)) continue
      const missingThemes = themeNames.filter(
        (themeName) => !Object.prototype.hasOwnProperty.call(themeVars[themeName], varName),
      )
      if (missingThemes.length > 0) {
        console.warn(
          `[nitrowind] CSS variable "${varName}" is declared in some themes but missing in: ${missingThemes.join(', ')}`,
        )
      }
    }
  }

  function lookupRaw(
    name: string,
    theme: string,
    scope?: Readonly<CSSVariables>,
    outerScope?: Readonly<CSSVariables>,
  ): CSSVariableValue | undefined {
    if (scope !== undefined && Object.prototype.hasOwnProperty.call(scope, name)) {
      const scoped = scope[name as keyof CSSVariables]
      if (scoped !== undefined) return scoped
    }
    const perTheme = themeVars[theme]
    if (perTheme !== undefined && Object.prototype.hasOwnProperty.call(perTheme, name)) {
      return perTheme[name]
    }
    if (outerScope !== undefined && Object.prototype.hasOwnProperty.call(outerScope, name)) {
      const outer = outerScope[name as keyof CSSVariables]
      if (outer !== undefined) return outer
    }
    if (Object.prototype.hasOwnProperty.call(sharedVars, name)) {
      return sharedVars[name]
    }
    return undefined
  }

  function expandInner(
    expr: string,
    theme: string,
    scope: Readonly<CSSVariables> | undefined,
    outerScope: Readonly<CSSVariables> | undefined,
    visiting: Set<string>,
    readVars: Set<string>,
  ): { ok: true; value: string } | { ok: false; kind: 'missing' | 'cycle'; variable?: string } {
    let out = ''
    let i = 0
    while (i < expr.length) {
      if (
        (expr[i] === 'v' || expr[i] === 'V') &&
        expr.slice(i, i + 4).toLowerCase() === 'var(' &&
        (i === 0 || !/[A-Za-z0-9_-]/.test(expr[i - 1]!))
      ) {
        const close = findMatchingClose(expr, i + 3, '(', ')')
        if (close === -1) {
          out += expr.slice(i)
          break
        }
        const inner = expr.slice(i + 4, close)
        const parsed = splitVarArgs(inner)
        if (!parsed) {
          return { ok: false, kind: 'missing' }
        }
        const { name, fallback } = parsed
        readVars.add(name)
        if (visiting.has(name)) {
          return { ok: false, kind: 'cycle', variable: name }
        }
        const raw = lookupRaw(name, theme, scope, outerScope)
        if (raw === undefined) {
          if (fallback !== undefined) {
            const expandedFallback = expandInner(fallback, theme, scope, outerScope, visiting, readVars)
            if (!expandedFallback.ok) return expandedFallback
            out += expandedFallback.value
            i = close + 1
            continue
          }
          return { ok: false, kind: 'missing', variable: name }
        }
        const rawStr = String(raw)
        visiting.add(name)
        try {
          const expanded = expandInner(rawStr, theme, scope, outerScope, visiting, readVars)
          if (!expanded.ok) {
            return expanded.variable === undefined ? { ...expanded, variable: name } : expanded
          }
          out += expanded.value
        } finally {
          visiting.delete(name)
        }
        i = close + 1
        continue
      }
      out += expr[i]
      i++
    }
    return { ok: true, value: out }
  }

  function expandExpression(
    expr: string,
    theme: string,
    scope?: Readonly<CSSVariables>,
    options?: { outerScope?: Readonly<CSSVariables> },
  ): ExpandResult {
    const visiting = new Set<string>()
    const readVars = new Set<string>()
    const result = expandInner(expr, theme, scope, options?.outerScope, visiting, readVars)
    if (!result.ok) return result
    return { ok: true, value: result.value, variables: [...readVars] }
  }

  function expandVariable(
    name: string,
    theme: string,
    scope?: Readonly<CSSVariables>,
    options?: { outerScope?: Readonly<CSSVariables> },
  ): ExpandResult {
    return expandExpression(`var(${name})`, theme, scope, options)
  }

  function getCSSVariable(
    name: string,
    theme: string,
    scope?: Readonly<CSSVariables>,
    outerScope?: Readonly<CSSVariables>,
  ): string | undefined {
    const result = expandVariable(name, theme, scope, { outerScope })
    return result.ok ? result.value : undefined
  }

  function expandAffected(directlyChanged: ReadonlySet<string>, theme: string): Set<string> {
    const affected = new Set<string>(directlyChanged)
    const allNames = new Set<string>(Object.keys(sharedVars))
    const perTheme = themeVars[theme]
    if (perTheme !== undefined) {
      for (const key of Object.keys(perTheme)) allNames.add(key)
    }

    const refs = new Map<string, string[]>()
    for (const name of allNames) {
      if (affected.has(name)) continue
      const raw = lookupRaw(name, theme)
      if (typeof raw === 'string' && hasVarCall(raw)) {
        refs.set(name, extractVariableNames(raw))
      }
    }

    let grew = true
    while (grew) {
      grew = false
      for (const [name, deps] of refs) {
        if (affected.has(name)) continue
        if (deps.some((dep) => affected.has(dep))) {
          affected.add(name)
          grew = true
        }
      }
    }

    return affected
  }

  function update(
    updates: Readonly<CSSVariables>,
    activeTheme: string,
    targetTheme?: string,
    observedThemes?: Iterable<string>,
  ): ReadonlyMap<string, ReadonlySet<string>> {
    if (targetTheme !== undefined && !Object.prototype.hasOwnProperty.call(themeVars, targetTheme)) {
      throw new Error(`[nitrowind] Unregistered theme "${targetTheme}"`)
    }
    const target = targetTheme !== undefined ? themeVars[targetTheme]! : sharedVars
    const themesToCheck = new Set<string>()
    if (targetTheme === undefined) {
      themesToCheck.add(activeTheme)
      if (observedThemes !== undefined) {
        for (const theme of observedThemes) themesToCheck.add(theme)
      }
    } else if (targetTheme === activeTheme) {
      themesToCheck.add(targetTheme)
    } else if (observedThemes !== undefined) {
      for (const theme of observedThemes) {
        if (theme === targetTheme) {
          themesToCheck.add(targetTheme)
          break
        }
      }
    }

    const directlyChangedByTheme = new Map<string, Set<string>>()
    const beforeByTheme = new Map<string, CSSVariableValue | undefined>()

    for (const [name, value] of Object.entries(updates)) {
      if (value === undefined) continue
      if (!isValidVariableName(name)) {
        console.warn(`[nitrowind] CSS variable name must start with "--": "${name}"`)
        continue
      }
      if (themesToCheck.size > 0) {
        beforeByTheme.clear()
        for (const theme of themesToCheck) {
          beforeByTheme.set(theme, lookupRaw(name, theme))
        }
      }
      const hadOwnBefore = targetTheme !== undefined && Object.prototype.hasOwnProperty.call(target, name)
      target[name] = value
      for (const theme of themesToCheck) {
        const after = lookupRaw(name, theme)
        // Newly declaring a variable on a theme changes its layer from shared to per-theme,
        // which can shadow an outer ScopedVariables even when the value equals sharedVars[name].
        const newlyDeclaredOnTheme = targetTheme === theme && !hadOwnBefore
        if (newlyDeclaredOnTheme || !Object.is(beforeByTheme.get(theme), after)) {
          let changed = directlyChangedByTheme.get(theme)
          if (changed === undefined) {
            changed = new Set()
            directlyChangedByTheme.set(theme, changed)
          }
          changed.add(name)
        }
      }
    }

    const affectedByTheme = new Map<string, ReadonlySet<string>>()
    for (const [theme, directlyChanged] of directlyChangedByTheme) {
      if (directlyChanged.size > 0) {
        affectedByTheme.set(theme, expandAffected(directlyChanged, theme))
      }
    }
    return affectedByTheme
  }

  return { lookupRaw, expandExpression, expandVariable, getCSSVariable, update }
}
