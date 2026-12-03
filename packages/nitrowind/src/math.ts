/**
 * Same-unit CSS math evaluator supporting `calc()`, `min()`, `max()`, and `clamp()`.
 *
 * Units:
 * - `'pt'`: absolute lengths (`px`, `pt`, `rem`, `em`, `vw`, `vh`) converted to points.
 * - `'%'`: percentages.
 * - `'number'`: unitless numbers (also compatible with `'pt'` in addition/subtraction/min/max/clamp
 *   because NitroWind CSS variables frequently store point lengths as plain numbers).
 *
 * Unrepresentable mixed `%` and `'pt'`/`'number'` expressions are rejected with `reason: 'mixed-units'`.
 */
import type { ViewportSize } from './types'

export type MathUnit = 'pt' | '%' | 'number'

export interface MathValue {
  readonly value: number
  readonly unit: MathUnit
}

export type MathResult =
  | { readonly ok: true; readonly value: number; readonly unit: MathUnit }
  | {
      readonly ok: false
      readonly reason: 'mixed-units' | 'divide-by-zero' | 'missing-viewport' | 'syntax'
      readonly message: string
    }

const MATH_FN_RE = /(?:^|[^A-Za-z0-9_-])(?:calc|min|max|clamp)\s*\(/i
const TOP_MATH_FN_RE = /^(?:calc|min|max|clamp)\s*\(/i
const VIEWPORT_UNIT_RE = /\d(?:vw|vh)(?![A-Za-z0-9])/i

const ROOT_FONT_SIZE = 16

/** Returns true if `value` contains a `calc()`, `min()`, `max()`, or `clamp()` call. */
export function hasMathFunction(value: string): boolean {
  return MATH_FN_RE.test(value)
}

/** Returns true if `value` is a top-level `calc()`, `min()`, `max()`, or `clamp()` call. */
export function isMathExpression(value: string): boolean {
  const trimmed = value.trim()
  if (!TOP_MATH_FN_RE.test(trimmed) || !trimmed.endsWith(')')) return false
  const open = trimmed.indexOf('(')
  return findMatchingParen(trimmed, open) === trimmed.length - 1
}

/** Returns true if `value` contains a `vw` or `vh` viewport length unit. */
export function hasViewportUnit(value: string): boolean {
  return VIEWPORT_UNIT_RE.test(value)
}

function findMatchingParen(input: string, openIndex: number): number {
  let depth = 0
  for (let i = openIndex; i < input.length; i++) {
    const ch = input[i]
    if (ch === '(') depth++
    else if (ch === ')') {
      depth--
      if (depth === 0) return i
    }
  }
  return -1
}

type Token =
  | { readonly kind: 'value'; readonly value: number; readonly unit: MathUnit; readonly missingViewport?: boolean }
  | { readonly kind: 'op'; readonly op: '+' | '-' | '*' | '/' }
  | { readonly kind: 'fn'; readonly name: 'calc' | 'min' | 'max' | 'clamp' }
  | { readonly kind: 'lparen' }
  | { readonly kind: 'rparen' }
  | { readonly kind: 'comma' }

type MathError = Extract<MathResult, { ok: false }>

function err(reason: MathError['reason'], message: string): MathError {
  return { ok: false, reason, message }
}

function roundValue(n: number): number {
  const rounded = Math.round(n * 1e4) / 1e4
  return rounded === 0 ? 0 : rounded
}

/** Formats a resolved math value back into a CSS string preserving unit semantics. */
export function formatMathResult(result: MathValue): string {
  const rounded = roundValue(result.value)
  switch (result.unit) {
    case '%':
      return `${rounded}%`
    case 'pt':
      return `${rounded}pt`
    case 'number':
      return String(rounded)
  }
}

function tokenize(input: string, viewport?: ViewportSize): { ok: true; tokens: Token[] } | MathError {
  const tokens: Token[] = []
  let i = 0
  const len = input.length

  while (i < len) {
    const ch = input[i]!
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i++
      continue
    }
    if (ch === '(') {
      tokens.push({ kind: 'lparen' })
      i++
      continue
    }
    if (ch === ')') {
      tokens.push({ kind: 'rparen' })
      i++
      continue
    }
    if (ch === ',') {
      tokens.push({ kind: 'comma' })
      i++
      continue
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/') {
      tokens.push({ kind: 'op', op: ch })
      i++
      continue
    }
    // Number (with optional unit)
    if ((ch >= '0' && ch <= '9') || (ch === '.' && i + 1 < len && input[i + 1]! >= '0' && input[i + 1]! <= '9')) {
      const start = i
      let hasDot = false
      while (i < len) {
        const c = input[i]!
        if (c >= '0' && c <= '9') {
          i++
        } else if (c === '.' && !hasDot) {
          hasDot = true
          i++
        } else {
          break
        }
      }
      // Optional scientific notation: `e`/`E` followed by optional sign and digits (not `em`)
      if (i < len && (input[i] === 'e' || input[i] === 'E')) {
        let j = i + 1
        if (j < len && (input[j] === '+' || input[j] === '-')) j++
        if (j < len && input[j]! >= '0' && input[j]! <= '9') {
          i = j + 1
          while (i < len && input[i]! >= '0' && input[i]! <= '9') i++
        }
      }
      const num = Number(input.slice(start, i))
      if (!Number.isFinite(num)) {
        return err('syntax', `invalid number "${input.slice(start, i)}"`)
      }
      // Optional unit: `%` or ASCII letters
      if (i < len && input[i] === '%') {
        i++
        tokens.push({ kind: 'value', value: num, unit: '%' })
        continue
      }
      const unitStart = i
      while (i < len && ((input[i]! >= 'a' && input[i]! <= 'z') || (input[i]! >= 'A' && input[i]! <= 'Z'))) {
        i++
      }
      const rawUnit = input.slice(unitStart, i).toLowerCase()
      if (rawUnit === '') {
        tokens.push({ kind: 'value', value: num, unit: 'number' })
      } else if (rawUnit === 'px' || rawUnit === 'pt') {
        tokens.push({ kind: 'value', value: num, unit: 'pt' })
      } else if (rawUnit === 'rem' || rawUnit === 'em') {
        tokens.push({ kind: 'value', value: num * ROOT_FONT_SIZE, unit: 'pt' })
      } else if (rawUnit === 'vw') {
        if (viewport === undefined) {
          tokens.push({ kind: 'value', value: 0, unit: 'pt', missingViewport: true })
        } else {
          tokens.push({ kind: 'value', value: (num / 100) * viewport.width, unit: 'pt' })
        }
      } else if (rawUnit === 'vh') {
        if (viewport === undefined) {
          tokens.push({ kind: 'value', value: 0, unit: 'pt', missingViewport: true })
        } else {
          tokens.push({ kind: 'value', value: (num / 100) * viewport.height, unit: 'pt' })
        }
      } else {
        return err('syntax', `unsupported unit "${rawUnit}"`)
      }
      continue
    }
    // Identifier: must be a supported math function followed by `(`
    if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z')) {
      const start = i
      while (
        i < len &&
        ((input[i]! >= 'a' && input[i]! <= 'z') ||
          (input[i]! >= 'A' && input[i]! <= 'Z') ||
          (input[i]! >= '0' && input[i]! <= '9') ||
          input[i] === '-' ||
          input[i] === '_')
      ) {
        i++
      }
      const ident = input.slice(start, i).toLowerCase()
      while (i < len && (input[i] === ' ' || input[i] === '\t')) i++
      if (
        (ident === 'calc' || ident === 'min' || ident === 'max' || ident === 'clamp') &&
        i < len &&
        input[i] === '('
      ) {
        tokens.push({ kind: 'fn', name: ident })
        tokens.push({ kind: 'lparen' })
        i++
        continue
      }
      return err('syntax', `unexpected token "${ident}"`)
    }
    return err('syntax', `unexpected character "${ch}"`)
  }

  return { ok: true, tokens }
}

interface EvalValue {
  readonly value: number
  readonly unit: MathUnit
  readonly missingViewport: boolean
}

type EvalOutcome = { readonly ok: true; readonly val: EvalValue } | MathError

function combineAdditiveUnits(a: MathUnit, b: MathUnit): MathUnit | null {
  if (a === b) return a
  if ((a === 'pt' && b === 'number') || (a === 'number' && b === 'pt')) return 'pt'
  return null
}

function unitLabel(u: MathUnit): string {
  return u === 'number' ? 'unitless' : u
}

class Parser {
  private pos = 0

  constructor(private readonly tokens: readonly Token[]) {}

  private peek(): Token | undefined {
    return this.tokens[this.pos]
  }

  private consume(): Token | undefined {
    return this.tokens[this.pos++]
  }

  parseRoot(): EvalOutcome {
    const first = this.peek()
    if (!first || first.kind !== 'fn') {
      return err('syntax', 'expected calc(), min(), max(), or clamp()')
    }
    const result = this.parseFunction()
    if (!result.ok) return result
    if (this.pos !== this.tokens.length) {
      return err('syntax', 'unexpected trailing tokens in math expression')
    }
    return result
  }

  private parseFunction(): EvalOutcome {
    const fnToken = this.consume()
    if (!fnToken || fnToken.kind !== 'fn') return err('syntax', 'expected math function')
    const lparen = this.consume()
    if (!lparen || lparen.kind !== 'lparen') return err('syntax', `expected "(" after ${fnToken.name}`)

    const args: EvalValue[] = []
    const first = this.parseAddSub()
    if (!first.ok) return first
    args.push(first.val)

    while (this.peek()?.kind === 'comma') {
      this.consume()
      const next = this.parseAddSub()
      if (!next.ok) return next
      args.push(next.val)
    }

    const rparen = this.consume()
    if (!rparen || rparen.kind !== 'rparen') {
      return err('syntax', `unclosed "${fnToken.name}("`)
    }

    if (fnToken.name === 'calc') {
      if (args.length !== 1) return err('syntax', 'calc() expects exactly 1 argument')
      return { ok: true, val: args[0]! }
    }

    if (fnToken.name === 'clamp') {
      if (args.length !== 3) return err('syntax', 'clamp() expects exactly 3 arguments')
      const [minVal, prefVal, maxVal] = args as [EvalValue, EvalValue, EvalValue]
      const u1 = combineAdditiveUnits(minVal.unit, prefVal.unit)
      if (u1 === null) {
        return err('mixed-units', `cannot mix ${unitLabel(minVal.unit)} and ${unitLabel(prefVal.unit)} in clamp()`)
      }
      const u2 = combineAdditiveUnits(u1, maxVal.unit)
      if (u2 === null) {
        return err('mixed-units', `cannot mix ${unitLabel(u1)} and ${unitLabel(maxVal.unit)} in clamp()`)
      }
      const missingViewport = minVal.missingViewport || prefVal.missingViewport || maxVal.missingViewport
      const clamped = Math.max(minVal.value, Math.min(prefVal.value, maxVal.value))
      return { ok: true, val: { value: clamped, unit: u2, missingViewport } }
    }

    // min() or max()
    let unit: MathUnit = args[0]!.unit
    let acc = args[0]!.value
    let missingViewport = args[0]!.missingViewport
    for (let i = 1; i < args.length; i++) {
      const arg = args[i]!
      const combined = combineAdditiveUnits(unit, arg.unit)
      if (combined === null) {
        return err('mixed-units', `cannot mix ${unitLabel(unit)} and ${unitLabel(arg.unit)} in ${fnToken.name}()`)
      }
      unit = combined
      missingViewport = missingViewport || arg.missingViewport
      acc = fnToken.name === 'min' ? Math.min(acc, arg.value) : Math.max(acc, arg.value)
    }
    return { ok: true, val: { value: acc, unit, missingViewport } }
  }

  private parseAddSub(): EvalOutcome {
    const left = this.parseMulDiv()
    if (!left.ok) return left
    let acc = left.val

    while (true) {
      const next = this.peek()
      if (!next || next.kind !== 'op' || (next.op !== '+' && next.op !== '-')) break
      this.consume()
      const right = this.parseMulDiv()
      if (!right.ok) return right
      const combined = combineAdditiveUnits(acc.unit, right.val.unit)
      if (combined === null) {
        return err(
          'mixed-units',
          `cannot ${next.op === '+' ? 'add' : 'subtract'} ${unitLabel(acc.unit)} and ${unitLabel(right.val.unit)}`,
        )
      }
      const value = next.op === '+' ? acc.value + right.val.value : acc.value - right.val.value
      acc = {
        value,
        unit: combined,
        missingViewport: acc.missingViewport || right.val.missingViewport,
      }
    }

    return { ok: true, val: acc }
  }

  private parseMulDiv(): EvalOutcome {
    const left = this.parseUnary()
    if (!left.ok) return left
    let acc = left.val

    while (true) {
      const next = this.peek()
      if (!next || next.kind !== 'op' || (next.op !== '*' && next.op !== '/')) break
      this.consume()
      const right = this.parseUnary()
      if (!right.ok) return right
      const r = right.val
      const missingViewport = acc.missingViewport || r.missingViewport

      if (next.op === '*') {
        if (acc.unit === 'number') {
          acc = { value: acc.value * r.value, unit: r.unit, missingViewport }
        } else if (r.unit === 'number') {
          acc = { value: acc.value * r.value, unit: acc.unit, missingViewport }
        } else {
          return err('mixed-units', `cannot multiply ${unitLabel(acc.unit)} by ${unitLabel(r.unit)}`)
        }
      } else {
        if (!r.missingViewport && r.value === 0) {
          return err('divide-by-zero', 'division by zero')
        }
        if (r.unit === 'number') {
          acc = { value: r.value === 0 ? 0 : acc.value / r.value, unit: acc.unit, missingViewport }
        } else if (acc.unit === r.unit) {
          acc = { value: r.value === 0 ? 0 : acc.value / r.value, unit: 'number', missingViewport }
        } else {
          return err('mixed-units', `cannot divide ${unitLabel(acc.unit)} by ${unitLabel(r.unit)}`)
        }
      }
    }

    return { ok: true, val: acc }
  }

  private parseUnary(): EvalOutcome {
    const next = this.peek()
    if (next && next.kind === 'op' && (next.op === '+' || next.op === '-')) {
      this.consume()
      const inner = this.parseUnary()
      if (!inner.ok) return inner
      return {
        ok: true,
        val: {
          value: next.op === '-' ? -inner.val.value : inner.val.value,
          unit: inner.val.unit,
          missingViewport: inner.val.missingViewport,
        },
      }
    }
    return this.parsePrimary()
  }

  private parsePrimary(): EvalOutcome {
    const next = this.peek()
    if (!next) return err('syntax', 'unexpected end of math expression')

    if (next.kind === 'value') {
      this.consume()
      return {
        ok: true,
        val: { value: next.value, unit: next.unit, missingViewport: next.missingViewport === true },
      }
    }
    if (next.kind === 'fn') {
      return this.parseFunction()
    }
    if (next.kind === 'lparen') {
      this.consume()
      const inner = this.parseAddSub()
      if (!inner.ok) return inner
      const rparen = this.consume()
      if (!rparen || rparen.kind !== 'rparen') {
        return err('syntax', 'unclosed "(" in math expression')
      }
      return inner
    }
    return err('syntax', 'unexpected token in math expression')
  }
}

/** Evaluates a single top-level `calc()`, `min()`, `max()`, or `clamp()` expression. */
export function evaluateMath(expr: string, viewport?: ViewportSize): MathResult {
  const tokenized = tokenize(expr.trim(), viewport)
  if (!tokenized.ok) return tokenized
  const parsed = new Parser(tokenized.tokens).parseRoot()
  if (!parsed.ok) return parsed
  if (parsed.val.missingViewport) {
    return err('missing-viewport', 'viewport size is required for vw/vh units')
  }
  if (!Number.isFinite(parsed.val.value)) {
    return err('syntax', 'math expression produced a non-finite result')
  }
  return { ok: true, value: roundValue(parsed.val.value), unit: parsed.val.unit }
}

export type EvaluateMathStringResult =
  | { readonly ok: true; readonly value: string }
  | MathError

/**
 * Evaluates all top-level `calc()`, `min()`, `max()`, and `clamp()` calls inside `input`,
 * replacing each with its formatted result (e.g. `12pt`, `33.3333%`, or `1.5`).
 */
export function evaluateMathInString(input: string, viewport?: ViewportSize): EvaluateMathStringResult {
  if (!hasMathFunction(input)) return { ok: true, value: input }
  let out = ''
  let i = 0
  while (i < input.length) {
    const slice = input.slice(i)
    const match = /^(calc|min|max|clamp)\s*\(/i.exec(slice)
    if (match && (i === 0 || !/[A-Za-z0-9_-]/.test(input[i - 1]!))) {
      const openIndex = i + match[0].length - 1
      const closeIndex = findMatchingParen(input, openIndex)
      if (closeIndex === -1) {
        return err('syntax', `unclosed "${match[1]}("`)
      }
      const call = input.slice(i, closeIndex + 1)
      const evaluated = evaluateMath(call, viewport)
      if (!evaluated.ok) return evaluated
      out += formatMathResult(evaluated)
      i = closeIndex + 1
      continue
    }
    out += input[i]
    i++
  }
  return { ok: true, value: out }
}
