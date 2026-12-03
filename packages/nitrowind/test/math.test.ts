import { describe, expect, spyOn, test } from 'bun:test'
import { cn, createNitroWind } from '../src/core'
import { evaluateMath, evaluateMathInString } from '../src/math'

const vp = { width: 390, height: 844 }

describe('CSS math evaluator (math.ts)', () => {
  test('evaluates calc() with +, -, *, /, nested parentheses, and unary signs', () => {
    expect(evaluateMath('calc(10px + 20px)')).toEqual({ ok: true, value: 30, unit: 'pt' })
    expect(evaluateMath('calc(10px+20px)')).toEqual({ ok: true, value: 30, unit: 'pt' })
    expect(evaluateMath('calc(2rem - 4px)')).toEqual({ ok: true, value: 28, unit: 'pt' })
    expect(evaluateMath('calc((8px + 4px) * 2)')).toEqual({ ok: true, value: 24, unit: 'pt' })
    expect(evaluateMath('calc(8px + 4px * 2)')).toEqual({ ok: true, value: 16, unit: 'pt' })
    expect(evaluateMath('calc(-10px + 25px)')).toEqual({ ok: true, value: 15, unit: 'pt' })
    expect(evaluateMath('calc(10px * -2)')).toEqual({ ok: true, value: -20, unit: 'pt' })
    expect(evaluateMath('calc(-(10px + 5px))')).toEqual({ ok: true, value: -15, unit: 'pt' })
    expect(evaluateMath('calc(100% / 3)')).toEqual({ ok: true, value: 33.3333, unit: '%' })
    expect(evaluateMath('calc(50% + 10%)')).toEqual({ ok: true, value: 60, unit: '%' })
    expect(evaluateMath('calc(2 + 3 * 4)')).toEqual({ ok: true, value: 14, unit: 'number' })
    expect(evaluateMath('calc(100vw - 32px)', vp)).toEqual({ ok: true, value: 358, unit: 'pt' })
    expect(evaluateMath('calc(50vh + 16pt)', vp)).toEqual({ ok: true, value: 438, unit: 'pt' })
    expect(evaluateMath('calc(100vw / 10px)', vp)).toEqual({ ok: true, value: 39, unit: 'number' })
  })

  test('evaluates min(), max(), clamp(), and nested math functions', () => {
    expect(evaluateMath('min(100px, 2rem, 48pt)')).toEqual({ ok: true, value: 32, unit: 'pt' })
    expect(evaluateMath('max(16px, 2rem, 12pt)')).toEqual({ ok: true, value: 32, unit: 'pt' })
    expect(evaluateMath('min(100%, 80%)')).toEqual({ ok: true, value: 80, unit: '%' })
    expect(evaluateMath('max(20%, 50%)')).toEqual({ ok: true, value: 50, unit: '%' })
    expect(evaluateMath('clamp(12px, 5vw, 24px)', vp)).toEqual({ ok: true, value: 19.5, unit: 'pt' })
    expect(evaluateMath('clamp(12px, 1vw, 24px)', vp)).toEqual({ ok: true, value: 12, unit: 'pt' })
    expect(evaluateMath('clamp(12px, 10vw, 24px)', vp)).toEqual({ ok: true, value: 24, unit: 'pt' })
    expect(evaluateMath('calc(min(100vw, 400px) - 32px)', vp)).toEqual({ ok: true, value: 358, unit: 'pt' })
    expect(evaluateMath('calc(min(100vw, 300px) - 32px)', vp)).toEqual({ ok: true, value: 268, unit: 'pt' })
    expect(evaluateMath('clamp(12px, calc(2vw + 8px), 24px)', vp)).toEqual({ ok: true, value: 15.8, unit: 'pt' })
  })

  test('rejects unrepresentable mixed units, division by zero, and syntax errors', () => {
    const mixedSub = evaluateMath('calc(100% - 32px)')
    expect(mixedSub.ok).toBe(false)
    if (!mixedSub.ok) expect(mixedSub.reason).toBe('mixed-units')

    const mixedVw = evaluateMath('calc(100% - 10vw)')
    expect(mixedVw.ok).toBe(false)
    if (!mixedVw.ok) expect(mixedVw.reason).toBe('mixed-units')

    const mixedMin = evaluateMath('min(100%, 300px)')
    expect(mixedMin.ok).toBe(false)
    if (!mixedMin.ok) expect(mixedMin.reason).toBe('mixed-units')

    const mixedClamp = evaluateMath('clamp(16px, 50%, 300px)')
    expect(mixedClamp.ok).toBe(false)
    if (!mixedClamp.ok) expect(mixedClamp.reason).toBe('mixed-units')

    const mulLengths = evaluateMath('calc(10px * 20px)')
    expect(mulLengths.ok).toBe(false)
    if (!mulLengths.ok) expect(mulLengths.reason).toBe('mixed-units')

    const divZero = evaluateMath('calc(100px / 0)')
    expect(divZero.ok).toBe(false)
    if (!divZero.ok) expect(divZero.reason).toBe('divide-by-zero')

    const divZeroExpr = evaluateMath('calc(100px / (4 - 4))')
    expect(divZeroExpr.ok).toBe(false)
    if (!divZeroExpr.ok) expect(divZeroExpr.reason).toBe('divide-by-zero')

    const missingVp = evaluateMath('calc(100vw - 32px)')
    expect(missingVp.ok).toBe(false)
    if (!missingVp.ok) expect(missingVp.reason).toBe('missing-viewport')

    const badClamp = evaluateMath('clamp(10px, 20px)')
    expect(badClamp.ok).toBe(false)
    if (!badClamp.ok) expect(badClamp.reason).toBe('syntax')
  })

  test('evaluateMathInString substitutes embedded math calls', () => {
    expect(evaluateMathInString('0 calc(2px * 2) 8px #000')).toEqual({ ok: true, value: '0 4pt 8px #000' })
  })
})

describe('CSS math in NitroWind resolver', () => {
  const nw = createNitroWind({
    unknownClasses: 'throw',
    variables: {
      '--spacing': '4px',
      '--radius': '12px',
      '--radius-num': 12,
      '--base': 16,
      '--scale': 1.5,
      '--card-pad': 'calc(var(--spacing) * 3)',
      '--gutter': 'calc(100vw - 32px)',
      '--clamped-gap': 'clamp(8px, 4vw, 24px)',
    },
  })

  test('evaluates calc/min/max/clamp in arbitrary utility values with and without var()', () => {
    expect(nw.resolve('p-[calc(var(--spacing)*3)]').layout).toEqual({ padding: 12 })
    expect(nw.resolve('p-[calc(var(--spacing)_*_3)]').layout).toEqual({ padding: 12 })
    expect(nw.resolve('rounded-[calc(var(--radius)-2px)]').style).toEqual({ cornerRadius: 10 })
    expect(nw.resolve('rounded-[calc(var(--radius-num)-2px)]').style).toEqual({ cornerRadius: 10 })
    expect(nw.resolve('text-[calc(var(--base)*1.25)]').text).toEqual({ fontSize: 20 })
    expect(nw.resolve('w-[calc(100%/3)]').layout).toEqual({ width: '33.3333%' })
    expect(nw.resolve('w-[calc(100vw-32px)]', { viewport: vp }).layout).toEqual({ width: 358 })
    expect(nw.resolve('w-[calc(100vw_-_32px)]', { viewport: vp }).layout).toEqual({ width: 358 })
    expect(nw.resolve('w-[min(100vw,320px)]', { viewport: vp }).layout).toEqual({ width: 320 })
    expect(nw.resolve('h-[max(50vh,500px)]', { viewport: vp }).layout).toEqual({ height: 500 })
    expect(nw.resolve('p-[clamp(8px,4vw,24px)]', { viewport: vp }).layout).toEqual({ padding: 15.6 })
    expect(nw.resolve('border-[calc(1px+1px)]').layout).toEqual({ borderWidth: 2 })
    expect(nw.resolve('leading-[calc(1.2+0.3)]').text).toEqual({ lineHeight: 25.5 })
    expect(nw.resolve('leading-[calc(16px+8px)]').text).toEqual({ lineHeight: 24 })
    expect(nw.resolve('opacity-[calc(0.25*2)]').style).toEqual({ opacity: 0.5 })
    expect(nw.resolve('scale-[calc(50*var(--scale))]').style).toEqual({ scale: 0.75 })
  })

  test('evaluates calc/min/max/clamp inside CSS variable definitions', () => {
    expect(nw.resolve('p-(--card-pad)').layout).toEqual({ padding: 12 })
    expect(nw.resolve('w-(--gutter)', { viewport: vp }).layout).toEqual({ width: 358 })
    expect(nw.resolve('gap-(--clamped-gap)', { viewport: vp }).layout).toEqual({ gap: 15.6 })
  })

  test('rejects mixed-unit calc() and division by zero with a dev warning without crashing', () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => {})
    const forgiving = createNitroWind({ unknownClasses: 'warn' })

    expect(forgiving.resolve('w-[calc(100%-32px)]')).toEqual({})
    expect(forgiving.resolve('w-[calc(100px/0)]')).toEqual({})
    expect(warn).toHaveBeenCalledTimes(2)
    expect(String(warn.mock.calls[0]?.[0])).toContain('cannot subtract')
    expect(String(warn.mock.calls[1]?.[0])).toContain('division by zero')

    warn.mockRestore()
  })
})

describe('viewport units (vw/vh) and *-screen utilities', () => {
  const nw = createNitroWind({ unknownClasses: 'throw' })

  test('resolves w-screen, h-screen, min/max-w/h-screen, and vw/vh lengths', () => {
    expect(nw.resolve('w-screen h-screen', { viewport: vp }).layout).toEqual({ width: 390, height: 844 })
    expect(nw.resolve('min-w-screen min-h-screen max-w-screen max-h-screen', { viewport: vp }).layout).toEqual({
      minWidth: 390,
      minHeight: 844,
      maxWidth: 390,
      maxHeight: 844,
    })
    expect(nw.resolve('w-[50vw] h-[25vh] p-[10vw]', { viewport: vp }).layout).toEqual({
      width: 195,
      height: 211,
      padding: 39,
    })
    expect(nw.resolve('text-[5vw] rounded-[2vw]', { viewport: vp })).toEqual({
      style: { cornerRadius: 7.8 },
      text: { fontSize: 19.5 },
    })
  })

  test('omits viewport-dependent props silently when viewport is undefined', () => {
    expect(nw.resolve('w-screen h-screen')).toEqual({})
    expect(nw.resolve('w-[50vw] w-[calc(100vw-32px)]')).toEqual({})
    expect(nw.resolve('w-full w-screen')).toEqual({ layout: { width: '100%' } })
  })

  test('tracks viewport dependency and includes dimensions in signature', () => {
    expect(nw.dependencies('w-screen').viewport).toBe(true)
    expect(nw.dependencies('min-h-screen').viewport).toBe(true)
    expect(nw.dependencies('w-[50vw]').viewport).toBe(true)
    expect(nw.dependencies('w-[calc(100vw-32px)]').viewport).toBe(true)
    expect(nw.dependencies('w-full').viewport).toBe(false)

    const s1 = nw.signature('w-screen', { viewport: { width: 390, height: 844 } })
    const s2 = nw.signature('w-screen', { viewport: { width: 844, height: 390 } })
    const sNone = nw.signature('w-screen', {})
    expect(s1).not.toBe(s2)
    expect(s1).not.toBe(sNone)
  })

  test('cn() deduplicates *-screen with other width/height utilities', () => {
    expect(cn('w-full w-screen')).toBe('w-screen')
    expect(cn('h-screen h-10')).toBe('h-10')
    expect(cn('min-h-0 min-h-screen')).toBe('min-h-screen')
    expect(cn('text-sm text-[calc(var(--base)*1.25)]')).toBe('text-[calc(var(--base)*1.25)]')
    expect(cn('drop-shadow-sm drop-shadow-[0_4px_6px_#000]')).toBe('drop-shadow-[0_4px_6px_#000]')
  })
})

describe('missing utility & variable namespaces', () => {
  const nw = createNitroWind({
    unknownClasses: 'throw',
    variables: {
      '--spacing-card': '20px',
      '--spacing-gutter': 'calc(1rem + 4px)',
      '--inset-shadow-well': '0 2px 6px rgba(0, 0, 0, 0.25)',
      '--my-drop': '0 4px 6px #000000',
      '--drop-shadow-glow': '0 0 10px rgba(79, 70, 229, 0.5)',
    },
  })

  test('resolves --spacing-* namespace in spacing utilities and tracks dependency', () => {
    expect(nw.resolve('p-card').layout).toEqual({ padding: 20 })
    expect(nw.resolve('-mt-card').layout).toEqual({ marginTop: -20 })
    expect(nw.resolve('gap-gutter').layout).toEqual({ gap: 20 })
    expect(nw.resolve('w-card').layout).toEqual({ width: 20 })
    expect(nw.dependencies('p-card gap-gutter').variables).toEqual(['--spacing-card', '--spacing-gutter'])
  })

  test('resolves --inset-shadow-* namespace and tracks dependency', () => {
    expect(nw.resolve('inset-shadow-well').style).toEqual({
      boxShadow: [{ offsetX: 0, offsetY: 2, blurRadius: 6, spreadDistance: 0, inset: true, color: 0x00000040 }],
    })
    expect(nw.dependencies('inset-shadow-well').variables).toEqual(['--color-well', '--inset-shadow-well'])
  })

  test('resolves drop-shadow-[...], drop-shadow-(--x), and --drop-shadow-* namespace', () => {
    expect(nw.resolve('drop-shadow-[0_4px_6px_#000]').style).toEqual({
      filter: [{ dropShadow: { offsetX: 0, offsetY: 4, standardDeviation: 3, color: 0x000000ff } }],
    })
    expect(nw.resolve('drop-shadow-[none]').style).toEqual({ filter: [] })
    expect(nw.resolve('drop-shadow-(--my-drop)').style).toEqual({
      filter: [{ dropShadow: { offsetX: 0, offsetY: 4, standardDeviation: 3, color: 0x000000ff } }],
    })
    expect(nw.resolve('drop-shadow-glow').style).toEqual({
      filter: [{ dropShadow: { offsetX: 0, offsetY: 0, standardDeviation: 5, color: 0x4f46e580 } }],
    })
    expect(nw.dependencies('drop-shadow-(--my-drop) drop-shadow-glow').variables).toEqual([
      '--drop-shadow-glow',
      '--my-drop',
    ])
  })
})
