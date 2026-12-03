import type { ClassNameTargetMap, EdgeInsets, PropMapping, PropMappingTarget, ResolvedClasses } from './types'

type Props = Record<string, unknown>

/** NitroUI host components whose typography props live on the element itself. */
const TEXT_HOSTS = new Set(['Text'])

/** Default mapping for `className` on NitroUI components. */
export const DEFAULT_CLASS_NAME_TARGET: ClassNameTargetMap = { layout: 'layout', style: 'style' }

export type MappingEntry = readonly [propName: string, target: PropMappingTarget]

function mergeGroup(fromClass: object | undefined, explicit: unknown): unknown {
  if (fromClass === undefined) return explicit
  if (explicit == null) return fromClass
  return { ...fromClass, ...(explicit as object) }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isEdgeInsetValue(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

/**
 * Extracts numeric padding utilities (`p-*`, `px-*`, `py-*`, `pt-*`, `pr-*`, `pb-*`, `pl-*`)
 * from compiled classes into a `Partial<EdgeInsets>` (`{ top, right, bottom, left }` in points).
 * Precedence follows CSS/Yoga: individual edge > axis (`px`/`py`) > shorthand (`p`).
 */
export function extractEdgeInsets(resolved: ResolvedClasses): Partial<EdgeInsets> | undefined {
  const layout = resolved.layout
  if (layout === undefined) return undefined

  const top = layout.paddingTop ?? layout.paddingVertical ?? layout.padding
  const right = layout.paddingRight ?? layout.paddingHorizontal ?? layout.padding
  const bottom = layout.paddingBottom ?? layout.paddingVertical ?? layout.padding
  const left = layout.paddingLeft ?? layout.paddingHorizontal ?? layout.padding

  const insets: { top?: number; right?: number; bottom?: number; left?: number } = {}
  let hasAny = false

  if (isEdgeInsetValue(top)) {
    insets.top = top
    hasAny = true
  }
  if (isEdgeInsetValue(right)) {
    insets.right = right
    hasAny = true
  }
  if (isEdgeInsetValue(bottom)) {
    insets.bottom = bottom
    hasAny = true
  }
  if (isEdgeInsetValue(left)) {
    insets.left = left
    hasAny = true
  }

  return hasAny ? insets : undefined
}

/**
 * Normalizes a `PropMapping` into a fixed-order list of `[propName, target]` entries.
 * Always includes `className` with the default `{ layout: 'layout', style: 'style' }` mapping
 * unless the caller explicitly overrides `className` in `propMapping`.
 */
export function normalizePropMapping(propMapping?: PropMapping): readonly MappingEntry[] {
  if (propMapping === undefined) {
    return [['className', DEFAULT_CLASS_NAME_TARGET]]
  }
  const entries: MappingEntry[] = []
  if (!Object.prototype.hasOwnProperty.call(propMapping, 'className')) {
    entries.push(['className', DEFAULT_CLASS_NAME_TARGET])
  }
  for (const [propName, target] of Object.entries(propMapping)) {
    entries.push([propName, target])
  }
  return entries
}

function applyPropMapping(next: Props, target: PropMappingTarget, resolved: ResolvedClasses): void {
  if (typeof target === 'function') {
    const mapped = target(resolved)
    for (const [key, value] of Object.entries(mapped)) {
      if (value === undefined) continue
      const explicit = next[key]
      if (isPlainObject(value) && isPlainObject(explicit)) {
        next[key] = { ...value, ...explicit }
      } else if (explicit === undefined) {
        next[key] = value
      }
    }
    return
  }

  if (typeof target === 'string') {
    if (target === 'layout') {
      const layout = mergeGroup(resolved.layout, next.layout)
      if (layout !== undefined) next.layout = layout
      return
    }
    if (target === 'style') {
      const style = mergeGroup(resolved.style, next.style)
      if (style !== undefined) next.style = style
      return
    }
    const combined =
      resolved.layout !== undefined && resolved.style !== undefined
        ? { ...resolved.layout, ...resolved.style }
        : (resolved.layout ?? resolved.style)
    const merged = mergeGroup(combined, next[target])
    if (merged !== undefined) next[target] = merged
    return
  }

  if (target.layout !== undefined) {
    const layout = mergeGroup(resolved.layout, next[target.layout])
    if (layout !== undefined) next[target.layout] = layout
  }
  if (target.style !== undefined) {
    const style = mergeGroup(resolved.style, next[target.style])
    if (style !== undefined) next[target.style] = style
  }
  if (target.text === true && resolved.text !== undefined) {
    for (const [key, value] of Object.entries(resolved.text)) {
      if (next[key] === undefined) next[key] = value
    }
  }
  if (target.edgeInsets !== undefined) {
    const insets = extractEdgeInsets(resolved)
    const merged = mergeGroup(insets, next[target.edgeInsets])
    if (merged !== undefined) next[target.edgeInsets] = merged
  }
}

/**
 * Merges a list of mapped `*ClassName` resolutions into component props and strips
 * every mapped `*ClassName` prop. Explicit props always win over values from classes.
 */
export function mergeMappedProps(
  props: Props,
  entries: readonly MappingEntry[],
  resolvedList: readonly ResolvedClasses[],
): Props {
  const next: Props = { ...props }
  for (let i = 0; i < entries.length; i++) {
    delete next[entries[i]![0]]
  }
  for (let i = 0; i < entries.length; i++) {
    applyPropMapping(next, entries[i]![1], resolvedList[i]!)
  }
  return next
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
