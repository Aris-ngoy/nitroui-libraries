/**
 * A React JSX runtime that compiles `className` on NitroUI host elements.
 *
 * Point the JSX transform at it with `"jsxImportSource": "nitrowind"` in tsconfig.json,
 * or a `/** @jsxImportSource nitrowind *\/` comment at the top of a file.
 */
import { Fragment, jsx as reactJsx, jsxs as reactJsxs } from 'react/jsx-runtime'
import { platform, useColorScheme } from './environment'
import { createElementTransform } from './transform'

export { Fragment }
export type { JSX } from './jsx-namespace'

const transform = createElementTransform(
  (type, props, isStatic) => (isStatic ? reactJsxs(type as never, props) : reactJsx(type as never, props)),
  { platform, useColorScheme },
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
}
