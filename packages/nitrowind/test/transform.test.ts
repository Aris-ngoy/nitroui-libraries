import { describe, expect, test } from 'bun:test'
import type { ReactElement } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'
import { configure } from '../src/core'
import { createElementTransform } from '../src/transform'
import type { ColorScheme } from '../src/types'

configure({ unknownClasses: 'throw' })

let scheme: ColorScheme = 'light'
const transform = createElementTransform(
  (type, props, isStatic) => (isStatic ? jsxs(type as never, props) : jsx(type as never, props)),
  { platform: 'ios', useColorScheme: () => scheme },
)

type Props = Record<string, unknown>

describe('element transform', () => {
  test('compiles className on host elements and drops it', () => {
    const [type, props] = transform('View', { className: 'p-4 bg-white ios:m-2 android:m-8' }, false)
    expect(type).toBe('View')
    expect(props).toEqual({ layout: { padding: 16, margin: 8 }, style: { background: 0xffffffff } })
  })

  test('explicit props win over classes', () => {
    const [, props] = transform(
      'View',
      { className: 'p-4 bg-white', layout: { padding: 2, flex: 1 }, style: { opacity: 0.5 } },
      false,
    )
    expect(props).toEqual({
      layout: { padding: 2, flex: 1 },
      style: { background: 0xffffffff, opacity: 0.5 },
    })
  })

  test('typography props go on Text only', () => {
    const className = 'text-lg font-bold text-red-500 p-1'
    expect(transform('Text', { className, children: 'Hi', fontWeight: 'medium' }, false)[1]).toEqual({
      children: 'Hi',
      layout: { padding: 4 },
      fontSize: 18,
      lineHeight: 28,
      fontWeight: 'medium',
      color: 0xfb2c36ff,
    })
    expect(transform('View', { className }, false)[1]).toEqual({ layout: { padding: 4 } })
  })

  test('leaves components and elements without className alone', () => {
    const Custom = () => null
    const props = { className: 'p-4' }
    expect(transform(Custom, props, false)).toEqual([Custom, props])
    const plain = { layout: { flex: 1 } }
    expect(transform('View', plain, false)[1]).toBe(plain)
  })

  test('color scheme classes render through a subscribing component', () => {
    const ref = () => {}
    const [type, props] = transform('View', { className: 'bg-white dark:bg-black', ref, children: [] }, true)
    expect(typeof type).toBe('function')

    const render = type as (props: Props) => ReactElement<Props>
    scheme = 'light'
    const light = render(props)
    expect(light.type).toBe('View')
    expect(light.props).toEqual({ style: { background: 0xffffffff }, children: [], ref })
    scheme = 'dark'
    const dark = render(props)
    expect(dark.props.style).toEqual({ background: 0x000000ff })
    // React 19 passes ref through as a prop, so it reaches the host view.
    expect(dark.props.ref).toBe(ref)
    expect(dark.props.className).toBeUndefined()
  })
})
