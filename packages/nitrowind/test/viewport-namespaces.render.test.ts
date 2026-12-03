import { describe, expect, test } from 'bun:test'
import { createElement, memo, type ReactElement } from 'react'
import { configure, updateCSSVariables } from '../src/core'
import { ScopedVariables } from '../src/scope'
import { createElementTransform } from '../src/transform'
import type { NitroWindEnvironment, ViewportSize } from '../src/types'
import { act, createTestRoot, type HostNode } from './render'

function createViewportEnvironment(initial: ViewportSize): {
  env: NitroWindEnvironment
  setViewport: (next: ViewportSize) => void
} {
  let size = initial
  const listeners = new Set<(next: ViewportSize) => void>()
  return {
    env: {
      platform: 'ios',
      getColorScheme: () => 'light',
      setColorScheme: () => {},
      subscribeColorScheme: () => () => {},
      getViewportSize: () => size,
      subscribeViewportSize: (listener) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
      native: undefined,
    },
    setViewport(next) {
      size = next
      for (const listener of listeners) listener(next)
    },
  }
}

const transform = createElementTransform((type, props) => createElement(type, props))
function host(type: string, props: Record<string, unknown>): ReactElement {
  const [nextType, nextProps] = transform(type, props, false)
  return createElement(nextType as string, nextProps)
}

function find(nodes: readonly HostNode[], testID: string): HostNode | undefined {
  for (const node of nodes) {
    if (node.props.testID === testID) return node
    const inner = find(node.children, testID)
    if (inner !== undefined) return inner
  }
  return undefined
}

describe('viewport units and *-screen reactivity (rendered)', () => {
  test('w-screen, h-screen, vw/vh, and calc(vw) re-render on viewport resize while static views do not', () => {
    const { env, setViewport } = createViewportEnvironment({ width: 390, height: 844 })
    configure({
      environment: env,
      unknownClasses: 'throw',
      variables: {
        '--gutter': 'calc(100vw - 32px)',
      },
    })

    let staticRenders = 0
    const StaticBox = memo(function StaticBox(): ReactElement {
      staticRenders++
      return host('View', { testID: 'static', className: 'p-4 bg-white' })
    })

    function Screen(): ReactElement {
      return createElement(
        'View',
        null,
        createElement(StaticBox),
        host('View', { testID: 'screen', className: 'w-screen h-screen' }),
        host('View', { testID: 'vw', className: 'w-[50vw] h-[25vh]' }),
        host('View', { testID: 'calc-vw', className: 'w-[calc(100vw-32px)] p-[clamp(8px,4vw,24px)]' }),
        host('View', { testID: 'var-vw', className: 'w-(--gutter)' }),
      )
    }

    const root = createTestRoot()
    root.render(createElement(Screen))

    expect(staticRenders).toBe(1)
    expect(find(root.children, 'screen')?.props.layout).toEqual({ width: 390, height: 844 })
    expect(find(root.children, 'vw')?.props.layout).toEqual({ width: 195, height: 211 })
    expect(find(root.children, 'calc-vw')?.props.layout).toEqual({ width: 358, padding: 15.6 })
    expect(find(root.children, 'var-vw')?.props.layout).toEqual({ width: 358 })

    // Rotate / resize viewport
    act(() => setViewport({ width: 844, height: 390 }))

    expect(staticRenders).toBe(1)
    expect(find(root.children, 'screen')?.props.layout).toEqual({ width: 844, height: 390 })
    expect(find(root.children, 'vw')?.props.layout).toEqual({ width: 422, height: 97.5 })
    expect(find(root.children, 'calc-vw')?.props.layout).toEqual({ width: 812, padding: 24 })
    expect(find(root.children, 'var-vw')?.props.layout).toEqual({ width: 812 })

    root.unmount()
  })
})

describe('variable namespaces reactivity (rendered)', () => {
  test('--spacing-*, --inset-shadow-*, and drop-shadow-(--x) update reactively via updateCSSVariables and ScopedVariables', () => {
    const { env } = createViewportEnvironment({ width: 390, height: 844 })
    configure({
      environment: env,
      unknownClasses: 'throw',
      variables: {
        '--spacing-card': '12px',
        '--inset-shadow-well': '0 1px 2px #000000',
        '--my-drop': '0 2px 4px #000000',
      },
    })

    function Screen(): ReactElement {
      return createElement(
        'View',
        null,
        host('View', { testID: 'global', className: 'p-card inset-shadow-well' }),
        host('Image', { testID: 'img', className: 'drop-shadow-(--my-drop)' }),
        createElement(
          ScopedVariables,
          { variables: { '--spacing-card': 'calc(16px * 2)' } },
          host('View', { testID: 'scoped', className: 'p-card' }),
        ),
      )
    }

    const root = createTestRoot()
    root.render(createElement(Screen))

    expect(find(root.children, 'global')?.props.layout).toEqual({ padding: 12 })
    expect(find(root.children, 'global')?.props.style).toEqual({
      boxShadow: [{ offsetX: 0, offsetY: 1, blurRadius: 2, spreadDistance: 0, inset: true, color: 0x000000ff }],
    })
    expect(find(root.children, 'img')?.props.style).toEqual({
      filter: [{ dropShadow: { offsetX: 0, offsetY: 2, standardDeviation: 2, color: 0x000000ff } }],
    })
    expect(find(root.children, 'scoped')?.props.layout).toEqual({ padding: 32 })

    act(() => {
      updateCSSVariables({
        '--spacing-card': '24px',
        '--inset-shadow-well': '0 4px 8px #ff0000',
        '--my-drop': '0 6px 10px #00ff00',
      })
    })

    expect(find(root.children, 'global')?.props.layout).toEqual({ padding: 24 })
    expect(find(root.children, 'global')?.props.style).toEqual({
      boxShadow: [{ offsetX: 0, offsetY: 4, blurRadius: 8, spreadDistance: 0, inset: true, color: 0xff0000ff }],
    })
    expect(find(root.children, 'img')?.props.style).toEqual({
      filter: [{ dropShadow: { offsetX: 0, offsetY: 6, standardDeviation: 5, color: 0x00ff00ff } }],
    })
    // ScopedVariables still overrides the global value
    expect(find(root.children, 'scoped')?.props.layout).toEqual({ padding: 32 })

    root.unmount()
  })
})
