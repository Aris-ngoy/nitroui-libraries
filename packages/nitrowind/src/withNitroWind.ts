import { type ComponentType, createElement, type ReactElement } from 'react'
import { useResolvedClasses } from './hooks'
import { mergeMappedProps, normalizePropMapping } from './props'
import type { PropMappingTarget, ResolvedClasses, WithNitroWindProps } from './types'

type Props = Record<string, unknown>

/**
 * Wraps a custom or third-party React component so `className` (and any optional
 * custom `*ClassName` props specified in `propMapping`) compiles reactively into
 * NitroUI `layout`, `style`, or mapped target props.
 *
 * Explicit props passed to the wrapped component always win over values from classes.
 */
export function withNitroWind<P extends object, K extends string = never>(
  Component: ComponentType<P>,
  propMapping?: Readonly<Record<K, PropMappingTarget>>,
): ComponentType<WithNitroWindProps<P, K>> {
  const entries = normalizePropMapping(propMapping)

  function NitroWindWrapped(props: WithNitroWindProps<P, K>): ReactElement {
    const record = props as Props
    const resolvedList: ResolvedClasses[] = new Array(entries.length)
    for (let i = 0; i < entries.length; i++) {
      const raw = record[entries[i]![0]]
      // biome-ignore lint/correctness/useHookAtTopLevel: `entries` is fixed for this wrapper, so the hook count never changes between renders.
      resolvedList[i] = useResolvedClasses(typeof raw === 'string' ? raw : undefined)
    }
    return createElement(Component, mergeMappedProps(record, entries, resolvedList) as P)
  }

  const innerName = Component.displayName || Component.name || 'Component'
  NitroWindWrapped.displayName = `withNitroWind(${innerName})`

  return NitroWindWrapped
}
