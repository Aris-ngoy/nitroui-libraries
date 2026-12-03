import type { TokensConfig } from '../tokens/types'
import type { ColorScheme, CSSVariables } from '../types'

/** 1-based source location inside a CSS string or file. */
export interface CSSLocation {
  readonly line: number
  readonly column: number
  readonly file?: string
}

export type CSSWarningCode =
  | 'unresolved-import'
  | 'unsupported-at-rule'
  | 'unsupported-rule'
  | 'unsupported-declaration'
  | 'invalid-token-value'
  | 'variable-parity'
  | (string & {})

/** A non-fatal diagnostic emitted while parsing CSS. */
export interface CSSWarning {
  readonly code: CSSWarningCode
  readonly message: string
  readonly line: number
  readonly column: number
  readonly file?: string
}

/** Formats a source location as `file:line:column` or `line:column`. */
export function formatLocation(location: CSSLocation): string {
  const pos = `${location.line}:${location.column}`
  return location.file ? `${location.file}:${pos}` : pos
}

/** Error thrown for CSS syntax errors, circular `@import`s, invalid `color-scheme`, or warnings in `strict` mode. */
export class CSSParseError extends Error {
  readonly line: number
  readonly column: number
  readonly file?: string

  constructor(message: string, location: CSSLocation) {
    super(`[nitrowind] ${message} (${formatLocation(location)})`)
    this.name = 'CSSParseError'
    this.line = location.line
    this.column = location.column
    this.file = location.file
  }
}

export type ResolvedImport = string | { readonly css: string; readonly filename?: string }

/** Options for `parseCSS(css, options)`. */
export interface ParseCSSOptions {
  /** Optional filename or path attached to diagnostics and passed as `from` to `resolveImport`. */
  readonly filename?: string
  /**
   * Resolves relative `@import './...'` specifiers to CSS source text, or `{ css, filename }`
   * for nested relative imports.
   */
  readonly resolveImport?: (specifier: string, from?: string) => ResolvedImport
  /** Called for every non-fatal diagnostic warning produced during parsing. */
  readonly onWarning?: (warning: CSSWarning) => void
  /** When `true`, warnings throw a `CSSParseError` instead of continuing. Defaults to `false`. */
  readonly strict?: boolean
}

export type CSSTokenNamespace =
  | 'colors'
  | 'fontSize'
  | 'fontWeight'
  | 'leading'
  | 'radius'
  | 'shadow'
  | 'insetShadow'
  | 'dropShadow'
  | 'container'
  | 'aspect'
  | 'breakpoints'
  | 'spacingScale'

/** Records `--<ns>-*: initial;` and `--<ns>-<key>: initial;` resets from `@theme` blocks. */
export interface CSSTokenResets {
  /** Whole namespaces cleared via `--<ns>-*: initial;` or `--*: initial;`. */
  readonly namespaces?: readonly CSSTokenNamespace[]
  /** Individual keys cleared per namespace via `--<ns>-<key>: initial;`. */
  readonly keys?: Readonly<Partial<Record<CSSTokenNamespace, readonly string[]>>>
  /** Prefix wildcards cleared per namespace via `--<ns>-<prefix>-*: initial;`. */
  readonly prefixes?: Readonly<Partial<Record<CSSTokenNamespace, readonly string[]>>>
}

/** A theme block parsed from `@variant <name> { ... }`. */
export interface CSSThemeEntry {
  readonly colorScheme?: ColorScheme
  readonly variables: Readonly<CSSVariables>
  /** Source location of `@variant <name>`, used to report missing `color-scheme` errors. */
  readonly location?: CSSLocation
}

/** Precedence rank of a CSS custom class: `'component'` loses to utilities; `'utility'` uses normal last-wins order. */
export type CSSCustomClassRank = 'component' | 'utility'

/** A single source-order entry inside a CSS custom class rule. */
export type CSSCustomClassEntry =
  | {
      readonly kind: 'apply'
      readonly classes: readonly string[]
    }
  | {
      readonly kind: 'declaration'
      readonly property: string
      readonly value: string
    }
  | {
      readonly kind: 'variant'
      readonly variant: string
      readonly entries: readonly CSSCustomClassEntry[]
    }

/** Plain JSON-serializable definition of a CSS custom class (`.class`, `@layer components`, or `@utility`). */
export interface CSSCustomClassDefinition {
  readonly rank: CSSCustomClassRank
  readonly entries: readonly CSSCustomClassEntry[]
}

/**
 * Plain JSON-serializable NitroWind configuration compiled from CSS by `parseCSS`
 * or at build time by `nitrowind/plugin`.
 */
export interface NitroWindCSSConfig {
  /** Recognized preset imports (`'tailwindcss'`, `'nitrowind'`, `'uniwind'`) and resolved relative imports. */
  readonly imports: readonly string[]
  /** Design tokens extracted from `@theme`, `@theme inline`, and Tailwind-prefixed CSS variables. */
  readonly tokens: TokensConfig
  /** Token resets (`initial`) declared in `@theme` blocks, applied to defaults before CSS and JS tokens. */
  readonly tokenResets?: CSSTokenResets
  /** Shared CSS variables declared in `@theme` and `:root`. */
  readonly variables: Readonly<CSSVariables>
  /** Per-theme CSS variable layers declared in `@variant <theme>` blocks. */
  readonly themes: Readonly<Record<string, CSSThemeEntry>>
  /** Custom classes parsed from `.class`, `@layer components`, and `@utility` rules. */
  readonly customClasses?: Readonly<Record<string, CSSCustomClassDefinition>>
  /** Non-fatal warnings emitted during parsing. */
  readonly warnings: readonly CSSWarning[]
}

// ---------------------------------------------------------------------------
// AST nodes (shared with custom-class compilation and tooling)

export type CSSNode = CSSAtRuleNode | CSSRuleNode | CSSDeclarationNode

export interface CSSStylesheetNode {
  readonly kind: 'stylesheet'
  readonly nodes: readonly CSSNode[]
  readonly location: CSSLocation
}

export interface CSSAtRuleNode {
  readonly kind: 'at-rule'
  readonly name: string
  readonly prelude: string
  readonly nodes?: readonly CSSNode[]
  readonly location: CSSLocation
}

export interface CSSRuleNode {
  readonly kind: 'rule'
  readonly selector: string
  readonly nodes: readonly CSSNode[]
  readonly location: CSSLocation
}

export interface CSSDeclarationNode {
  readonly kind: 'declaration'
  readonly property: string
  readonly value: string
  readonly important: boolean
  readonly location: CSSLocation
}
