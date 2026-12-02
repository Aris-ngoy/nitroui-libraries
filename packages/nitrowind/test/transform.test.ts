import { describe, expect, test } from 'bun:test'
import type { ReactElement } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'
import { configure, getNitroWind } from '../src/core'
import { createElementTransform } from '../src/transform'
import type { ColorScheme, NitroWindEnvironment, ViewportSize } from '../src/types'

let scheme: ColorScheme = 'light'
let viewport: ViewportSize | undefined = { width: 390, height: 844 }
const schemeListeners = new Set<(next: ColorScheme) => void>()
const viewportListeners = new Set<(next: ViewportSize) => void>()

const fakeEnvironment: NitroWindEnvironment = {
  platform: 'ios',
  getColorScheme: () => scheme,
  setColorScheme: (next) => {
    if (next !== 'auto') scheme = next
  },
  subscribeColorScheme: (listener) => {
    schemeListeners.add(listener)
    return () => schemeListeners.delete(listener)
  },
  getViewportSize: () => viewport,
  subscribeViewportSize: (listener) => {
    viewportListeners.add(listener)
    return () => viewportListeners.delete(listener)
  },
  native: undefined,
}

configure({ unknownClasses: 'throw', environment: fakeEnvironment })

const recordedSubscribes: ((onStoreChange: () => void) => () => void)[] = []
const fakeUseStore = <T>(subscribe: (onStoreChange: () => void) => () => void, getSnapshot: () => T): T => {
  recordedSubscribes.push(subscribe)
  return getSnapshot()
}

const transform = createElementTransform(
  (type, props, isStatic) => (isStatic ? jsxs(type as never, props) : jsx(type as never, props)),
  fakeUseStore,
)

type Props = Record<string, unknown>

function renderElement(type: unknown, props: Props): ReactElement<Props> {
  return (type as (props: Props) => ReactElement<Props>)(props)
}

describe('element transform', () => {
  test('every host element with className renders through NitroWindContext and drops className', () => {
    const [staticType, staticProps] = transform('View', { className: 'p-4 bg-white ios:m-2 android:m-8' }, false)
    const [darkType] = transform('View', { className: 'p-4 bg-white dark:bg-black' }, false)
    expect(typeof staticType).toBe('function')
    expect((staticType as { name?: string }).name).toBe('NitroWindContext')
    expect(staticType).toBe(darkType)

    const rendered = renderElement(staticType, staticProps)
    expect(rendered.type).toBe('View')
    expect(rendered.props).toEqual({ layout: { padding: 16, margin: 8 }, style: { background: 0xffffffff } })
  })

  test('explicit props win over classes', () => {
    const [type, props] = transform(
      'View',
      { className: 'p-4 bg-white', layout: { padding: 2, flex: 1 }, style: { opacity: 0.5 } },
      false,
    )
    expect(renderElement(type, props).props).toEqual({
      layout: { padding: 2, flex: 1 },
      style: { background: 0xffffffff, opacity: 0.5 },
    })
  })

  test('typography props go on Text only', () => {
    const className = 'text-lg font-bold text-red-500 p-1'
    const [textType, textProps] = transform('Text', { className, children: 'Hi', fontWeight: 'medium' }, false)
    expect(renderElement(textType, textProps).props).toEqual({
      children: 'Hi',
      layout: { padding: 4 },
      fontSize: 18,
      lineHeight: 28,
      fontWeight: 'medium',
      color: 0xfb2c36ff,
    })
    const [viewType, viewProps] = transform('View', { className }, false)
    expect(renderElement(viewType, viewProps).props).toEqual({ layout: { padding: 4 } })
  })

  test('leaves components and elements without className alone', () => {
    const Custom = () => null
    const props = { className: 'p-4' }
    expect(transform(Custom, props, false)).toEqual([Custom, props])
    const plain = { layout: { flex: 1 } }
    expect(transform('View', plain, false)[1]).toBe(plain)
  })

  test('subscribes only when classes depend on color scheme and updates on scheme change', () => {
    const ref = () => {}
    recordedSubscribes.length = 0

    const [staticType, staticProps] = transform('View', { className: 'bg-white' }, false)
    renderElement(staticType, staticProps)
    expect(recordedSubscribes.length).toBe(2)
    expect(recordedSubscribes[0]).not.toBe(getNitroWind().store.subscribeTheme)
    expect(recordedSubscribes[1]).not.toBe(getNitroWind().store.subscribeViewport)

    const [darkType, darkProps] = transform('View', { className: 'bg-white dark:bg-black', ref, children: [] }, true)
    scheme = 'light'
    const light = renderElement(darkType, darkProps)
    expect(recordedSubscribes.length).toBe(4)
    expect(recordedSubscribes[2]).toBe(getNitroWind().store.subscribeTheme)
    expect(recordedSubscribes[3]).not.toBe(getNitroWind().store.subscribeViewport)
    expect(light.type).toBe('View')
    expect(light.props).toEqual({ style: { background: 0xffffffff }, children: [], ref })

    scheme = 'dark'
    const dark = renderElement(darkType, darkProps)
    expect(dark.props.style).toEqual({ background: 0x000000ff })
    // React 19 passes ref through as a prop, so it reaches the host view.
    expect(dark.props.ref).toBe(ref)
    expect(dark.props.className).toBeUndefined()
  })

  test('subscribes to viewport only when classes use breakpoints and updates across buckets', () => {
    recordedSubscribes.length = 0
    viewport = { width: 390, height: 844 }
    for (const listener of viewportListeners) listener(viewport)

    const [bpType, bpProps] = transform('View', { className: 'p-2 sm:p-6' }, false)
    const narrow = renderElement(bpType, bpProps)
    expect(recordedSubscribes.length).toBe(2)
    expect(recordedSubscribes[0]).not.toBe(getNitroWind().store.subscribeTheme)
    expect(recordedSubscribes[1]).toBe(getNitroWind().store.subscribeViewport)
    expect(narrow.props.layout).toEqual({ padding: 8 })

    viewport = { width: 700, height: 844 }
    for (const listener of viewportListeners) listener(viewport)
    const wide = renderElement(bpType, bpProps)
    expect(wide.props.layout).toEqual({ padding: 24 })
  })
})
