import type { ReactElement } from 'react'
import { getNitroWind } from './core'
import { mergeClassProps } from './props'
import type { ColorScheme, Platform } from './types'

type Props = Record<string, unknown>

/** Renders a host element. Supplied by each JSX runtime so the wrapper reuses the same factory. */
export type RenderHost = (type: string, props: Props, isStatic: boolean) => ReactElement

/** What the transform needs from NitroUI. Injected so tests can run without native modules. */
export interface Environment {
  platform: Platform
  useColorScheme(): ColorScheme
}

const TYPE = '__nitrowindType'
const STATIC = '__nitrowindStatic'

/**
 * Creates the function the JSX runtimes call for every element. Host elements
 * (NitroUI's string types such as `"View"`) with a `className` get compiled props.
 * Classes with `dark:` or `light:` render through a small component that
 * subscribes to the color scheme; everything else is compiled inline, with no extra component.
 */
export function createElementTransform(render: RenderHost, environment: Environment) {
  const context = { platform: environment.platform }

  function NitroWindColorScheme(props: Props): ReactElement {
    const colorScheme = environment.useColorScheme()
    const { [TYPE]: type, [STATIC]: isStatic, ...rest } = props as Props & { [TYPE]: string; [STATIC]: boolean }
    const resolved = getNitroWind().resolve(rest.className as string, { ...context, colorScheme })
    return render(type, mergeClassProps(type, rest, resolved), isStatic)
  }

  return function transform(type: unknown, props: Props, isStatic: boolean): [unknown, Props] {
    if (typeof type !== 'string') return [type, props]
    const className = props.className
    if (typeof className !== 'string') return [type, props]
    const nitroWind = getNitroWind()
    if (nitroWind.dependsOnColorScheme(className)) {
      return [NitroWindColorScheme, { ...props, [TYPE]: type, [STATIC]: isStatic }]
    }
    return [type, mergeClassProps(type, props, nitroWind.resolve(className, context))]
  }
}
