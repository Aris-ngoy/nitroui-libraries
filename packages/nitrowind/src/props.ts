import type { ResolvedClasses } from './types'

type Props = Record<string, unknown>

/** NitroUI host components whose typography props live on the element itself. */
const TEXT_HOSTS = new Set(['Text'])

function mergeGroup(fromClass: object | undefined, explicit: unknown): unknown {
  if (fromClass === undefined) return explicit
  if (explicit == null) return fromClass
  return { ...fromClass, ...(explicit as object) }
}

/**
 * Merges compiled classes into a NitroUI host element's props and drops `className`.
 * Explicit `layout`, `style` and text props win over values from classes.
 */
export function mergeClassProps(type: string, props: Props, resolved: ResolvedClasses): Props {
  const { className: _className, ...next } = props
  const layout = mergeGroup(resolved.layout, props.layout)
  if (layout !== undefined) next.layout = layout
  const style = mergeGroup(resolved.style, props.style)
  if (style !== undefined) next.style = style
  if (resolved.text !== undefined && TEXT_HOSTS.has(type)) {
    for (const [key, value] of Object.entries(resolved.text)) {
      if (next[key] === undefined) next[key] = value
    }
  }
  return next
}
