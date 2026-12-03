/**
 * A React JSX runtime that compiles `className` on NitroUI host elements.
 *
 * Point the JSX transform at it with `"jsxImportSource": "nitrowind"` in tsconfig.json,
 * or a `/** @jsxImportSource nitrowind *\/` comment at the top of a file.
 */
import { Fragment, jsx as reactJsx, jsxs as reactJsxs } from 'react/jsx-runtime'
import { registerNitroUIEnvironment } from './environment'
import { createElementTransform } from './transform'

export { Fragment }
export type { JSX } from './jsx-namespace'

registerNitroUIEnvironment()

const transform = createElementTransform((type, props, isStatic) =>
  isStatic ? reactJsxs(type as never, props) : reactJsx(type as never, props),
)

export function jsx(type: unknown, props: Record<string, unknown>, key?: string) {
  const [nextType, nextProps] = transform(type, props, false)
  return reactJsx(nextType as never, nextProps, key)
}

export function jsxs(type: unknown, props: Record<string, unknown>, key?: string) {
  const [nextType, nextProps] = transform(type, props, true)
  return reactJsxs(nextType as never, nextProps, key)
}

declare module 'nitro-ui-renderer' {
  interface ViewPropsExtension {
    /** Tailwind classes, compiled by NitroWind into `layout`, `style` and text props. */
    className?: string
  }
  interface ListProps<Types> {
    /** Tailwind padding classes (`p-*`, `px-*`, `py-*`, `pt-*`, `pr-*`, `pb-*`, `pl-*`), compiled by NitroWind into `contentPadding`. */
    contentPaddingClassName?: string
  }
}
