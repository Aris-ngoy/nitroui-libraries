/**
 * A minimal React renderer for unit tests, built on `react-reconciler`. Host elements become
 * plain `{ type, props, children }` objects, so a test can render real components, update them
 * with `act`, and read the committed tree. Text is not rendered; tests read values from props.
 */
import { act, type ReactNode } from 'react'
import createReconciler from 'react-reconciler'
import { DefaultEventPriority, NoEventPriority } from 'react-reconciler/constants'

export interface HostNode {
  readonly type: string
  props: Record<string, unknown>
  readonly children: HostNode[]
}

interface Container {
  readonly children: HostNode[]
}
// Lets React's `act` flush renders and effects before it returns.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let currentUpdatePriority: number = NoEventPriority

function hostProps(props: Record<string, unknown>): Record<string, unknown> {
  const { children: _children, ...rest } = props
  return rest
}

function insertBefore(children: HostNode[], child: HostNode, before: HostNode): void {
  const existing = children.indexOf(child)
  if (existing !== -1) children.splice(existing, 1)
  children.splice(children.indexOf(before), 0, child)
}

function append(children: HostNode[], child: HostNode): void {
  const existing = children.indexOf(child)
  if (existing !== -1) children.splice(existing, 1)
  children.push(child)
}

function remove(children: HostNode[], child: HostNode): void {
  children.splice(children.indexOf(child), 1)
}

const unsupported = (name: string) => (): never => {
  throw new Error(`[test renderer] ${name} is not supported`)
}

const reconciler = createReconciler<
  string,
  Record<string, unknown>,
  Container,
  HostNode,
  never,
  never,
  never,
  never,
  never,
  HostNode,
  object,
  never,
  ReturnType<typeof setTimeout>,
  -1,
  null,
  null,
  never,
  never,
  never,
  never
>({
  supportsMutation: true,
  supportsPersistence: false,
  supportsHydration: false,
  isPrimaryRenderer: true,
  supportsMicrotasks: true,
  scheduleMicrotask: (fn) => queueMicrotask(fn),
  scheduleTimeout: (fn, delay) => setTimeout(fn, delay ?? 0),
  cancelTimeout: (id) => clearTimeout(id),
  noTimeout: -1,

  createInstance: (type, props) => ({ type, props: hostProps(props), children: [] }),
  createTextInstance: unsupported('Text'),
  shouldSetTextContent: () => false,
  appendInitialChild: (parent, child) => append(parent.children, child),
  finalizeInitialChildren: () => false,
  appendChild: (parent, child) => append(parent.children, child),
  appendChildToContainer: (container, child) => append(container.children, child),
  insertBefore: (parent, child, before) => insertBefore(parent.children, child, before),
  insertInContainerBefore: (container, child, before) => insertBefore(container.children, child, before),
  removeChild: (parent, child) => remove(parent.children, child),
  removeChildFromContainer: (container, child) => remove(container.children, child),
  commitUpdate: (instance, _type, _prevProps, nextProps) => {
    instance.props = hostProps(nextProps)
  },
  clearContainer: (container) => {
    container.children.length = 0
  },
  hideInstance: () => {},
  unhideInstance: () => {},
  detachDeletedInstance: () => {},

  getRootHostContext: () => ({}),
  getChildHostContext: (parent) => parent,
  getPublicInstance: (instance) => instance,
  prepareForCommit: () => null,
  resetAfterCommit: () => {},
  preparePortalMount: () => {},

  setCurrentUpdatePriority: (priority) => {
    currentUpdatePriority = priority
  },
  getCurrentUpdatePriority: () => currentUpdatePriority,
  resolveUpdatePriority: () =>
    currentUpdatePriority !== NoEventPriority ? currentUpdatePriority : DefaultEventPriority,
  shouldAttemptEagerTransition: () => false,
  trackSchedulerEvent: () => {},
  resolveEventType: () => null,
  resolveEventTimeStamp: () => -1.1,
  requestPostPaintCallback: () => {},

  maySuspendCommit: () => false,
  preloadInstance: () => true,
  startSuspendingCommit: () => null,
  suspendInstance: () => {},
  suspendOnActiveViewTransition: () => {},
  waitForCommitToBeReady: () => null,

  getInstanceFromNode: () => null,
  beforeActiveInstanceBlur: () => {},
  afterActiveInstanceBlur: () => {},
  prepareScopeUpdate: () => {},
  getInstanceFromScope: () => null,
  resetFormInstance: () => {},
  NotPendingTransition: null,
  HostTransitionContext: {
    $$typeof: Symbol.for('react.context'),
    // @ts-expect-error React reads only `_currentValue` from the host transition context.
    Provider: null,
    // @ts-expect-error React reads only `_currentValue` from the host transition context.
    Consumer: null,
    _currentValue: null,
    _currentValue2: null,
    _threadCount: 0,
  },
})

export interface TestRoot {
  /** The committed host elements at the root. */
  readonly children: readonly HostNode[]
  /** Renders `element` into the root and flushes renders and effects. */
  render(element: ReactNode): void
  unmount(): void
}

/** Creates a concurrent root. Render and update it inside `act` (or with `render`, which wraps it). */
export function createTestRoot(): TestRoot {
  const container: Container = { children: [] }
  const onError = (error: unknown): void => {
    throw error
  }
  const root = reconciler.createContainer(
    container,
    1, // ConcurrentRoot
    null,
    false,
    null,
    '',
    onError,
    onError,
    onError,
    () => {},
    null,
  )
  return {
    children: container.children,
    render(element) {
      act(() => {
        reconciler.updateContainer(element, root, null, null)
      })
    },
    unmount() {
      act(() => {
        reconciler.updateContainer(null, root, null, null)
      })
    },
  }
}

export { act }
