/** Development counterpart of `nitrowind/jsx-runtime`, used by the React Refresh transform. */
import { Fragment, jsxDEV as reactJsxDEV } from 'react/jsx-dev-runtime'
import { registerNitroUIEnvironment } from './environment'
import { createElementTransform } from './transform'

export type { JSX } from './jsx-namespace'
export { Fragment }

type JsxDevArgs = Parameters<typeof reactJsxDEV>

registerNitroUIEnvironment()

const transform = createElementTransform((type, props, isStatic) =>
  reactJsxDEV(type as never, props, undefined, isStatic, undefined as never, undefined),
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
  interface ListProps<Types> {
    /** Tailwind padding classes (`p-*`, `px-*`, `py-*`, `pt-*`, `pr-*`, `pb-*`, `pl-*`), compiled by NitroWind into `contentPadding`. */
    contentPaddingClassName?: string
  }
}
