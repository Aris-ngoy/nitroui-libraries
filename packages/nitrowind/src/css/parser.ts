import { type CSSToken, tokenizeCSS } from './tokenizer'
import {
  type CSSAtRuleNode,
  type CSSDeclarationNode,
  type CSSLocation,
  type CSSNode,
  CSSParseError,
  type CSSRuleNode,
  type CSSStylesheetNode,
} from './types'

const IMPORTANT_RE = /\s*!important\s*$/i

function joinTokens(tokens: readonly CSSToken[], start: number, end: number): string {
  let out = ''
  for (let i = start; i < end; i++) {
    out += tokens[i]!.value
  }
  return out.trim()
}

/**
 * Recursive-descent CSS parser producing a location-annotated AST of at-rules,
 * rules, and declarations. Zero dependencies, Hermes-compatible.
 */
export function parseStylesheet(css: string, options?: { readonly filename?: string }): CSSStylesheetNode {
  const file = options?.filename
  const tokens = tokenizeCSS(css, file)
  const len = tokens.length
  let pos = 0

  const skipTrivia = (): void => {
    while (pos < len && (tokens[pos]!.kind === 'whitespace' || tokens[pos]!.kind === 'semicolon')) {
      pos++
    }
  }

  const parseBlock = (ownerLocation: CSSLocation, expectClose: boolean): CSSNode[] => {
    const nodes: CSSNode[] = []
    while (pos < len) {
      skipTrivia()
      if (pos >= len) break
      const token = tokens[pos]!
      if (token.kind === 'rbrace') {
        if (!expectClose) {
          throw new CSSParseError('Unexpected closing brace "}"', token.location)
        }
        pos++
        return nodes
      }
      if (token.kind === 'at-word') {
        nodes.push(parseAtRule())
        continue
      }
      const node = parseRuleOrDeclaration()
      if (node !== null) nodes.push(node)
    }
    if (expectClose) {
      throw new CSSParseError('Unclosed block "{"', ownerLocation)
    }
    return nodes
  }

  const parseAtRule = (): CSSAtRuleNode => {
    const atToken = tokens[pos++]!
    const preludeStart = pos
    let parenDepth = 0
    let bracketDepth = 0

    while (pos < len) {
      const token = tokens[pos]!
      if (token.kind === 'lparen') parenDepth++
      else if (token.kind === 'rparen') parenDepth = Math.max(0, parenDepth - 1)
      else if (token.kind === 'lbracket') bracketDepth++
      else if (token.kind === 'rbracket') bracketDepth = Math.max(0, bracketDepth - 1)
      else if (parenDepth === 0 && bracketDepth === 0) {
        if (token.kind === 'semicolon') {
          const prelude = joinTokens(tokens, preludeStart, pos)
          pos++
          return {
            kind: 'at-rule',
            name: atToken.value.toLowerCase(),
            prelude,
            location: atToken.location,
          }
        }
        if (token.kind === 'lbrace') {
          const prelude = joinTokens(tokens, preludeStart, pos)
          pos++
          const children = parseBlock(atToken.location, true)
          return {
            kind: 'at-rule',
            name: atToken.value.toLowerCase(),
            prelude,
            nodes: children,
            location: atToken.location,
          }
        }
        if (token.kind === 'rbrace') {
          const prelude = joinTokens(tokens, preludeStart, pos)
          return {
            kind: 'at-rule',
            name: atToken.value.toLowerCase(),
            prelude,
            location: atToken.location,
          }
        }
      }
      pos++
    }

    const prelude = joinTokens(tokens, preludeStart, pos)
    return {
      kind: 'at-rule',
      name: atToken.value.toLowerCase(),
      prelude,
      location: atToken.location,
    }
  }

  const parseRuleOrDeclaration = (): CSSRuleNode | CSSDeclarationNode | null => {
    const startPos = pos
    const startLoc = tokens[startPos]!.location
    let parenDepth = 0
    let bracketDepth = 0
    let firstColon = -1
    let delimiter: 'lbrace' | 'semicolon' | 'rbrace' | 'eof' = 'eof'

    while (pos < len) {
      const token = tokens[pos]!
      if (token.kind === 'lparen') parenDepth++
      else if (token.kind === 'rparen') parenDepth = Math.max(0, parenDepth - 1)
      else if (token.kind === 'lbracket') bracketDepth++
      else if (token.kind === 'rbracket') bracketDepth = Math.max(0, bracketDepth - 1)
      else if (parenDepth === 0 && bracketDepth === 0) {
        if (token.kind === 'colon' && firstColon === -1) {
          firstColon = pos
        } else if (token.kind === 'lbrace') {
          delimiter = 'lbrace'
          break
        } else if (token.kind === 'semicolon') {
          delimiter = 'semicolon'
          break
        } else if (token.kind === 'rbrace') {
          delimiter = 'rbrace'
          break
        }
      }
      pos++
    }

    if (delimiter === 'lbrace') {
      const selector = joinTokens(tokens, startPos, pos)
      pos++ // consume '{'
      const children = parseBlock(startLoc, true)
      if (!selector) {
        throw new CSSParseError('Expected selector before "{"', startLoc)
      }
      return {
        kind: 'rule',
        selector,
        nodes: children,
        location: startLoc,
      }
    }

    const endPos = pos
    if (delimiter === 'semicolon') pos++

    if (firstColon === -1) {
      const raw = joinTokens(tokens, startPos, endPos)
      if (!raw) return null
      throw new CSSParseError(`Expected ":" in declaration "${raw}"`, startLoc)
    }

    const property = joinTokens(tokens, startPos, firstColon)
    if (!property) {
      throw new CSSParseError('Expected property name before ":"', startLoc)
    }
    const rawValue = joinTokens(tokens, firstColon + 1, endPos)
    const important = IMPORTANT_RE.test(rawValue)
    const value = important ? rawValue.replace(IMPORTANT_RE, '').trim() : rawValue

    return {
      kind: 'declaration',
      property,
      value,
      important,
      location: startLoc,
    }
  }

  const rootLoc: CSSLocation = file !== undefined ? { line: 1, column: 1, file } : { line: 1, column: 1 }
  const nodes = parseBlock(rootLoc, false)
  return { kind: 'stylesheet', nodes, location: rootLoc }
}
