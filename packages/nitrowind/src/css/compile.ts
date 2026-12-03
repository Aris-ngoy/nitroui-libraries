import type { PackedColor } from '../color'
import { tailwindTokens } from '../tokens/tailwind.generated'
import type {
  NitroFontWeight,
  TokenBoxShadow,
  TokenDropShadow,
  TokenFontSize,
  TokenLineHeight,
  Tokens,
  TokensConfig,
  TokensInput,
} from '../tokens/types'
import type { ColorScheme, CSSVariableValue } from '../types'
import { hasVarCall } from '../variables'
import { validateRawDeclaration } from './declarations'
import { parseStylesheet } from './parser'
import {
  type CSSAtRuleNode,
  type CSSCustomClassDefinition,
  type CSSCustomClassEntry,
  type CSSCustomClassRank,
  type CSSDeclarationNode,
  type CSSLocation,
  type CSSNode,
  CSSParseError,
  type CSSRuleNode,
  type CSSThemeEntry,
  type CSSTokenNamespace,
  type CSSTokenResets,
  type CSSWarning,
  type CSSWarningCode,
  type NitroWindCSSConfig,
  type ParseCSSOptions,
} from './types'
import {
  parseCSSBoxShadows,
  parseCSSBreakpoint,
  parseCSSColor,
  parseCSSDropShadows,
  parseCSSFontWeight,
  parseCSSLength,
  parseCSSLengthOrPercent,
  parseCSSLineHeight,
  parseCSSRatio,
  parseImportSpecifier,
  resolveRelativeImportKey,
} from './values'

const PRESET_IMPORTS = new Set(['tailwindcss', 'nitrowind', 'uniwind'])

const ALL_TOKEN_NAMESPACES: readonly CSSTokenNamespace[] = [
  'colors',
  'fontSize',
  'fontWeight',
  'leading',
  'radius',
  'shadow',
  'insetShadow',
  'dropShadow',
  'container',
  'aspect',
  'breakpoints',
  'spacingScale',
]

interface TokenPrefixSpec {
  readonly prefix: string
  readonly namespace: CSSTokenNamespace
}

/** Ordered longest-prefix first so `--inset-shadow-` matches before `--shadow-`, etc. */
const TOKEN_PREFIXES: readonly TokenPrefixSpec[] = [
  { prefix: '--inset-shadow-', namespace: 'insetShadow' },
  { prefix: '--drop-shadow-', namespace: 'dropShadow' },
  { prefix: '--font-weight-', namespace: 'fontWeight' },
  { prefix: '--breakpoint-', namespace: 'breakpoints' },
  { prefix: '--container-', namespace: 'container' },
  { prefix: '--spacing-', namespace: 'spacingScale' },
  { prefix: '--leading-', namespace: 'leading' },
  { prefix: '--shadow-', namespace: 'shadow' },
  { prefix: '--radius-', namespace: 'radius' },
  { prefix: '--aspect-', namespace: 'aspect' },
  { prefix: '--color-', namespace: 'colors' },
  { prefix: '--text-', namespace: 'fontSize' },
]

interface MatchedTokenVar {
  readonly namespace: CSSTokenNamespace
  readonly key: string
  readonly lineHeightFor?: string
}

function matchTokenVariable(name: string): MatchedTokenVar | null {
  if (!name.startsWith('--')) return null
  for (const { prefix, namespace } of TOKEN_PREFIXES) {
    if (!name.startsWith(prefix)) continue
    const suffix = name.slice(prefix.length)
    if (!suffix) return null
    if (namespace === 'fontSize') {
      if (suffix.startsWith('shadow-')) return null
      if (suffix.endsWith('--line-height')) {
        const sizeKey = suffix.slice(0, -'--line-height'.length)
        return sizeKey ? { namespace: 'fontSize', key: sizeKey, lineHeightFor: sizeKey } : null
      }
      if (suffix.includes('--')) return null
    }
    return { namespace, key: suffix }
  }
  return null
}

interface PendingInlineLineHeight {
  readonly raw: string
  readonly location: CSSLocation
}

interface MutableThemeEntry {
  colorScheme?: ColorScheme
  readonly variables: Record<string, CSSVariableValue>
  readonly location?: CSSLocation
}

interface MutableCustomClassEntry {
  rank: CSSCustomClassRank
  readonly entries: CSSCustomClassEntry[]
  readonly applyLocations: Map<string, CSSLocation>
}

interface CompilerState {
  readonly imports: string[]
  readonly warnings: CSSWarning[]
  readonly variables: Record<string, CSSVariableValue>
  readonly themes: Record<string, MutableThemeEntry>
  readonly customClasses: Record<string, MutableCustomClassEntry>
  readonly themeVarLocations: Map<string, CSSLocation>
  readonly resetNamespaces: Set<CSSTokenNamespace>
  readonly resetKeys: Map<CSSTokenNamespace, Set<string>>
  readonly resetPrefixes: Map<CSSTokenNamespace, Set<string>>
  spacing?: number | string
  readonly spacingScale: Record<string, number | string>
  readonly colors: Record<string, PackedColor | string>
  readonly fontSize: Record<string, TokenFontSize | string>
  readonly inlineLineHeights: Map<string, PendingInlineLineHeight>
  readonly varLineHeights: Set<string>
  readonly fontWeight: Record<string, NitroFontWeight | string>
  readonly leading: Record<string, TokenLineHeight>
  readonly radius: Record<string, number | string>
  readonly shadow: Record<string, TokenBoxShadow[] | string>
  readonly insetShadow: Record<string, TokenBoxShadow[] | string>
  readonly dropShadow: Record<string, TokenDropShadow[] | string>
  readonly container: Record<string, number | string>
  readonly aspect: Record<string, number | string>
  readonly breakpoints: Record<string, number>
  readonly importStack: string[]
  warn(code: CSSWarningCode, message: string, location: CSSLocation): void
}

function getNamespaceBucket(state: CompilerState, namespace: CSSTokenNamespace): Record<string, unknown> {
  switch (namespace) {
    case 'colors':
      return state.colors
    case 'fontSize':
      return state.fontSize
    case 'fontWeight':
      return state.fontWeight
    case 'leading':
      return state.leading
    case 'radius':
      return state.radius
    case 'shadow':
      return state.shadow
    case 'insetShadow':
      return state.insetShadow
    case 'dropShadow':
      return state.dropShadow
    case 'container':
      return state.container
    case 'aspect':
      return state.aspect
    case 'breakpoints':
      return state.breakpoints
    case 'spacingScale':
      return state.spacingScale
  }
}

function deleteVariablesForPrefix(variables: Record<string, CSSVariableValue>, varPrefix: string): void {
  for (const key of Object.keys(variables)) {
    if (key.startsWith(varPrefix)) delete variables[key]
  }
}

function clearNamespace(state: CompilerState, namespace: CSSTokenNamespace, varPrefix?: string): void {
  state.resetNamespaces.add(namespace)
  state.resetKeys.delete(namespace)
  state.resetPrefixes.delete(namespace)
  const bucket = getNamespaceBucket(state, namespace)
  for (const key of Object.keys(bucket)) delete bucket[key]
  if (namespace === 'fontSize') {
    state.inlineLineHeights.clear()
    state.varLineHeights.clear()
  }
  if (varPrefix !== undefined) {
    deleteVariablesForPrefix(state.variables, varPrefix)
  }
}

function clearNamespacePrefix(
  state: CompilerState,
  namespace: CSSTokenNamespace,
  keyPrefix: string,
  varPrefix: string,
): void {
  let set = state.resetPrefixes.get(namespace)
  if (set === undefined) {
    set = new Set()
    state.resetPrefixes.set(namespace, set)
  }
  set.add(keyPrefix)
  const bucket = getNamespaceBucket(state, namespace)
  for (const key of Object.keys(bucket)) {
    if (key.startsWith(keyPrefix)) delete bucket[key]
  }
  deleteVariablesForPrefix(state.variables, varPrefix)
}

function clearNamespaceKey(state: CompilerState, namespace: CSSTokenNamespace, key: string, varName: string): void {
  let set = state.resetKeys.get(namespace)
  if (set === undefined) {
    set = new Set()
    state.resetKeys.set(namespace, set)
  }
  set.add(key)
  const bucket = getNamespaceBucket(state, namespace)
  delete bucket[key]
  if (namespace === 'fontSize') {
    state.inlineLineHeights.delete(key)
    state.varLineHeights.delete(key)
  }
  delete state.variables[varName]
}

function unmarkResetKey(state: CompilerState, namespace: CSSTokenNamespace, key: string): void {
  state.resetKeys.get(namespace)?.delete(key)
}

function applyInitialReset(state: CompilerState, property: string, location: CSSLocation): boolean {
  if (property === '--*') {
    for (const ns of ALL_TOKEN_NAMESPACES) {
      clearNamespace(state, ns)
    }
    for (const spec of TOKEN_PREFIXES) {
      deleteVariablesForPrefix(state.variables, spec.prefix)
    }
    return true
  }
  for (const { prefix, namespace } of TOKEN_PREFIXES) {
    if (!property.startsWith(prefix)) continue
    const suffix = property.slice(prefix.length)
    if (suffix === '*') {
      clearNamespace(state, namespace, prefix)
      return true
    }
    if (suffix.endsWith('-*')) {
      const keyPrefix = suffix.slice(0, -1) // e.g. 'red-'
      clearNamespacePrefix(state, namespace, keyPrefix, `${prefix}${keyPrefix}`)
      return true
    }
    if (namespace === 'fontSize' && suffix.startsWith('shadow-')) return false
    if (namespace === 'fontSize' && suffix.endsWith('--line-height')) {
      const sizeKey = suffix.slice(0, -'--line-height'.length)
      if (!sizeKey) return false
      state.inlineLineHeights.delete(sizeKey)
      state.varLineHeights.delete(sizeKey)
      delete state.variables[property]
      const existing = state.fontSize[sizeKey]
      if (existing && typeof existing === 'object') {
        state.fontSize[sizeKey] = { fontSize: existing.fontSize }
      }
      return true
    }
    clearNamespaceKey(state, namespace, suffix, property)
    return true
  }
  state.warn('unsupported-declaration', `Unsupported initial reset "${property}: initial"`, location)
  return true
}

function registerVarBackedToken(
  state: CompilerState,
  property: string,
  value: string,
  location: CSSLocation,
  fromVariant = false,
): void {
  if (property === '--spacing') {
    state.spacing = 'var(--spacing)'
    return
  }
  const matched = matchTokenVariable(property)
  if (matched === null) return

  const { namespace, key, lineHeightFor } = matched
  unmarkResetKey(state, namespace, key)

  if (namespace === 'breakpoints') {
    if (fromVariant) {
      state.warn(
        'unsupported-declaration',
        `Breakpoint "${property}" cannot be scoped to @variant; declare it in @theme or :root`,
        location,
      )
      return
    }
    const bp = parseCSSBreakpoint(value)
    if (bp === null) {
      state.warn('invalid-token-value', `Invalid breakpoint length "${value}" for "${property}"`, location)
      return
    }
    state.breakpoints[key] = bp
    return
  }

  if (namespace === 'fontSize') {
    if (lineHeightFor !== undefined) {
      state.varLineHeights.add(lineHeightFor)
      state.inlineLineHeights.delete(lineHeightFor)
      const existing = state.fontSize[lineHeightFor]
      if (existing !== undefined) {
        const fontSize = typeof existing === 'string' ? existing : existing.fontSize
        state.fontSize[lineHeightFor] = { fontSize, lineHeight: `var(${property})` }
      } else if (!state.resetNamespaces.has('fontSize') && !state.resetKeys.get('fontSize')?.has(lineHeightFor)) {
        const fallback = tailwindTokens.fontSize[lineHeightFor]
        if (fallback !== undefined) {
          const fontSize = typeof fallback === 'string' ? fallback : fallback.fontSize
          state.fontSize[lineHeightFor] = { fontSize, lineHeight: `var(${property})` }
        }
      }
      return
    }
    state.inlineLineHeights.delete(key)
    const lhVar = `--text-${key}--line-height`
    if (state.varLineHeights.has(key)) {
      state.fontSize[key] = { fontSize: `var(${property})`, lineHeight: `var(${lhVar})` }
    } else {
      state.fontSize[key] = `var(${property})`
    }
    return
  }

  const bucket = getNamespaceBucket(state, namespace)
  bucket[key] = `var(${property})`
}

function registerInlineToken(state: CompilerState, property: string, value: string, location: CSSLocation): void {
  const isVarExpr = hasVarCall(value)

  if (property === '--spacing') {
    if (isVarExpr) {
      state.spacing = value
      return
    }
    const len = parseCSSLength(value)
    if (len === null) {
      state.warn('invalid-token-value', `Invalid spacing value "${value}" for "--spacing"`, location)
      return
    }
    state.spacing = len
    return
  }

  const matched = matchTokenVariable(property)
  if (matched === null) return

  const { namespace, key, lineHeightFor } = matched
  unmarkResetKey(state, namespace, key)

  if (namespace === 'fontSize' && lineHeightFor !== undefined) {
    state.varLineHeights.delete(lineHeightFor)
    state.inlineLineHeights.set(lineHeightFor, { raw: value, location })
    return
  }

  if (isVarExpr && namespace !== 'breakpoints') {
    if (namespace === 'fontSize') {
      state.varLineHeights.delete(key)
      state.fontSize[key] = value
    } else {
      getNamespaceBucket(state, namespace)[key] = value
    }
    return
  }

  switch (namespace) {
    case 'colors': {
      const color = parseCSSColor(value)
      if (color === null) {
        state.warn('invalid-token-value', `Invalid color "${value}" for "${property}"`, location)
        return
      }
      state.colors[key] = color
      return
    }
    case 'fontSize': {
      const len = parseCSSLength(value)
      if (len === null) {
        state.warn('invalid-token-value', `Invalid font size "${value}" for "${property}"`, location)
        return
      }
      state.varLineHeights.delete(key)
      state.fontSize[key] = { fontSize: len }
      return
    }
    case 'fontWeight': {
      const weight = parseCSSFontWeight(value)
      if (weight === null) {
        state.warn('invalid-token-value', `Invalid font weight "${value}" for "${property}"`, location)
        return
      }
      state.fontWeight[key] = weight
      return
    }
    case 'leading': {
      const lh = parseCSSLineHeight(value)
      if (lh === null) {
        state.warn('invalid-token-value', `Invalid line height "${value}" for "${property}"`, location)
        return
      }
      state.leading[key] = lh.kind === 'points' ? { points: lh.value } : lh.value
      return
    }
    case 'radius': {
      const len = parseCSSLength(value)
      if (len === null) {
        state.warn('invalid-token-value', `Invalid radius "${value}" for "${property}"`, location)
        return
      }
      state.radius[key] = len
      return
    }
    case 'spacingScale': {
      const len = parseCSSLengthOrPercent(value)
      if (len === null) {
        state.warn('invalid-token-value', `Invalid spacing "${value}" for "${property}"`, location)
        return
      }
      state.spacingScale[key] = len
      return
    }
    case 'shadow': {
      const shadows = parseCSSBoxShadows(value, false)
      if (shadows === null) {
        state.warn('invalid-token-value', `Invalid box-shadow "${value}" for "${property}"`, location)
        return
      }
      state.shadow[key] = shadows
      return
    }
    case 'insetShadow': {
      const shadows = parseCSSBoxShadows(value, true)
      if (shadows === null) {
        state.warn('invalid-token-value', `Invalid inset box-shadow "${value}" for "${property}"`, location)
        return
      }
      state.insetShadow[key] = shadows
      return
    }
    case 'dropShadow': {
      const shadows = parseCSSDropShadows(value)
      if (shadows === null) {
        state.warn('invalid-token-value', `Invalid drop-shadow "${value}" for "${property}"`, location)
        return
      }
      state.dropShadow[key] = shadows
      return
    }
    case 'container': {
      const len = parseCSSLength(value)
      if (len === null) {
        state.warn('invalid-token-value', `Invalid container width "${value}" for "${property}"`, location)
        return
      }
      state.container[key] = len
      return
    }
    case 'aspect': {
      const ratio = parseCSSRatio(value)
      if (ratio === null) {
        state.warn('invalid-token-value', `Invalid aspect ratio "${value}" for "${property}"`, location)
        return
      }
      state.aspect[key] = ratio
      return
    }
    case 'breakpoints': {
      const bp = parseCSSBreakpoint(value)
      if (bp === null) {
        state.warn('invalid-token-value', `Invalid breakpoint length "${value}" for "${property}"`, location)
        return
      }
      state.breakpoints[key] = bp
      return
    }
  }
}

function compileThemeBlock(state: CompilerState, node: CSSAtRuleNode): void {
  const mode = node.prelude.trim().toLowerCase()
  const isInline = mode === 'inline'
  if (mode !== '' && !isInline) {
    state.warn('unsupported-at-rule', `Unsupported @theme modifier "${node.prelude}"`, node.location)
    return
  }
  if (!node.nodes) {
    state.warn('unsupported-at-rule', 'Expected "{ ... }" block for @theme', node.location)
    return
  }

  for (const child of node.nodes) {
    if (child.kind !== 'declaration') {
      state.warn(
        child.kind === 'at-rule' ? 'unsupported-at-rule' : 'unsupported-rule',
        `Unexpected ${child.kind === 'at-rule' ? `@${child.name}` : child.selector} inside @theme`,
        child.location,
      )
      continue
    }
    compileThemeDeclaration(state, child, isInline)
  }
}

function compileThemeDeclaration(state: CompilerState, decl: CSSDeclarationNode, isInline: boolean): void {
  const { property, value, location } = decl
  if (!property.startsWith('--')) {
    state.warn('unsupported-declaration', `Expected CSS variable ("--*") inside @theme, got "${property}"`, location)
    return
  }
  if (value.trim().toLowerCase() === 'initial') {
    applyInitialReset(state, property, location)
    return
  }
  if (isInline) {
    registerInlineToken(state, property, value, location)
    return
  }
  state.variables[property] = value
  registerVarBackedToken(state, property, value, location)
}

function compileImport(
  state: CompilerState,
  node: CSSAtRuleNode,
  currentFile: string | undefined,
  options: ParseCSSOptions,
): void {
  const specifier = parseImportSpecifier(node.prelude)
  if (specifier === null) {
    state.warn('unresolved-import', `Invalid @import specifier "${node.prelude}"`, node.location)
    return
  }

  if (PRESET_IMPORTS.has(specifier)) {
    state.imports.push(specifier)
    return
  }

  const isRelative = specifier.startsWith('./') || specifier.startsWith('../')
  if (!options.resolveImport) {
    const hint = isRelative
      ? `Relative @import "${specifier}" cannot be resolved without a "resolveImport" hook or the "nitrowind/plugin" bundler plugin`
      : `Unsupported @import "${specifier}"`
    state.warn('unresolved-import', hint, node.location)
    return
  }

  const resolved = options.resolveImport(specifier, currentFile)
  const importedCss = typeof resolved === 'string' ? resolved : resolved.css
  const importedFile =
    typeof resolved === 'string'
      ? resolveRelativeImportKey(specifier, currentFile)
      : (resolved.filename ?? resolveRelativeImportKey(specifier, currentFile))

  if (state.importStack.includes(importedFile)) {
    const chain = [...state.importStack, importedFile].join(' -> ')
    throw new CSSParseError(`Circular @import detected: ${chain}`, node.location)
  }

  state.imports.push(specifier)
  state.importStack.push(importedFile)
  try {
    const ast = parseStylesheet(importedCss, { filename: importedFile })
    compileNodes(state, ast.nodes, importedFile, options)
  } finally {
    state.importStack.pop()
  }
}

function compileVariantBlock(state: CompilerState, node: CSSAtRuleNode): void {
  const themeName = node.prelude.trim()
  if (!themeName || /[\s:[\]]/.test(themeName)) {
    throw new CSSParseError(`Invalid theme name "${themeName}" in @variant`, node.location)
  }
  if (!node.nodes) {
    state.warn('unsupported-at-rule', `Expected "{ ... }" block for @variant ${themeName}`, node.location)
    return
  }

  let entry = state.themes[themeName]
  if (entry === undefined) {
    entry = {
      colorScheme: themeName === 'light' ? 'light' : themeName === 'dark' ? 'dark' : undefined,
      variables: {},
      location: node.location,
    }
    state.themes[themeName] = entry
  }

  for (const child of node.nodes) {
    if (child.kind !== 'declaration') {
      state.warn(
        child.kind === 'at-rule' ? 'unsupported-at-rule' : 'unsupported-rule',
        `Unexpected ${child.kind === 'at-rule' ? `@${child.name}` : child.selector} inside @variant ${themeName}`,
        child.location,
      )
      continue
    }
    const propLower = child.property.toLowerCase()
    if (propLower === 'color-scheme') {
      const scheme = child.value.trim().toLowerCase()
      if (scheme !== 'light' && scheme !== 'dark') {
        throw new CSSParseError(
          `Invalid color-scheme "${child.value}" for @variant ${themeName}; expected "light" or "dark"`,
          child.location,
        )
      }
      if (themeName === 'light' && scheme !== 'light') {
        throw new CSSParseError('Built-in theme "light" must have color-scheme "light"', child.location)
      }
      if (themeName === 'dark' && scheme !== 'dark') {
        throw new CSSParseError('Built-in theme "dark" must have color-scheme "dark"', child.location)
      }
      entry.colorScheme = scheme
      continue
    }
    if (!child.property.startsWith('--')) {
      state.warn(
        'unsupported-declaration',
        `Unsupported property "${child.property}" inside @variant ${themeName}`,
        child.location,
      )
      continue
    }
    entry.variables[child.property] = child.value
    if (!state.themeVarLocations.has(child.property)) {
      state.themeVarLocations.set(child.property, child.location)
    }
    registerVarBackedToken(state, child.property, child.value, child.location, true)
  }
}

function compileRootRule(state: CompilerState, rule: CSSRuleNode): void {
  for (const child of rule.nodes) {
    if (child.kind === 'at-rule' && child.name === 'variant') {
      compileVariantBlock(state, child)
      continue
    }
    if (child.kind === 'declaration') {
      if (!child.property.startsWith('--')) {
        state.warn('unsupported-declaration', `Unsupported property "${child.property}" inside :root`, child.location)
        continue
      }
      state.variables[child.property] = child.value
      registerVarBackedToken(state, child.property, child.value, child.location)
      continue
    }
    state.warn(
      child.kind === 'at-rule' ? 'unsupported-at-rule' : 'unsupported-rule',
      `Unexpected ${child.kind === 'at-rule' ? `@${child.name}` : child.selector} inside :root`,
      child.location,
    )
  }
}

const CLASS_SELECTOR_RE = /^\.(-?[A-Za-z_][A-Za-z0-9_-]*)$/
const UTILITY_NAME_RE = /^-?[A-Za-z0-9_][A-Za-z0-9_-]*$/

function extractBareClassName(rawToken: string): string {
  let bracketDepth = 0
  let parenDepth = 0
  let start = 0
  for (let i = 0; i < rawToken.length; i++) {
    const ch = rawToken[i]
    if (ch === '[') bracketDepth++
    else if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1)
    else if (ch === '(') parenDepth++
    else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1)
    else if (ch === ':' && bracketDepth === 0 && parenDepth === 0) {
      start = i + 1
    }
  }
  let bare = rawToken.slice(start)
  if (bare.startsWith('!')) bare = bare.slice(1)
  else if (bare.endsWith('!')) bare = bare.slice(0, -1)
  return bare
}

function compileCustomClassBody(
  state: CompilerState,
  nodes: readonly CSSNode[],
  applyLocations: Map<string, CSSLocation>,
): CSSCustomClassEntry[] {
  const entries: CSSCustomClassEntry[] = []
  for (const child of nodes) {
    if (child.kind === 'at-rule') {
      if (child.name === 'apply') {
        if (child.nodes !== undefined) {
          state.warn('unsupported-at-rule', 'Unexpected "{ ... }" block on @apply', child.location)
          continue
        }
        const classes = child.prelude.split(/\s+/).filter(Boolean)
        if (classes.length === 0) continue
        for (const cls of classes) {
          const target = extractBareClassName(cls)
          if (target && !applyLocations.has(target)) {
            applyLocations.set(target, child.location)
          }
        }
        entries.push({ kind: 'apply', classes })
        continue
      }
      if (child.name === 'variant') {
        const variant = child.prelude.trim()
        if (!variant || /[\s:]/.test(variant)) {
          state.warn('unsupported-at-rule', `Unsupported @variant "${child.prelude}"`, child.location)
          continue
        }
        if (!child.nodes) {
          state.warn('unsupported-at-rule', `Expected "{ ... }" block for @variant ${variant}`, child.location)
          continue
        }
        const nested = compileCustomClassBody(state, child.nodes, applyLocations)
        if (nested.length > 0) {
          entries.push({ kind: 'variant', variant, entries: nested })
        }
        continue
      }
      state.warn('unsupported-at-rule', `Unsupported at-rule "@${child.name}" inside custom class`, child.location)
      continue
    }
    if (child.kind === 'rule') {
      state.warn('unsupported-rule', `Unsupported nested selector "${child.selector}"`, child.location)
      continue
    }
    const validated = validateRawDeclaration(child.property, child.value)
    if (!validated.ok) {
      state.warn('unsupported-declaration', validated.reason, child.location)
      continue
    }
    if (!validated.noop) {
      entries.push({
        kind: 'declaration',
        property: child.property.toLowerCase(),
        value: child.value.trim(),
      })
    }
  }
  return entries
}

function registerCustomClass(
  state: CompilerState,
  className: string,
  rank: CSSCustomClassRank,
  entries: readonly CSSCustomClassEntry[],
  applyLocations: ReadonlyMap<string, CSSLocation>,
): void {
  let target = state.customClasses[className]
  if (target === undefined) {
    target = { rank, entries: [], applyLocations: new Map() }
    state.customClasses[className] = target
  } else if (rank === 'utility') {
    target.rank = 'utility'
  }
  for (const entry of entries) {
    target.entries.push(entry)
  }
  for (const [applied, loc] of applyLocations) {
    if (!target.applyLocations.has(applied)) {
      target.applyLocations.set(applied, loc)
    }
  }
}

function compileCustomClassRule(state: CompilerState, rule: CSSRuleNode, rank: CSSCustomClassRank): void {
  const parts = rule.selector
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
  const validNames: string[] = []
  for (const part of parts) {
    const match = CLASS_SELECTOR_RE.exec(part)
    if (match) {
      validNames.push(match[1]!)
    } else {
      state.warn('unsupported-rule', `Unsupported selector "${part}"`, rule.location)
    }
  }
  if (validNames.length === 0) return
  const applyLocations = new Map<string, CSSLocation>()
  const compiled = compileCustomClassBody(state, rule.nodes, applyLocations)
  for (const name of validNames) {
    registerCustomClass(state, name, rank, compiled, applyLocations)
  }
}

function compileUtilityBlock(state: CompilerState, node: CSSAtRuleNode): void {
  const name = node.prelude.trim()
  if (!UTILITY_NAME_RE.test(name)) {
    state.warn('unsupported-at-rule', `Unsupported @utility name "${node.prelude}"`, node.location)
    return
  }
  if (!node.nodes) {
    state.warn('unsupported-at-rule', `Expected "{ ... }" block for @utility ${name}`, node.location)
    return
  }
  const applyLocations = new Map<string, CSSLocation>()
  const compiled = compileCustomClassBody(state, node.nodes, applyLocations)
  registerCustomClass(state, name, 'utility', compiled, applyLocations)
}

function collectApplyTargets(entries: readonly CSSCustomClassEntry[], out: Set<string>): void {
  for (const entry of entries) {
    if (entry.kind === 'apply') {
      for (const cls of entry.classes) {
        const bare = extractBareClassName(cls)
        if (bare) out.add(bare)
      }
    } else if (entry.kind === 'variant') {
      collectApplyTargets(entry.entries, out)
    }
  }
}

/**
 * Validates that no custom class transitively `@apply`s itself.
 * Throws `CSSParseError` (with source location when available) on the first cycle found.
 */
export function detectCustomClassCycles(
  customClasses: Readonly<Record<string, CSSCustomClassDefinition>>,
  applyLocations?: Readonly<Record<string, ReadonlyMap<string, CSSLocation>>>,
): void {
  const state = new Map<string, 'visiting' | 'done'>()
  const stack: string[] = []

  const visit = (name: string): void => {
    state.set(name, 'visiting')
    stack.push(name)
    const def = customClasses[name]
    if (def !== undefined) {
      const targets = new Set<string>()
      collectApplyTargets(def.entries, targets)
      for (const target of targets) {
        if (!Object.prototype.hasOwnProperty.call(customClasses, target)) continue
        const targetState = state.get(target)
        if (targetState === 'visiting') {
          const cycleStart = stack.indexOf(target)
          const chain = [...stack.slice(cycleStart), target].join(' -> ')
          const loc = applyLocations?.[name]?.get(target) ?? { line: 1, column: 1 }
          throw new CSSParseError(`Circular @apply detected: ${chain}`, loc)
        }
        if (targetState === undefined) {
          visit(target)
        }
      }
    }
    stack.pop()
    state.set(name, 'done')
  }

  for (const name of Object.keys(customClasses)) {
    if (state.get(name) === undefined) visit(name)
  }
}

function compileLayerBlock(state: CompilerState, node: CSSAtRuleNode): void {
  const layerName = node.prelude.trim().toLowerCase()
  if (layerName === 'components' || layerName === 'utilities') {
    if (!node.nodes) {
      state.warn('unsupported-at-rule', `Expected "{ ... }" block for @layer ${layerName}`, node.location)
      return
    }
    const rank: CSSCustomClassRank = layerName === 'utilities' ? 'utility' : 'component'
    for (const child of node.nodes) {
      if (child.kind === 'rule') {
        compileCustomClassRule(state, child, rank)
        continue
      }
      if (child.kind === 'at-rule' && child.name === 'utility') {
        compileUtilityBlock(state, child)
        continue
      }
      state.warn(
        child.kind === 'at-rule' ? 'unsupported-at-rule' : 'unsupported-declaration',
        `Unexpected ${child.kind === 'at-rule' ? `@${child.name}` : child.property} inside @layer ${layerName}`,
        child.location,
      )
    }
    return
  }
  if (layerName !== 'theme') {
    state.warn('unsupported-at-rule', `Unsupported @layer "${node.prelude}"`, node.location)
    return
  }
  if (!node.nodes) {
    state.warn('unsupported-at-rule', 'Expected "{ ... }" block for @layer theme', node.location)
    return
  }
  for (const child of node.nodes) {
    if (child.kind === 'rule' && child.selector.trim() === ':root') {
      compileRootRule(state, child)
      continue
    }
    if (child.kind === 'at-rule' && child.name === 'variant') {
      compileVariantBlock(state, child)
      continue
    }
    state.warn(
      child.kind === 'at-rule'
        ? 'unsupported-at-rule'
        : child.kind === 'rule'
          ? 'unsupported-rule'
          : 'unsupported-declaration',
      `Unexpected ${child.kind === 'at-rule' ? `@${child.name}` : child.kind === 'rule' ? child.selector : child.property} inside @layer theme`,
      child.location,
    )
  }
}

function validateVariableParity(state: CompilerState): void {
  if (state.themeVarLocations.size === 0) return
  const themeNames = ['light', 'dark', ...Object.keys(state.themes).filter((t) => t !== 'light' && t !== 'dark')]
  for (const varName of [...state.themeVarLocations.keys()].sort()) {
    if (Object.prototype.hasOwnProperty.call(state.variables, varName)) continue
    const missing = themeNames.filter(
      (themeName) => !Object.prototype.hasOwnProperty.call(state.themes[themeName]?.variables ?? {}, varName),
    )
    if (missing.length > 0) {
      const location = state.themeVarLocations.get(varName)!
      state.warn(
        'variable-parity',
        `CSS variable "${varName}" is declared in some @variant themes with no :root/@theme fallback and is missing in: ${missing.join(', ')}`,
        location,
      )
    }
  }
}

function compileNodes(
  state: CompilerState,
  nodes: readonly CSSNode[],
  currentFile: string | undefined,
  options: ParseCSSOptions,
): void {
  for (const node of nodes) {
    if (node.kind === 'at-rule') {
      if (node.name === 'import') {
        compileImport(state, node, currentFile, options)
        continue
      }
      if (node.name === 'theme') {
        compileThemeBlock(state, node)
        continue
      }
      if (node.name === 'layer') {
        compileLayerBlock(state, node)
        continue
      }
      if (node.name === 'variant') {
        compileVariantBlock(state, node)
        continue
      }
      if (node.name === 'utility') {
        compileUtilityBlock(state, node)
        continue
      }
      state.warn('unsupported-at-rule', `Unsupported at-rule "@${node.name}"`, node.location)
      continue
    }
    if (node.kind === 'rule') {
      if (node.selector.trim() === ':root') {
        compileRootRule(state, node)
        continue
      }
      compileCustomClassRule(state, node, 'component')
      continue
    }
    state.warn('unsupported-declaration', `Unexpected top-level declaration "${node.property}"`, node.location)
  }
}

function finalizeInlineLineHeights(state: CompilerState): void {
  for (const [sizeKey, pending] of state.inlineLineHeights) {
    let existing = state.fontSize[sizeKey]
    if (
      existing === undefined &&
      !state.resetNamespaces.has('fontSize') &&
      !state.resetKeys.get('fontSize')?.has(sizeKey)
    ) {
      existing = tailwindTokens.fontSize[sizeKey]
    }
    if (existing === undefined) continue
    if (hasVarCall(pending.raw)) {
      const fontSize = typeof existing === 'string' ? existing : existing.fontSize
      state.fontSize[sizeKey] = { fontSize, lineHeight: pending.raw }
      continue
    }
    const parsed = parseCSSLineHeight(pending.raw)
    if (parsed === null) {
      state.warn(
        'invalid-token-value',
        `Invalid line height "${pending.raw}" for "--text-${sizeKey}--line-height"`,
        pending.location,
      )
      continue
    }
    if (typeof existing === 'string') {
      state.fontSize[sizeKey] = { fontSize: existing, lineHeight: parsed.value }
    } else if (parsed.kind === 'multiplier' && typeof existing.fontSize === 'number') {
      const lineHeight = Math.round(existing.fontSize * parsed.value * 1000) / 1000
      state.fontSize[sizeKey] = { fontSize: existing.fontSize, lineHeight }
    } else {
      state.fontSize[sizeKey] = { fontSize: existing.fontSize, lineHeight: parsed.value }
    }
  }
}

function buildTokensConfig(state: CompilerState): TokensConfig {
  const extend: TokensInput = {}
  if (state.spacing !== undefined) extend.spacing = state.spacing
  if (Object.keys(state.spacingScale).length > 0) extend.spacingScale = state.spacingScale
  if (Object.keys(state.colors).length > 0) extend.colors = state.colors
  if (Object.keys(state.fontSize).length > 0) extend.fontSize = state.fontSize
  if (Object.keys(state.fontWeight).length > 0) extend.fontWeight = state.fontWeight
  if (Object.keys(state.leading).length > 0) extend.leading = state.leading
  if (Object.keys(state.radius).length > 0) extend.radius = state.radius
  if (Object.keys(state.shadow).length > 0) extend.shadow = state.shadow
  if (Object.keys(state.insetShadow).length > 0) extend.insetShadow = state.insetShadow
  if (Object.keys(state.dropShadow).length > 0) extend.dropShadow = state.dropShadow
  if (Object.keys(state.container).length > 0) extend.container = state.container
  if (Object.keys(state.aspect).length > 0) extend.aspect = state.aspect
  if (Object.keys(state.breakpoints).length > 0) extend.breakpoints = state.breakpoints
  return Object.keys(extend).length > 0 ? { extend } : {}
}

function buildTokenResets(state: CompilerState): CSSTokenResets | undefined {
  const namespaces = [...state.resetNamespaces]
  const keys: Partial<Record<CSSTokenNamespace, string[]>> = {}
  for (const [ns, set] of state.resetKeys) {
    if (set.size > 0) keys[ns] = [...set]
  }
  const prefixes: Partial<Record<CSSTokenNamespace, string[]>> = {}
  for (const [ns, set] of state.resetPrefixes) {
    if (set.size > 0) prefixes[ns] = [...set]
  }
  const hasNs = namespaces.length > 0
  const hasKeys = Object.keys(keys).length > 0
  const hasPrefixes = Object.keys(prefixes).length > 0
  if (!hasNs && !hasKeys && !hasPrefixes) return undefined
  return {
    ...(hasNs ? { namespaces } : {}),
    ...(hasKeys ? { keys } : {}),
    ...(hasPrefixes ? { prefixes } : {}),
  }
}

/**
 * Parses a NitroWind / Tailwind v4 CSS stylesheet into a plain, JSON-serializable
 * `NitroWindCSSConfig` containing tokens, token resets, shared variables, themes, and warnings.
 */
export function parseCSS(css: string, options: ParseCSSOptions = {}): NitroWindCSSConfig {
  const warnings: CSSWarning[] = []
  const state: CompilerState = {
    imports: [],
    warnings,
    variables: {},
    themes: {},
    customClasses: {},
    themeVarLocations: new Map(),
    resetNamespaces: new Set(),
    resetKeys: new Map(),
    resetPrefixes: new Map(),
    spacingScale: {},
    colors: {},
    fontSize: {},
    inlineLineHeights: new Map(),
    varLineHeights: new Set(),
    fontWeight: {},
    leading: {},
    radius: {},
    shadow: {},
    insetShadow: {},
    dropShadow: {},
    container: {},
    aspect: {},
    breakpoints: {},
    importStack: [options.filename ?? '<entry>'],
    warn(code, message, location) {
      const warning: CSSWarning =
        location.file !== undefined
          ? { code, message, line: location.line, column: location.column, file: location.file }
          : { code, message, line: location.line, column: location.column }
      warnings.push(warning)
      options.onWarning?.(warning)
      if (options.strict) {
        throw new CSSParseError(message, location)
      }
    },
  }

  const ast = parseStylesheet(css, { filename: options.filename })
  compileNodes(state, ast.nodes, options.filename, options)
  finalizeInlineLineHeights(state)
  validateVariableParity(state)

  const themes: Record<string, CSSThemeEntry> = {}
  for (const [name, entry] of Object.entries(state.themes)) {
    themes[name] = {
      ...(entry.colorScheme !== undefined ? { colorScheme: entry.colorScheme } : {}),
      variables: entry.variables,
      ...(entry.location !== undefined ? { location: entry.location } : {}),
    }
  }

  const customClasses: Record<string, CSSCustomClassDefinition> = {}
  const applyLocations: Record<string, ReadonlyMap<string, CSSLocation>> = {}
  for (const [name, entry] of Object.entries(state.customClasses)) {
    customClasses[name] = { rank: entry.rank, entries: entry.entries }
    applyLocations[name] = entry.applyLocations
  }
  const hasCustomClasses = Object.keys(customClasses).length > 0
  if (hasCustomClasses) {
    detectCustomClassCycles(customClasses, applyLocations)
  }

  const tokenResets = buildTokenResets(state)
  return {
    imports: state.imports,
    tokens: buildTokensConfig(state),
    ...(tokenResets !== undefined ? { tokenResets } : {}),
    variables: state.variables,
    themes,
    ...(hasCustomClasses ? { customClasses } : {}),
    warnings: state.warnings,
  }
}

/**
 * Applies `initial` token resets from CSS (`--<ns>-*: initial;`, `--<ns>-<prefix>-*: initial;`,
 * `--<ns>-<key>: initial;`) onto a base `Tokens` object without mutating `base`.
 */
export function applyCSSTokenResets(base: Tokens, resets?: CSSTokenResets): Tokens {
  if (!resets) return base
  const next: Tokens = { ...base }
  const cloneGroup = (ns: CSSTokenNamespace): Record<string, unknown> => {
    const current = (next as unknown as Record<string, Record<string, unknown> | undefined>)[ns]
    const copy = current ? { ...current } : {}
    ;(next as unknown as Record<string, Record<string, unknown>>)[ns] = copy
    return copy
  }

  if (resets.namespaces) {
    for (const ns of resets.namespaces) {
      ;(next as unknown as Record<string, Record<string, unknown>>)[ns] = {}
    }
  }
  if (resets.prefixes) {
    for (const [ns, prefixes] of Object.entries(resets.prefixes) as [CSSTokenNamespace, readonly string[]][]) {
      if (!prefixes || prefixes.length === 0) continue
      const group = cloneGroup(ns)
      for (const key of Object.keys(group)) {
        if (prefixes.some((prefix) => key.startsWith(prefix))) {
          delete group[key]
        }
      }
    }
  }
  if (resets.keys) {
    for (const [ns, keys] of Object.entries(resets.keys) as [CSSTokenNamespace, readonly string[]][]) {
      if (!keys || keys.length === 0) continue
      const group = cloneGroup(ns)
      for (const key of keys) {
        delete group[key]
      }
    }
  }

  return next
}
