import { useSyncExternalStore, type ReactElement } from 'react'
import { useResolvedClasses, type UseScope, type UseSyncStore } from './hooks'
import { mergeClassProps } from './props'

type Props = Record<string, unknown>

/** Renders a host element. Supplied by each JSX runtime so the wrapper reuses the same factory. */
export type RenderHost = (type: string, props: Props, isStatic: boolean) => ReactElement

const TYPE = '__nitrowindType'
const STATIC = '__nitrowindStatic'

/**
 * Creates the function the JSX runtimes call for every element. Every host element
 * (NitroUI's string types such as `"View"`) with a `className` renders through
 * `NitroWindContext`, so adding or removing reactive classes never remounts the native view.
 */
export function createElementTransform(
  render: RenderHost,
  useStore: UseSyncStore = useSyncExternalStore,
  useScope?: UseScope,
) {
  function NitroWindContext(props: Props): ReactElement {
    const { [TYPE]: type, [STATIC]: isStatic, ...rest } = props as Props & { [TYPE]: string; [STATIC]: boolean }
    const resolved = useResolvedClasses(rest.className as string, useStore, useScope)
    return render(type, mergeClassProps(type, rest, resolved), isStatic)
  }

  return function transform(type: unknown, props: Props, isStatic: boolean): [unknown, Props] {
    if (typeof type !== 'string') return [type, props]
    if (typeof props.className !== 'string') return [type, props]
    return [NitroWindContext, { ...props, [TYPE]: type, [STATIC]: isStatic }]
  }
}
