# CSS Variables

Declare CSS variables once in `configure` (shared and per theme), use them directly in classes with `bg-(--x)`, type hints, fallbacks and `/opacity` modifiers, and read expanded values with `getCSSVariable`.

See the working showcase in the example app's **Variables** tab: [`VariablesScreen.tsx`](../../../apps/NitroWindExample/src/screens/VariablesScreen.tsx) and [`theme.ts`](../../../apps/NitroWindExample/src/theme.ts).

## Quick example

```tsx
import { Text, View } from 'nitro-ui-renderer'
import { configure, getCSSVariable } from 'nitrowind'

declare module 'nitrowind' {
  interface NitroWindVariables {
    '--brand': string
    '--surface': string
    '--ink': string
    '--radius-card': string
    '--heading-size': string
    '--alpha-tint': number
  }
}

configure({
  variables: {
    '--brand': '#4f46e5',
    '--surface': '#ffffff',
    '--ink': '#18181b',
    '--radius-card': '16px',
    '--heading-size': '18px',
    '--alpha-tint': 0.2,
  },
  themes: {
    dark: {
      colorScheme: 'dark',
      variables: {
        '--brand': '#818cf8',
        '--surface': '#18181b',
        '--ink': '#fafafa',
      },
    },
    premium: {
      colorScheme: 'dark',
      variables: {
        '--brand': '#f59e0b',
        '--surface': '#1c1917',
        '--ink': '#fef3c7',
      },
    },
  },
})

export function BrandCard() {
  const brand = getCSSVariable('--brand')

  return (
    <View className="gap-2 rounded-(--radius-card) bg-(--surface) p-4">
      <Text className="font-bold text-(length:--heading-size) text-(color:--ink)">
        Brand: {brand}
      </Text>
      <View className="rounded-xl bg-(--brand)/(--alpha-tint) px-3 py-2">
        <Text className="text-sm text-(--brand)">Tinted badge</Text>
      </View>
    </View>
  )
}
```

## Declaring variables

Pass shared defaults in `configure({ variables })` and per-theme overrides in `configure({ themes: { <name>: { variables } } })`:

- **Layering.** A theme's own `variables` override the shared `variables` layer. There is **no fallback from one theme to another** — even if `premium` has `colorScheme: 'dark'`, it does not inherit variables declared on `dark`.
- **Naming.** Every variable name must start with `--`. Passing a name without `--` throws in `configure`.
- **Value types.** Values may be strings or numbers (`'16px'`, `16`, `'1.5rem'`, `'#4f46e5'`, `0.3`). They are stored as written and parsed for the property type where a class uses them.
- **Incomplete theme coverage warning.** In development, `configure` warns about any variable that is declared in some themes, missing in others, and not defined in the shared `variables` layer.

## Using variables in classes

| Syntax | Meaning |
| --- | --- |
| `bg-(--brand)` | Tailwind v4 shorthand for `bg-[var(--brand)]`. |
| `bg-[var(--brand)]` | Standard arbitrary `var()` form. |
| `bg-(--brand,#fff)` / `bg-[var(--brand,_#fff)]` | Uses the fallback when `--brand` is not defined in the active theme. Fallbacks may nest `var()`. |
| `text-(color:--ink)` / `text-(length:--size)` | Type hints pick the target property when a utility accepts more than one type (`[color:var(--ink)]` and `[length:var(--size)]` also work). |
| `text-(--x)` / `border-(--x)` | Without a type hint, `text-` and `border-` default to **color**, matching Tailwind v4. |
| `bg-(--brand)/50`, `/[0.3]`, `/(--alpha)` | Opacity modifiers mix alpha at runtime against the resolved color. |
| `p-(--space)`, `rounded-(--radius)`, `opacity-(--o)` | Works across spacing, sizing, corner radius, borders, shadows, typography, transforms and opacity utilities. |

### `var()` chains, cycles and `calc()`

- **Chains.** A variable value may reference other variables (`'--accent': 'var(--brand)'`, `'--rgb': 'rgb(var(--r) var(--g) var(--b))'`). References expand recursively before the utility parses the value.
- **Cycle detection.** Direct or indirect cycles (`--a: var(--b)`, `--b: var(--a)`) are detected, leave the class without effect, and warn once per variable and theme.
- **`calc()` is not supported.** Using `calc()` in a class (`w-[calc(10px_+_4px)]`) or inside a variable value leaves the class without effect and warns.

## Missing and invalid values

Values are parsed for the property type where a class uses them (for example, `bg-(--x)` parses a color and `p-(--x)` parses a length). When a variable is missing, cyclic, contains `calc()`, or expands to a value that doesn't parse for that property:

- The class has no effect (other classes in the same `className` still apply).
- NitroWind follows `unknownClasses`:
  - `'warn'` (dev default): warns once per variable and theme.
  - `'throw'`: throws an `Error` (useful in tests to catch missing variables in CI).
  - `'ignore'` (release default): skips silently.

## Reading variables in code

`getCSSVariable(name)` returns the active theme's expanded string value (or `undefined` if unset or cyclic):

```ts
import { getCSSVariable } from 'nitrowind'

const brand = getCSSVariable('--brand') // e.g. '#4f46e5'
```

## Dependencies and reactivity

Variables read by a class are recorded in `dependencies(className).variables` and their expanded values are included in `signature(className, context)`. Switching themes with `setTheme` automatically re-resolves views whose classes read theme-specific variables, while views reading only shared variables that didn't change skip re-rendering.

> **Difference from CSS and Tailwind:** In CSS, `var()` is resolved by the browser's cascade and layout engine, and `calc()` is evaluated natively. In NitroWind, `var()` is expanded inside class resolution at runtime against the active theme's variable table, opacity modifiers mix alpha on the resolved `0xRRGGBBAA` color, and `calc()` is unsupported and warns.

## TypeScript typing

Augment `interface NitroWindVariables` via module declaration merging for autocomplete on variable names in `configure` and `getCSSVariable`. Any `` `--${string}` `` name remains accepted as a fallback:

```ts
declare module 'nitrowind' {
  interface NitroWindVariables {
    '--brand': string
    '--radius-card': number | string
  }
}
```
