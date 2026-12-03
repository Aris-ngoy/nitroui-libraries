import { afterEach, describe, expect, test } from 'bun:test'
import { type ComponentType, createElement, type ReactElement, type ReactNode, useEffect, useState } from 'react'
import { configure, setTheme, tw, updateCSSVariables } from '../src/core'
import { extractEdgeInsets } from '../src/props'
import { ScopedTheme, ScopedVariables } from '../src/scope'
import { createElementTransform, registerComponent, unregisterComponent } from '../src/transform'
import type {
  ColorScheme,
  EdgeInsets,
  LayoutProps,
  NitroWindEnvironment,
  StyleOutput,
  ThemeName,
  ViewportSize,
} from '../src/types'
import { withNitroWind } from '../src/withNitroWind'
import { act, createTestRoot, type HostNode } from './render'

let scheme: ColorScheme = 'light'
let viewport: ViewportSize = { width: 390, height: 844 }
const schemeListeners = new Set<(next: ColorScheme) => void>()
const viewportListeners = new Set<(next: ViewportSize) => void>()

function createFakeEnvironment(): NitroWindEnvironment {
  return {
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
}

function setViewport(next: ViewportSize): void {
  viewport = next
  for (const listener of [...viewportListeners]) listener(next)
}

const transform = createElementTransform((type, props) => createElement(type, props))

/** Simulates a JSX element compiled with `jsxImportSource: "nitrowind"`. */
function jsxEl(type: unknown, props: Record<string, unknown>, ...children: ReactNode[]): ReactElement {
  const fullProps = children.length > 0 ? { ...props, children: children.length === 1 ? children[0] : children } : props
  const [nextType, nextProps] = transform(type, fullProps, false)
  return createElement(nextType as ComponentType<Record<string, unknown>>, nextProps)
}

function find(nodes: readonly HostNode[], testID: string): HostNode | undefined {
  for (const node of nodes) {
    if (node.props.testID === testID) return node
    const inner = find(node.children, testID)
    if (inner !== undefined) return inner
  }
  return undefined
}

// Faithful replicas of NitroUI's 4 React function components (without importing native modules).
function FakeScrollView({
  layout,
  ...props
}: {
  layout?: LayoutProps
  style?: StyleOutput
  testID?: string
  children?: ReactNode
  [key: string]: unknown
}): ReactElement {
  return createElement('ScrollView', {
    layout: { flex: 1, overflow: 'scroll', ...layout },
    ...props,
  })
}

function FakeList({
  layout,
  contentPadding,
  ...props
}: {
  layout?: LayoutProps
  style?: StyleOutput
  contentPadding?: Partial<EdgeInsets>
  testID?: string
  [key: string]: unknown
}): ReactElement {
  return createElement('List', {
    ...props,
    contentPadding,
    layout: { flex: 1, overflow: 'hidden', ...layout },
  })
}

function FakeTextInput({
  multiline = false,
  layout,
  ...props
}: {
  multiline?: boolean
  layout?: LayoutProps
  style?: StyleOutput
  testID?: string
  ref?: (node: unknown) => void
  [key: string]: unknown
}): ReactElement {
  return createElement('TextInput', {
    ...props,
    multiline,
    layout: { height: multiline ? 120 : 44, overflow: 'hidden', ...layout },
  })
}

function FakeMaskedView({
  maskElement,
  children,
  ...props
}: {
  maskElement: ReactNode
  layout?: LayoutProps
  style?: StyleOutput
  testID?: string
  children?: ReactNode
  [key: string]: unknown
}): ReactElement {
  return createElement(
    'MaskedView',
    props,
    createElement(
      'View',
      { isUserInteractionEnabled: false, layout: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 } },
      maskElement,
    ),
    children,
  )
}

const registeredForCleanup = new Set<unknown>()
function registerForTest(component: unknown, propMapping?: Parameters<typeof registerComponent>[1]): void {
  registerComponent(component, propMapping)
  registeredForCleanup.add(component)
}

afterEach(() => {
  for (const component of registeredForCleanup) {
    unregisterComponent(component)
  }
  registeredForCleanup.clear()
  scheme = 'light'
  viewport = { width: 390, height: 844 }
})

describe('extractEdgeInsets', () => {
  test('extracts p-*, px-*, py-*, pt-*, pr-*, pb-*, pl-* with CSS edge > axis > all precedence', () => {
    configure({ environment: createFakeEnvironment(), unknownClasses: 'throw' })

    expect(extractEdgeInsets(tw('p-4'))).toEqual({ top: 16, right: 16, bottom: 16, left: 16 })
    expect(extractEdgeInsets(tw('px-4'))).toEqual({ right: 16, left: 16 })
    expect(extractEdgeInsets(tw('py-2'))).toEqual({ top: 8, bottom: 8 })
    expect(extractEdgeInsets(tw('px-4 py-2'))).toEqual({ top: 8, right: 16, bottom: 8, left: 16 })
    expect(extractEdgeInsets(tw('p-4 px-2'))).toEqual({ top: 16, right: 8, bottom: 16, left: 8 })
    expect(extractEdgeInsets(tw('p-4 px-2 pl-6 pt-1'))).toEqual({ top: 4, right: 8, bottom: 16, left: 24 })
    expect(extractEdgeInsets(tw('p-0'))).toEqual({ top: 0, right: 0, bottom: 0, left: 0 })
    expect(extractEdgeInsets(tw('pt-3 pr-5 pb-7 pl-9'))).toEqual({ top: 12, right: 20, bottom: 28, left: 36 })
  })

  test('returns undefined when no numeric padding utilities are present', () => {
    configure({ environment: createFakeEnvironment(), unknownClasses: 'throw' })

    expect(extractEdgeInsets(tw('bg-white rounded-md'))).toBeUndefined()
    expect(extractEdgeInsets(tw(''))).toBeUndefined()
    expect(extractEdgeInsets(tw('p-[50%]'))).toBeUndefined()
  })
})

describe('transparent JSX runtime interception for NitroUI function components', () => {
  test('ScrollView compiles className while preserving default flex: 1 and overflow: scroll', () => {
    configure({ environment: createFakeEnvironment(), unknownClasses: 'throw' })
    registerForTest(FakeScrollView)

    const root = createTestRoot()
    root.render(
      createElement(
        'View',
        null,
        jsxEl(FakeScrollView, { testID: 'defaults', className: 'p-4 bg-white' }),
        jsxEl(FakeScrollView, { testID: 'override-class', className: 'overflow-hidden p-2' }),
        jsxEl(FakeScrollView, {
          testID: 'explicit-wins',
          className: 'p-4 bg-white',
          layout: { padding: 8, flex: 2 },
          style: { opacity: 0.5 },
        }),
        jsxEl(FakeScrollView, { testID: 'no-class', layout: { padding: 10 } }),
      ),
    )

    const defaults = find(root.children, 'defaults')!
    expect(defaults.type).toBe('ScrollView')
    expect(defaults.props.className).toBeUndefined()
    expect(defaults.props.layout).toEqual({ flex: 1, overflow: 'scroll', padding: 16 })
    expect(defaults.props.style).toEqual({ background: 0xffffffff })

    const overrideClass = find(root.children, 'override-class')!
    expect(overrideClass.props.layout).toEqual({ flex: 1, overflow: 'hidden', padding: 8 })

    const explicitWins = find(root.children, 'explicit-wins')!
    expect(explicitWins.props.layout).toEqual({ flex: 2, overflow: 'scroll', padding: 8 })
    expect(explicitWins.props.style).toEqual({ background: 0xffffffff, opacity: 0.5 })

    const noClass = find(root.children, 'no-class')!
    expect(noClass.props.layout).toEqual({ flex: 1, overflow: 'scroll', padding: 10 })

    root.unmount()
  })

  test('TextInput compiles className, preserves height: 44 / 120 defaults, and forwards ref', () => {
    configure({ environment: createFakeEnvironment(), unknownClasses: 'throw' })
    registerForTest(FakeTextInput)

    let receivedRef: unknown = null
    const root = createTestRoot()
    root.render(
      createElement(
        'View',
        null,
        jsxEl(FakeTextInput, {
          testID: 'single',
          className: 'px-3 bg-white rounded-md',
          ref: (node: unknown) => {
            receivedRef = node
          },
        }),
        jsxEl(FakeTextInput, { testID: 'multi', multiline: true, className: 'p-2 bg-zinc-100' }),
        jsxEl(FakeTextInput, { testID: 'tall', className: 'h-14 px-4' }),
      ),
    )

    const single = find(root.children, 'single')!
    expect(single.props.className).toBeUndefined()
    expect(single.props.layout).toEqual({ height: 44, overflow: 'hidden', paddingHorizontal: 12 })
    expect(single.props.style).toEqual({ background: 0xffffffff, cornerRadius: 6 })
    expect(receivedRef).toBe(single)

    const multi = find(root.children, 'multi')!
    expect(multi.props.layout).toEqual({ height: 120, overflow: 'hidden', padding: 8 })

    const tall = find(root.children, 'tall')!
    expect(tall.props.layout).toEqual({ height: 56, overflow: 'hidden', paddingHorizontal: 16 })

    root.unmount()
  })

  test('MaskedView compiles className and forwards maskElement and children', () => {
    configure({ environment: createFakeEnvironment(), unknownClasses: 'throw' })
    registerForTest(FakeMaskedView)

    const root = createTestRoot()
    root.render(
      jsxEl(
        FakeMaskedView,
        {
          testID: 'masked',
          className: 'w-20 h-20 rounded-full',
          maskElement: jsxEl('View', { testID: 'mask-inner', className: 'bg-black' }),
        },
        jsxEl('View', { testID: 'content-inner', className: 'flex-1 bg-blue-500' }),
      ),
    )

    const masked = find(root.children, 'masked')!
    expect(masked.type).toBe('MaskedView')
    expect(masked.props.className).toBeUndefined()
    expect(masked.props.layout).toEqual({ width: 80, height: 80 })
    expect(masked.props.style).toEqual({ cornerRadius: 9999 })
    expect(find(root.children, 'mask-inner')?.props.style).toEqual({ background: 0x000000ff })
    expect(find(root.children, 'content-inner')?.props.layout).toEqual({ flex: 1 })

    root.unmount()
  })

  test('List compiles className and contentPaddingClassName, preserves defaults, and merges explicit contentPadding', () => {
    configure({ environment: createFakeEnvironment(), unknownClasses: 'throw' })
    registerForTest(FakeList, { contentPaddingClassName: { edgeInsets: 'contentPadding' } })

    const root = createTestRoot()
    root.render(
      createElement(
        'View',
        null,
        jsxEl(FakeList, { testID: 'both', className: 'bg-white', contentPaddingClassName: 'px-4 py-2' }),
        jsxEl(FakeList, {
          testID: 'explicit-padding',
          contentPaddingClassName: 'p-4',
          contentPadding: { top: 24, bottom: 0 },
        }),
        jsxEl(FakeList, { testID: 'only-class', className: 'bg-zinc-900 p-2' }),
      ),
    )

    const both = find(root.children, 'both')!
    expect(both.props.className).toBeUndefined()
    expect(both.props.contentPaddingClassName).toBeUndefined()
    expect(both.props.layout).toEqual({ flex: 1, overflow: 'hidden' })
    expect(both.props.style).toEqual({ background: 0xffffffff })
    expect(both.props.contentPadding).toEqual({ top: 8, right: 16, bottom: 8, left: 16 })

    const explicitPadding = find(root.children, 'explicit-padding')!
    expect(explicitPadding.props.contentPaddingClassName).toBeUndefined()
    expect(explicitPadding.props.contentPadding).toEqual({ top: 24, right: 16, bottom: 0, left: 16 })

    const onlyClass = find(root.children, 'only-class')!
    expect(onlyClass.props.layout).toEqual({ flex: 1, overflow: 'hidden', padding: 8 })
    expect(onlyClass.props.contentPadding).toBeUndefined()

    root.unmount()
  })

  test('List contentPaddingClassName and className react to themes, CSS variables, breakpoints, ScopedTheme, and ScopedVariables without remounting', async () => {
    configure({
      environment: createFakeEnvironment(),
      unknownClasses: 'throw',
      variables: { '--pad': '12px', '--surface': '#ffffff' },
      themes: {
        dark: { colorScheme: 'dark', variables: { '--pad': '20px', '--surface': '#18181b' } },
      },
    })
    await setTheme('light')

    let mountCount = 0
    function TrackedList(props: Parameters<typeof FakeList>[0]): ReactElement {
      useEffect(() => {
        mountCount++
      }, [])
      return FakeList(props)
    }
    registerForTest(TrackedList, { contentPaddingClassName: { edgeInsets: 'contentPadding' } })
    registerForTest(FakeList, { contentPaddingClassName: { edgeInsets: 'contentPadding' } })

    let setListClass!: (next: string | undefined) => void
    function Screen(): ReactElement {
      const [cls, setCls] = useState<string | undefined>(undefined)
      setListClass = setCls
      return createElement(
        'View',
        null,
        jsxEl(TrackedList, {
          testID: 'dynamic-list',
          className: cls,
          contentPaddingClassName: 'p-(--pad) md:px-10',
        }),
        createElement(
          ScopedTheme,
          { theme: 'dark' as ThemeName },
          createElement(
            ScopedVariables,
            { variables: { '--pad': '28px' } },
            jsxEl(FakeList, {
              testID: 'scoped-list',
              className: 'bg-(--surface)',
              contentPaddingClassName: 'p-(--pad)',
            }),
          ),
        ),
      )
    }

    const root = createTestRoot()
    root.render(createElement(Screen))

    expect(mountCount).toBe(1)
    expect(find(root.children, 'dynamic-list')?.props.contentPadding).toEqual({
      top: 12,
      right: 12,
      bottom: 12,
      left: 12,
    })
    expect(find(root.children, 'scoped-list')?.props.style).toEqual({ background: 0x18181bff })
    expect(find(root.children, 'scoped-list')?.props.contentPadding).toEqual({
      top: 28,
      right: 28,
      bottom: 28,
      left: 28,
    })

    // Adding className while contentPaddingClassName is already active does not remount TrackedList.
    act(() => setListClass('bg-(--surface)'))
    expect(mountCount).toBe(1)
    expect(find(root.children, 'dynamic-list')?.props.style).toEqual({ background: 0xffffffff })

    // Updating CSS variable updates contentPadding reactively.
    act(() => updateCSSVariables({ '--pad': '16px' }))
    expect(find(root.children, 'dynamic-list')?.props.contentPadding).toEqual({
      top: 16,
      right: 16,
      bottom: 16,
      left: 16,
    })

    // Crossing md breakpoint (768pt) updates horizontal contentPadding reactively.
    act(() => setViewport({ width: 800, height: 600 }))
    expect(find(root.children, 'dynamic-list')?.props.contentPadding).toEqual({
      top: 16,
      right: 40,
      bottom: 16,
      left: 40,
    })

    // Switching theme updates both className and contentPaddingClassName reactively.
    await act(async () => {
      await setTheme('dark')
    })
    expect(find(root.children, 'dynamic-list')?.props.style).toEqual({ background: 0x18181bff })
    expect(find(root.children, 'dynamic-list')?.props.contentPadding).toEqual({
      top: 20,
      right: 40,
      bottom: 20,
      left: 40,
    })

    root.unmount()
  })

  test('unregistered function components are left untouched by transform', () => {
    const Custom = () => null
    const props = { className: 'p-4' }
    expect(transform(Custom, props, false)).toEqual([Custom, props])
  })
})

describe('withNitroWind', () => {
  test('wraps a custom component so className compiles to layout and style with explicit props winning', async () => {
    configure({
      environment: createFakeEnvironment(),
      unknownClasses: 'throw',
      variables: { '--card-bg': '#ffffff' },
      themes: {
        dark: { colorScheme: 'dark', variables: { '--card-bg': '#18181b' } },
      },
    })
    await setTheme('light')

    let mountCount = 0
    function Card(props: {
      title: string
      testID?: string
      layout?: LayoutProps
      style?: StyleOutput
      ref?: (node: unknown) => void
    }): ReactElement {
      useEffect(() => {
        mountCount++
      }, [])
      return createElement('View', props)
    }

    const StyledCard = withNitroWind(Card)
    expect(StyledCard.displayName).toBe('withNitroWind(Card)')

    let setCardClass!: (next: string | undefined) => void
    let receivedRef: unknown = null
    function Screen(): ReactElement {
      const [cls, setCls] = useState<string | undefined>('p-4 bg-(--card-bg) rounded-lg')
      setCardClass = setCls
      return createElement(StyledCard, {
        testID: 'card',
        title: 'Hello',
        className: cls,
        layout: { margin: 8 },
        ref: (node: unknown) => {
          receivedRef = node
        },
      })
    }

    const root = createTestRoot()
    root.render(createElement(Screen))

    const card = find(root.children, 'card')!
    expect(mountCount).toBe(1)
    expect(card.props.title).toBe('Hello')
    expect(card.props.className).toBeUndefined()
    expect(card.props.layout).toEqual({ padding: 16, margin: 8 })
    expect(card.props.style).toEqual({ background: 0xffffffff, cornerRadius: 8 })
    expect(receivedRef).toBe(card)

    // Reactive theme update.
    await act(async () => {
      await setTheme('dark')
    })
    expect(find(root.children, 'card')?.props.style).toEqual({ background: 0x18181bff, cornerRadius: 8 })

    // Removing className does not remount Card and keeps explicit props.
    act(() => setCardClass(undefined))
    expect(mountCount).toBe(1)
    expect(find(root.children, 'card')?.props.layout).toEqual({ margin: 8 })
    expect(find(root.children, 'card')?.props.style).toBeUndefined()

    root.unmount()
  })

  test('supports custom propMapping: string shorthand, object target map, edgeInsets, text, and custom mapper function', () => {
    configure({ environment: createFakeEnvironment(), unknownClasses: 'throw' })

    function FancyPanel(props: {
      testID?: string
      layout?: LayoutProps
      style?: StyleOutput
      headerStyle?: Record<string, unknown>
      bodyLayout?: LayoutProps
      bodyStyle?: StyleOutput
      contentPadding?: Partial<EdgeInsets>
      tintColor?: number
      color?: number
      fontSize?: number
    }): ReactElement {
      return createElement('View', props)
    }

    const StyledPanel = withNitroWind(FancyPanel, {
      className: { layout: 'layout', style: 'style', text: true },
      headerClassName: 'headerStyle',
      bodyClassName: { layout: 'bodyLayout', style: 'bodyStyle' },
      contentPaddingClassName: { edgeInsets: 'contentPadding' },
      tintClassName: (resolved) => ({ tintColor: resolved.text?.color }),
    })

    const root = createTestRoot()
    root.render(
      createElement(StyledPanel, {
        testID: 'panel',
        className: 'p-4 bg-white text-lg text-red-500',
        headerClassName: 'bg-zinc-100 rounded-md',
        headerStyle: { opacity: 0.9 },
        bodyClassName: 'flex-1 p-2 bg-blue-500',
        contentPaddingClassName: 'px-4 py-2',
        contentPadding: { top: 20 },
        tintClassName: 'text-emerald-500',
      }),
    )

    const panel = find(root.children, 'panel')!
    expect(panel.props.className).toBeUndefined()
    expect(panel.props.headerClassName).toBeUndefined()
    expect(panel.props.bodyClassName).toBeUndefined()
    expect(panel.props.contentPaddingClassName).toBeUndefined()
    expect(panel.props.tintClassName).toBeUndefined()

    expect(panel.props.layout).toEqual({ padding: 16 })
    expect(panel.props.style).toEqual({ background: 0xffffffff })
    expect(panel.props.fontSize).toBe(18)
    expect(panel.props.color).toBe(0xfb2c36ff)
    expect(panel.props.headerStyle).toEqual({ background: 0xf4f4f5ff, cornerRadius: 6, opacity: 0.9 })
    expect(panel.props.bodyLayout).toEqual({ flex: 1, padding: 8 })
    expect(panel.props.bodyStyle).toEqual({ background: 0x2b7fffff })
    expect(panel.props.contentPadding).toEqual({ top: 20, right: 16, bottom: 8, left: 16 })
    expect(panel.props.tintColor).toBe(0x00bc7dff)

    root.unmount()
  })

  test('respects ScopedTheme and ScopedVariables inside withNitroWind', async () => {
    configure({
      environment: createFakeEnvironment(),
      unknownClasses: 'throw',
      variables: { '--accent': '#4f46e5' },
      themes: {
        premium: { colorScheme: 'dark', variables: { '--accent': '#f59e0b' } },
      },
    })
    await setTheme('light')

    function Box(props: { testID?: string; layout?: LayoutProps; style?: StyleOutput }): ReactElement {
      return createElement('View', props)
    }
    const StyledBox = withNitroWind(Box)

    const root = createTestRoot()
    root.render(
      createElement(
        ScopedTheme,
        { theme: 'premium' as ThemeName },
        createElement(StyledBox, { testID: 'theme-box', className: 'bg-(--accent)' }),
        createElement(
          ScopedVariables,
          { variables: { '--accent': '#10b981' } },
          createElement(StyledBox, { testID: 'var-box', className: 'bg-(--accent)' }),
        ),
      ),
    )

    expect(find(root.children, 'theme-box')?.props.style).toEqual({ background: 0xf59e0bff })
    expect(find(root.children, 'var-box')?.props.style).toEqual({ background: 0x10b981ff })

    root.unmount()
  })
})
