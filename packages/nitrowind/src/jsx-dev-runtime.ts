/** Development counterpart of `nitrowind/jsx-runtime`, used by the React Refresh transform. */
import { Fragment, jsxDEV as reactJsxDEV } from 'react/jsx-dev-runtime'
import { platform, useColorScheme } from './environment'
import { createElementTransform } from './transform'

export { Fragment }
export type { JSX } from './jsx-namespace'

type JsxDevArgs = Parameters<typeof reactJsxDEV>

const transform = createElementTransform(
  (type, props, isStatic) => reactJsxDEV(type as never, props, undefined, isStatic, undefined as never, undefined),
  { platform, useColorScheme },
)

export function jsxDEV(
  type: unknown,
  props: Record<string, unknown>,
  key: JsxDevArgs[2],
  isStatic: boolean,
  ...rest: unknown[]
) {
  const [nextType, nextProps] = transform(type, props, isStatic)
  return (reactJsxDEV as (...args: unknown[]) => ReturnType<typeof reactJsxDEV>)(
    nextType,
    nextProps,
    key,
    isStatic,
    ...rest,
  )
}

declare module 'nitro-ui-renderer' {
  interface ViewPropsExtension {
    /** Tailwind classes, compiled by NitroWind into `layout`, `style` and text props. */
    className?: string
  }
}
