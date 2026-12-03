import { type ComponentType, type ElementType, type ReactElement, useSyncExternalStore } from 'react'
import { type UseScope, type UseSyncStore, useResolvedClasses } from './hooks'
import { type MappingEntry, mergeClassProps, mergeMappedProps, normalizePropMapping } from './props'
import type { PropMapping, ResolvedClasses } from './types'

type Props = Record<string, unknown>

/** Renders a host or component element. Supplied by each JSX runtime so the wrapper reuses the same factory. */
export type RenderHost = (type: ElementType, props: Props, isStatic: boolean) => ReactElement

interface RegisteredComponent {
  /** `null` means default `className` -> `{ layout, style }` via `NitroWindContext`. */
  readonly entries: readonly MappingEntry[] | null
}

const componentRegistry = new Map<unknown, RegisteredComponent>()

/**
 * Registers a React function component (such as NitroUI's `ScrollView`, `List`, `TextInput`, or `MaskedView`)
 * for transparent `className` (and optional custom `*ClassName`) interception in `nitrowind/jsx-runtime`.
 */
export function registerComponent(component: unknown, propMapping?: PropMapping): void {
  componentRegistry.set(component, {
    entries: propMapping === undefined ? null : normalizePropMapping(propMapping),
  })
}

/** Removes a previously registered component from JSX runtime interception. */
export function unregisterComponent(component: unknown): void {
  componentRegistry.delete(component)
}

const TYPE = '__nitrowindType'
const STATIC = '__nitrowindStatic'

/**
 * Creates the function the JSX runtimes call for every element. Every host element
 * (NitroUI's string types such as `"View"`) and every registered NitroUI function component
 * with a `className` (or mapped `*ClassName` prop) renders through a NitroWind context wrapper,
 * so adding or removing reactive classes never remounts the underlying view.
 */
export function createElementTransform(
  render: RenderHost,
  useStore: UseSyncStore = useSyncExternalStore,
  useScope?: UseScope,
) {
  // biome-ignore lint/correctness/noComponentHookFactories: created once per environment, not per render.
  function NitroWindContext(props: Props): ReactElement {
    const {
      [TYPE]: type,
      [STATIC]: isStatic,
      ...rest
    } = props as Props & {
      [TYPE]: ElementType
      [STATIC]: boolean
    }
    const resolved = useResolvedClasses(rest.className as string, useStore, useScope)
    return render(type, mergeClassProps(typeof type === 'string' ? type : '', rest, resolved), isStatic)
  }

  const mappedWrappers = new WeakMap<readonly MappingEntry[], ComponentType<Props>>()

  function getMappedWrapper(entries: readonly MappingEntry[]): ComponentType<Props> {
    const existing = mappedWrappers.get(entries)
    if (existing !== undefined) return existing

    // biome-ignore lint/correctness/noComponentHookFactories: cached in `mappedWrappers`, one component per mapping.
    function NitroWindMappedContext(props: Props): ReactElement {
      const {
        [TYPE]: type,
        [STATIC]: isStatic,
        ...rest
      } = props as Props & {
        [TYPE]: ElementType
        [STATIC]: boolean
      }
      const resolvedList: ResolvedClasses[] = new Array(entries.length)
      for (let i = 0; i < entries.length; i++) {
        const raw = rest[entries[i]![0]]
        // biome-ignore lint/correctness/useHookAtTopLevel: `entries` is fixed for this wrapper, so the hook count never changes between renders.
        resolvedList[i] = useResolvedClasses(typeof raw === 'string' ? raw : undefined, useStore, useScope)
      }
      return render(type, mergeMappedProps(rest, entries, resolvedList), isStatic)
    }

    mappedWrappers.set(entries, NitroWindMappedContext)
    return NitroWindMappedContext
  }

  return function transform(type: unknown, props: Props, isStatic: boolean): [unknown, Props] {
    if (typeof type === 'string') {
      if (typeof props.className !== 'string') return [type, props]
      return [NitroWindContext, { ...props, [TYPE]: type, [STATIC]: isStatic }]
    }

    const registered = componentRegistry.get(type)
    if (registered === undefined) return [type, props]

    if (registered.entries === null) {
      if (typeof props.className !== 'string') return [type, props]
      return [NitroWindContext, { ...props, [TYPE]: type, [STATIC]: isStatic }]
    }

    const { entries } = registered
    let hasMappedClassProp = false
    for (let i = 0; i < entries.length; i++) {
      if (typeof props[entries[i]![0]] === 'string') {
        hasMappedClassProp = true
        break
      }
    }
    if (!hasMappedClassProp) return [type, props]
    return [getMappedWrapper(entries), { ...props, [TYPE]: type, [STATIC]: isStatic }]
  }
}
