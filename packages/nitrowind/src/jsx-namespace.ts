import type { JSX as ReactJSX } from 'react/jsx-runtime'

/** Props NitroWind adds to every element in files compiled with `jsxImportSource: "nitrowind"`. */
export interface NitroWindAttributes {
  /** Tailwind classes, compiled by NitroWind into NitroUI `layout`, `style` and text props. */
  className?: string
}

/**
 * React's JSX types plus `className`. NitroUI releases before `ViewPropsExtension`
 * have no other way to accept the prop on their components.
 */
export declare namespace JSX {
  type ElementType = ReactJSX.ElementType
  interface Element extends ReactJSX.Element {}
  interface ElementClass extends ReactJSX.ElementClass {}
  interface ElementAttributesProperty extends ReactJSX.ElementAttributesProperty {}
  interface ElementChildrenAttribute extends ReactJSX.ElementChildrenAttribute {}
  type LibraryManagedAttributes<C, P> = ReactJSX.LibraryManagedAttributes<C, P>
  interface IntrinsicAttributes extends ReactJSX.IntrinsicAttributes, NitroWindAttributes {}
  interface IntrinsicClassAttributes<T> extends ReactJSX.IntrinsicClassAttributes<T> {}
  interface IntrinsicElements extends ReactJSX.IntrinsicElements {}
}
