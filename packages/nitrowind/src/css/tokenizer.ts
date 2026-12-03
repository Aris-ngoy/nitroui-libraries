import { type CSSLocation, CSSParseError } from './types'

export type CSSTokenKind =
  | 'whitespace'
  | 'at-word'
  | 'string'
  | 'lbrace'
  | 'rbrace'
  | 'lparen'
  | 'rparen'
  | 'lbracket'
  | 'rbracket'
  | 'semicolon'
  | 'colon'
  | 'text'

export interface CSSToken {
  readonly kind: CSSTokenKind
  readonly value: string
  readonly location: CSSLocation
}

function makeLocation(line: number, column: number, file?: string): CSSLocation {
  return file !== undefined ? { line, column, file } : { line, column }
}

/**
 * Zero-dependency CSS tokenizer with 1-based line and column tracking.
 * Strips block comments (`/* ... *\/`) into whitespace separators while preserving
 * strings, escapes, and punctuation needed by the recursive-descent parser.
 */
export function tokenizeCSS(css: string, file?: string): CSSToken[] {
  const tokens: CSSToken[] = []
  const len = css.length
  let i = 0
  let line = 1
  let column = 1

  const advance = (): string => {
    const ch = css[i++]!
    if (ch === '\r') {
      if (i < len && css[i] === '\n') i++
      line++
      column = 1
      return '\n'
    }
    if (ch === '\n') {
      line++
      column = 1
      return '\n'
    }
    column++
    return ch
  }

  const pushWhitespace = (location: CSSLocation): void => {
    const prev = tokens[tokens.length - 1]
    if (prev !== undefined && prev.kind === 'whitespace') return
    tokens.push({ kind: 'whitespace', value: ' ', location })
  }

  while (i < len) {
    const ch = css[i]!
    const loc = makeLocation(line, column, file)

    // Whitespace
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f') {
      while (i < len) {
        const c = css[i]!
        if (c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f') {
          advance()
        } else {
          break
        }
      }
      pushWhitespace(loc)
      continue
    }

    // Block comment /* ... */
    if (ch === '/' && i + 1 < len && css[i + 1] === '*') {
      advance()
      advance()
      let closed = false
      while (i < len) {
        if (css[i] === '*' && i + 1 < len && css[i + 1] === '/') {
          advance()
          advance()
          closed = true
          break
        }
        advance()
      }
      if (!closed) {
        throw new CSSParseError('Unterminated CSS comment', loc)
      }
      pushWhitespace(loc)
      continue
    }

    // Quoted string '...' or "..."
    if (ch === '"' || ch === "'") {
      const quote = advance()
      let raw = quote
      let closed = false
      while (i < len) {
        const c = css[i]!
        if (c === '\\') {
          raw += advance()
          if (i < len) raw += advance()
          continue
        }
        if (c === quote) {
          raw += advance()
          closed = true
          break
        }
        if (c === '\n' || c === '\r') {
          break
        }
        raw += advance()
      }
      if (!closed) {
        throw new CSSParseError('Unterminated CSS string', loc)
      }
      tokens.push({ kind: 'string', value: raw, location: loc })
      continue
    }

    // Single-character structural punctuation
    if (ch === '{') {
      advance()
      tokens.push({ kind: 'lbrace', value: '{', location: loc })
      continue
    }
    if (ch === '}') {
      advance()
      tokens.push({ kind: 'rbrace', value: '}', location: loc })
      continue
    }
    if (ch === '(') {
      advance()
      tokens.push({ kind: 'lparen', value: '(', location: loc })
      continue
    }
    if (ch === ')') {
      advance()
      tokens.push({ kind: 'rparen', value: ')', location: loc })
      continue
    }
    if (ch === '[') {
      advance()
      tokens.push({ kind: 'lbracket', value: '[', location: loc })
      continue
    }
    if (ch === ']') {
      advance()
      tokens.push({ kind: 'rbracket', value: ']', location: loc })
      continue
    }
    if (ch === ';') {
      advance()
      tokens.push({ kind: 'semicolon', value: ';', location: loc })
      continue
    }
    if (ch === ':') {
      advance()
      tokens.push({ kind: 'colon', value: ':', location: loc })
      continue
    }

    // At-keyword `@name`
    if (ch === '@') {
      advance()
      let name = ''
      while (i < len) {
        const c = css[i]!
        if (/[A-Za-z0-9_-]/.test(c)) {
          name += advance()
        } else {
          break
        }
      }
      if (name.length === 0) {
        throw new CSSParseError('Expected at-rule name after "@"', loc)
      }
      tokens.push({ kind: 'at-word', value: name, location: loc })
      continue
    }

    // Any other contiguous text chunk (identifiers, numbers, units, operators, selectors, escapes)
    let text = ''
    while (i < len) {
      const c = css[i]!
      if (
        c === ' ' ||
        c === '\t' ||
        c === '\n' ||
        c === '\r' ||
        c === '\f' ||
        c === '{' ||
        c === '}' ||
        c === '(' ||
        c === ')' ||
        c === '[' ||
        c === ']' ||
        c === ';' ||
        c === ':' ||
        c === '"' ||
        c === "'" ||
        c === '@' ||
        (c === '/' && i + 1 < len && css[i + 1] === '*')
      ) {
        break
      }
      if (c === '\\') {
        text += advance()
        if (i < len) text += advance()
        continue
      }
      text += advance()
    }
    tokens.push({ kind: 'text', value: text, location: loc })
  }

  return tokens
}
