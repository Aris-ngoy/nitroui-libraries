# CSS Variables

Declare CSS variables once in `configure` (shared and per theme), use them directly in classes (`bg-(--x)`) or automatically as design tokens (`--color-primary` → `bg-primary`), update them live with `updateCSSVariables`, and read expanded values with `getCSSVariable` or `useCSSVariable`.

See the working showcase in the example app's **Variables** tab: [`VariablesScreen.tsx`](../../../apps/NitroWindExample/src/screens/VariablesScreen.tsx) and [`theme.ts`](../../../apps/NitroWindExample/src/theme.ts).

## Quick example

```tsx
import { Text, View } from 'nitro-ui-renderer'
import { configure, useCSSVariable } from 'nitrowind'

declare module 'nitrowind' {
  interface NitroWindVariables {
    '--brand': string
    '--surface': string
    '--ink': string
    '--radius-card': number | string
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
  // Re-renders when --brand changes, for example after setTheme('premium').
  const brand = useCSSVariable('--brand')

  return (
    <View className="gap-2 rounded-(--radius-card) bg-(--surface) p-4">
      <Text className="font-bold text-(length:--heading-size) text-(color:--ink)">
        {`Brand: ${brand ?? 'not set'}`}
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
| `p-(--space)`, `rounded-(--radius)`, `opacity-(--o)`, `drop-shadow-(--glow)` | Works across spacing, sizing, corner radius, borders, shadows, drop shadows, typography, transforms and opacity utilities. |

### `var()` chains, cycles and CSS math

- **Chains.** A variable value may reference other variables (`'--accent': 'var(--brand)'`, `'--rgb': 'rgb(var(--r) var(--g) var(--b))'`). References expand recursively before the utility parses the value.
- **Cycle detection.** Direct or indirect cycles (`--a: var(--b)`, `--b: var(--a)`) are detected, leave the class without effect, and warn once per variable and theme.
- **Same-unit CSS math (`calc()`, `min()`, `max()`, `clamp()`).** Supported in arbitrary values and inside CSS variable values, with `var()` expanded first:
  - Supported units: points (`px`, `pt`), root-relative (`rem`, `em` at `1rem = 16pt`), viewport (`vw`, `vh`), percentages (`%`), and unitless numbers (compatible with `pt` in `+`, `-`, `min()`, `max()`, and `clamp()` because NitroWind variables often store point lengths as plain numbers).
  - Supports `+`, `-`, `*`, `/`, nested calls, and parentheses.
  - **Mixed `% ± pt` is not supported.** NitroUI's Yoga layout accepts a point value or a percentage, not a mixed expression such as `calc(100% - 16px)` or `min(50%, 200px)`. Mixing `%` with `pt` or unitless values in addition, subtraction, `min()`, `max()`, or `clamp()` leaves the class without effect and follows `unknownClasses` (warns in development). Use `vw`/`vh` when sizing against the viewport (e.g. `w-[calc(100vw-32px)]`), or flex layout (`flex-1 mx-4`) when sizing relative to a parent.

```tsx
import { Text, View } from 'nitro-ui-renderer'

export function MathCard() {
  return (
    <View className="w-[calc(100vw-32px)] rounded-[calc(var(--radius-card)-2px)] bg-(--surface) p-[max(12px,2vw)]">
      <Text className="text-[clamp(14px,4vw,22px)] font-semibold text-(--ink)">
        Responsive math
      </Text>
      <View className="mt-2 w-[calc(100%/3)] rounded-md bg-(--brand) p-[calc(var(--radius-card)/2)]" />
    </View>
  )
}
```

## Missing and invalid values

Values are parsed for the property type where a class uses them (for example, `bg-(--x)` parses a color and `p-(--x)` parses a length). When a variable is missing, cyclic, contains an invalid or mixed-unit math expression (such as `calc(100% - 16px)`), or expands to a value that doesn't parse for that property:

- The class has no effect (other classes in the same `className` still apply).
- NitroWind follows `unknownClasses`:
  - `'warn'` (dev default): warns once per variable and theme.
  - `'throw'`: throws an `Error` (useful in tests to catch missing variables in CI).
  - `'ignore'` (release default): skips silently.

## Tokens from variables

Variables in a namespace that has a token table automatically create design tokens — just like Tailwind v4's `@theme`:

| Variable namespace | Creates tokens for | Example |
| --- | --- | --- |
| `--color-*` | `bg-*`, `text-*`, `border-*`, `tint-*`, `from-*`, `via-*`, `to-*`, `shadow-*`, `inset-shadow-*` | `--color-primary` → `bg-primary`, `text-primary/50` |
| `--spacing-*` | `p-*`, `m-*`, `gap-*`, `w-*`, `h-*`, `size-*`, `min-*`, `max-*`, `inset-*`, `translate-*` | `--spacing-gutter` → `p-gutter`, `gap-gutter` |
| `--radius-*` | `rounded-*`, `rounded-{side}-*` | `--radius-card` → `rounded-card`, `rounded-t-card` |
| `--text-*` | `text-*` (font size) | `--text-hero` → `text-hero`, `text-hero/copy` |
| `--font-weight-*` | `font-*` | `--font-weight-display` → `font-display` |
| `--leading-*` | `leading-*`, `text-<size>/<leading>` | `--leading-copy` → `leading-copy` |
| `--shadow-*` | `shadow-*` | `--shadow-card` → `shadow-card` |
| `--inset-shadow-*` | `inset-shadow-*` | `--inset-shadow-well` → `inset-shadow-well` |
| `--drop-shadow-*` | `drop-shadow-*` (on `Image`; also `drop-shadow-[...]` and `drop-shadow-(--x)`) | `--drop-shadow-glow` → `drop-shadow-glow` |

- **Config tokens pointing at variables.** A token in `configure({ tokens })` can reference any variable via `var(...)`, e.g. `tokens: { extend: { colors: { primary: 'var(--x)' } } }`.
- **Precedence.** A configured token always wins over a CSS variable of the same name.
- **Late-bound tokens.** A token lookup that finds nothing counts as reading the namespace variable that would create it. If that variable is added later via `updateCSSVariables`, classes that previously matched nothing start matching automatically.

## Runtime updates

Use `updateCSSVariables(variables, { theme? })` to merge new variable values at runtime:

```ts
import { updateCSSVariables } from 'nitrowind'

// Update the shared layer (visible to every theme that doesn't override the variable)
updateCSSVariables({ '--color-primary': '#e11d48', '--radius-card': '24px' })

// Update a specific theme's layer
updateCSSVariables({ '--brand': '#fbbf24' }, { theme: 'premium' })
```

- **Argument order.** The variables come first and the theme is an option, unlike the reference NitroWind, which takes the theme first. Leave `theme` out to update the shared layer.
- **Merging.** Only the provided keys are updated; other variables stay untouched.
- **Validation.** Passing an unregistered `theme` throws. A variable name that doesn't start with `--` warns and is skipped while valid entries in the same call still apply.
- **Inactive themes.** Updating a theme that isn't currently active only stores the values and notifies nobody; the new values take effect when you switch to that theme.
- **Selective re-rendering.** Only elements and hooks reading the changed variables — including any variable whose current value expands through a changed variable via `var()` — re-render.
- **Bounded cache.** The style cache is never cleared; each class string keeps about 16 signatures and drops the oldest, so animating a variable through many values stays bounded in memory.

## Variable scopes

Wrap a subtree in `<ScopedVariables variables>` to override variables for the views inside it, without touching the rest of the app:

```tsx
import { View } from 'nitro-ui-renderer'
import { ScopedTheme, ScopedVariables } from 'nitrowind'

export function Promos() {
  return (
    <View className="gap-4">
      <ScopedVariables variables={{ '--brand': '#e11d48', '--radius-card': '28px' }}>
        <View className="rounded-card bg-(--brand) p-4" />

        <ScopedVariables variables={{ '--brand': '#10b981' }}>
          {/* --brand is #10b981 here; --radius-card is still 28px */}
          <View className="rounded-card bg-(--brand) p-4" />
        </ScopedVariables>
      </ScopedVariables>

      <ScopedTheme theme="premium">
        <ScopedVariables variables={{ '--brand': '#0ea5e9' }}>
          {/* --brand is #0ea5e9; every other variable is premium's */}
          <View className="rounded-card bg-(--brand) p-4" />
        </ScopedVariables>
      </ScopedTheme>
    </View>
  )
}
```

- **Nesting.** Nested scopes merge, and the innermost scope wins.
- **Scoped themes.** Nesting follows the CSS cascade — the closest override wins. `<ScopedTheme>` wrapping `<ScopedVariables>` lets the inner variables win over the theme; `<ScopedVariables>` wrapping `<ScopedTheme>` lets the inner theme win for variables it declares while outer scoped variables still inherit through for variables the theme doesn't declare. A nested `<ScopedVariables>` inside that `<ScopedTheme>` overrides the theme again.
- **Tokens and aliases.** A scoped `--color-*` or `--radius-*` variable changes its token (`bg-primary`, `rounded-card`), and a variable whose value is `var(--brand)` follows a scoped `--brand`. A scoped value can read other variables too: `'--brand': 'var(--accent)'` follows `updateCSSVariables({ '--accent': … })`.
- **Hooks see the scope, functions don't.** `useTw` and `useCSSVariable` inside the scope return scoped values. `tw()` and `getCSSVariable()` read the store and never see a scope.
- **Re-rendering.** A change to `variables` re-renders only the elements and `useCSSVariable` callers inside the scope that read a variable whose value changed. (Children that the parent component re-creates still re-render as usual in React.)
- **Validation.** A name that doesn't start with `--` warns and is skipped.

## Reading variables in code

- `getCSSVariable(name)` returns the active theme's expanded string value (or `undefined` if unset or cyclic). It reads the store once, does not subscribe, and ignores variable scopes.
- `useCSSVariable(name | names[])` returns the expanded value (or tuple of values) for the active or scoped theme and the nearest variable scope, and re-renders whenever any of those variables change:

```tsx
import { getCSSVariable, useCSSVariable } from 'nitrowind'

const brand = getCSSVariable('--brand') // '#4f46e5'

function SwatchReadout() {
  const primary = useCSSVariable('--color-primary')
  const [cardRadius, chipRadius] = useCSSVariable(['--radius-card', '--radius-chip'])
  // ...
}
```

## Dependencies and reactivity

Variables read by a class (explicit `var(--x)` / `(--x)`, config tokens pointing at `var()`, and missing-token namespace lookups) are recorded in `dependencies(className).variables`, and their expanded values are included in `signature(className, context)`. Both `setTheme` and `updateCSSVariables` re-render only the elements and `useCSSVariable` callers whose resolved values actually changed.

> **Difference from CSS and Tailwind:** In CSS, `var()` and `calc()` are resolved by the browser's cascade and layout engine, including mixed `% ± px` lengths. In NitroWind, `var()` is expanded and same-unit `calc()`/`min()`/`max()`/`clamp()` are evaluated inside class resolution at runtime against the active theme's variable table and viewport, opacity modifiers mix alpha on the resolved `0xRRGGBBAA` color, and mixed `% ± pt` expressions are unsupported and warn. All differences are listed in the [README](../README.md#differences-from-css-and-tailwind).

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
