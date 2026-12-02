# Tailwind v4 rules for variables and variants

Research for issue #3. Target: tailwindcss **4.3.5**, the version nitrowind generates its default theme from.

## Sources

- **[pkg]** `node_modules/tailwindcss` 4.3.5: `theme.css`, `dist/lib.js`.
- **[run]** Output of `compile()` from `tailwindcss/dist/lib.mjs` 4.3.5, called on the candidates shown. Each CSS block below is copied from that output and trimmed.
- **[src]** tailwindcss on GitHub at tag `v4.3.5`, under `packages/tailwindcss/src/`: [`theme.ts`](https://github.com/tailwindlabs/tailwindcss/blob/v4.3.5/packages/tailwindcss/src/theme.ts), [`utilities.ts`](https://github.com/tailwindlabs/tailwindcss/blob/v4.3.5/packages/tailwindcss/src/utilities.ts), [`variants.ts`](https://github.com/tailwindlabs/tailwindcss/blob/v4.3.5/packages/tailwindcss/src/variants.ts), [`utils/infer-data-type.ts`](https://github.com/tailwindlabs/tailwindcss/blob/v4.3.5/packages/tailwindcss/src/utils/infer-data-type.ts).
- **[docs]** tailwindcss.com: [Adding custom styles](https://tailwindcss.com/docs/adding-custom-styles), [Theme variables](https://tailwindcss.com/docs/theme), [Colors](https://tailwindcss.com/docs/colors), [Dark mode](https://tailwindcss.com/docs/dark-mode), [Responsive design](https://tailwindcss.com/docs/responsive-design), [Hover, focus and other states](https://tailwindcss.com/docs/hover-focus-and-other-states), [Functions and directives](https://tailwindcss.com/docs/functions-and-directives), [Upgrade guide](https://tailwindcss.com/docs/upgrade-guide).

## 1. Variables in class names

- `bg-(--x)` is shorthand for `bg-[var(--x)]`. It "adds the `var()` function for you automatically" ([docs: Adding custom styles](https://tailwindcss.com/docs/adding-custom-styles#using-arbitrary-values)). Both compile to `background-color: var(--x)` [run].
- A fallback goes inside the parentheses: `bg-(--x,red)` compiles to `var(--x,red)` [run].
- v3 wrote this as `bg-[--x]`. v4 replaced that with parentheses because the bare form "can often be ambiguous" ([docs: Upgrade guide, Variables in arbitrary values](https://tailwindcss.com/docs/upgrade-guide#variables-in-arbitrary-values)).
- A type hint picks the CSS data type: `text-(length:--x)` gives `font-size`, and `text-(color:--x)` gives `color` ([docs: Resolving ambiguities](https://tailwindcss.com/docs/adding-custom-styles#resolving-ambiguities)). Other hints work the same way, for example `bg-(image:--x)` gives `background-image` [run].
- **How an ambiguous utility decides.** For an arbitrary value, the utility checks the hint first. Without a hint, it calls `inferDataType(value, [...])`. That function returns `null` for any value that starts with `var(` ([src: infer-data-type.ts](https://github.com/tailwindlabs/tailwindcss/blob/v4.3.5/packages/tailwindcss/src/utils/infer-data-type.ts), `if (value.startsWith('var(')) return null`). The utility's `switch` then takes its default branch, and for `text-*` and `border-*` that branch is **color** [src: utilities.ts; pkg: `dist/lib.js`]. The result for each candidate [run]:

  | Candidate | Output |
  |---|---|
  | `text-(--x)`, `text-[var(--x)]` | `color: var(--x)` |
  | `text-(length:--x)` | `font-size: var(--x)` |
  | `text-[12px]` (literal, inferred) | `font-size: 12px` |
  | `border-(--x)` | `border-color: var(--x)` |
  | `border-(length:--x)`, `border-[2px]` | `border-width: …` |
  | `p-(--x)` (one possible type) | `padding: var(--x)` |

  Literal arbitrary values are inferred from their syntax. Variable values are never inferred: they fall back to the utility's default type, which is color for `text-*`, `border-*` and similar utilities.

## 2. `@theme` and its modes

The mode flags are bit flags in `ThemeOptions` (`INLINE`, `REFERENCE`, `DEFAULT`, `STATIC`) ([src: theme.ts](https://github.com/tailwindlabs/tailwindcss/blob/v4.3.5/packages/tailwindcss/src/theme.ts)).

- **`@theme`** defines tokens that "map directly to a utility class". Variables that should not produce utilities belong in `:root`. Theme variables must sit at the top level, not inside a selector or media query ([docs: Theme, Why @theme instead of :root](https://tailwindcss.com/docs/theme)). Only tokens that a utility uses are written to `:root, :host` [run; docs: Theme, Generating all CSS variables].
- **`@theme inline`** puts the token's **value** straight into the utility, so no `var(--color-…)` is emitted (`resolve()` returns `value.value` when `INLINE` is set [src: theme.ts]). The docs say to use it "when defining theme variables that reference other variables" ([docs: Theme, Referencing other variables](https://tailwindcss.com/docs/theme)).
- **`@theme static`** writes every token as a CSS variable, used or not ([docs: Theme, Generating all CSS variables](https://tailwindcss.com/docs/theme)).
- **`@theme reference`** creates utilities but writes no variables. Each utility gets the value as a `var()` fallback (`var(--key, value)` when `REFERENCE` is set [src: theme.ts]). The tailwindcss package itself uses `@theme default inline reference` for its deprecated tokens such as `--radius` and `--shadow` [pkg: `theme.css`].
- **`@theme default`** is how `theme.css` declares the whole default theme [pkg: `theme.css` line 1]. A user `@theme` value replaces a default one (`DEFAULT` values never override existing non-default values [src: theme.ts]).

Here is what `bg-primary` emits for `:root{--brand:#123456}` with `@theme <mode> { --color-primary: var(--brand) }` [run]:

| Mode | Variables emitted | `bg-primary` | `bg-primary/50` (with `color-mix` support) |
|---|---|---|---|
| `@theme` | `:root,:host{--color-primary:var(--brand)}` (used tokens only) | `background-color: var(--color-primary)` | `color-mix(in oklab, var(--color-primary) 50%, transparent)` |
| `@theme inline` | none | `background-color: var(--brand)` | `color-mix(in oklab, var(--brand) 50%, transparent)` |
| `@theme static` | every token, used or not | `var(--color-primary)` | same as `@theme` |
| `@theme reference` | none | `var(--color-primary, var(--brand))` | `color-mix(… var(--color-primary, var(--brand)) 50% …)` |

**Why `inline` matters for themes.** A `var()` inside a custom property is resolved on the element where that property is declared, here `:root`. Descendants inherit the resolved value. So in non-inline mode, overriding `--brand` on `.dark` does **not** change `--color-primary` inside `.dark`. With `inline`, the utility reads `var(--brand)` directly on the element, so the override applies. The docs give the same example with `#parent` and `#child`, and the Colors page shows the theming pattern `:root{--acme-canvas-color:…} [data-theme="dark"]{--acme-canvas-color:…} @theme inline{--color-canvas:var(--acme-canvas-color)}` ([docs: Theme](https://tailwindcss.com/docs/theme), [docs: Colors, Referencing other variables](https://tailwindcss.com/docs/colors)).

## 3. Switching themes in plain CSS

- A theme is a set of variable overrides scoped by a selector: `:root { --brand: blue } .dark { --brand: white } [data-theme=ocean] { --brand: teal }`. Tokens point at those variables through `@theme inline` (see §2).
- By default, `dark:` is `@media (prefers-color-scheme: dark)` ([src: variants.ts](https://github.com/tailwindlabs/tailwindcss/blob/v4.3.5/packages/tailwindcss/src/variants.ts), `staticVariant('dark', …)`; [docs: Dark mode](https://tailwindcss.com/docs/dark-mode)). There is **no built-in `light:` variant**: `light:p-1` produces nothing [run].
- To switch by class or attribute, redefine the variant with `@custom-variant dark (&:where(.dark, .dark *));` or `@custom-variant dark (&:where([data-theme=dark], [data-theme=dark] *));` ([docs: Dark mode, Toggling dark mode manually](https://tailwindcss.com/docs/dark-mode)). The output is `.dark\:p-1:where(.dark, .dark *)` [run]. `:where()` keeps specificity unchanged, and `.dark *` matches any descendant.
- Named themes use the same mechanism, for example `@custom-variant theme-midnight (&:where([data-theme="midnight"] *));` ([docs: Functions and directives, @custom-variant](https://tailwindcss.com/docs/functions-and-directives)). The block form wraps `@slot` in at-rules, for example `@custom-variant x { @media (…) { &:where(.x) { @slot; } } }` [run; docs: States].
- `@variant dark { … }` applies a variant inside authored CSS. It compiles to the variant's selector or at-rule nested around the declarations ([docs: Functions and directives, @variant](https://tailwindcss.com/docs/functions-and-directives); [run]).

## 4. Breakpoints

- Defaults [pkg: `theme.css` lines 327–331; [docs: Responsive design](https://tailwindcss.com/docs/responsive-design)]:

  | Token | Value |
  |---|---|
  | `--breakpoint-sm` | 40rem (640px) |
  | `--breakpoint-md` | 48rem (768px) |
  | `--breakpoint-lg` | 64rem (1024px) |
  | `--breakpoint-xl` | 80rem (1280px) |
  | `--breakpoint-2xl` | 96rem (1536px) |

- `md:` is `@media (width >= 48rem)`. It is mobile-first and applies "at the specified breakpoint _and above_". `min-md:` is an alias for the same query [run].
- `max-md:` is `@media (width < 48rem)`. The comparison is a strict `<`, so `md:` and `max-md:` never overlap [run; docs].
- `min-[30rem]:` is `@media (width >= 30rem)`, and `max-[30rem]:` is `@media (width < 30rem)` [run; docs].
- A range comes from stacking a min and a max: `md:max-xl:` compiles to `@media (width >= 48rem) { @media (width < 80rem) { … } }`. To target exactly one breakpoint, use `md:max-lg:` [run; docs: Targeting a breakpoint range].
- `--breakpoint-*` defines which variants exist. Add `--breakpoint-3xl` to get `3xl:`, set `--breakpoint-2xl: initial` to remove one, or set `--breakpoint-*: initial` to clear them all. Keep every breakpoint in the same unit, because breakpoints are sorted by value and mixed units sort in an unexpected order ([docs: Responsive design]; `compareBreakpoints` [src: variants.ts]).

## 5. Media-feature variants

From `staticVariant(...)` [src: variants.ts], confirmed in [run] and [docs: States](https://tailwindcss.com/docs/hover-focus-and-other-states):

| Variant | Media query | Meaning |
|---|---|---|
| `portrait:` | `(orientation: portrait)` | The viewport is at least as tall as it is wide. |
| `landscape:` | `(orientation: landscape)` | The viewport is wider than it is tall. |
| `motion-reduce:` | `(prefers-reduced-motion: reduce)` | The user asked to minimise non-essential motion. |
| `motion-safe:` | `(prefers-reduced-motion: no-preference)` | The user did not ask that. The docs recommend it when the `motion-reduce` form would mean "undoing" styles. |
| `contrast-more:` / `contrast-less:` | `(prefers-contrast: more / less)` | The user asked for more or less contrast. |

## 6. Stacking order

- v4 applies variants **left to right**, the same way nested CSS reads. v3 applied them right to left. Migration means reversing order-sensitive stacks, for example `first:*:pt-0` becomes `*:first:pt-0` ([docs: Upgrade guide, Variant stacking order](https://tailwindcss.com/docs/upgrade-guide#variant-stacking-order)).
- The leftmost variant is the outermost wrapper [run]:
  - `md:dark:hover:p-1` compiles to `@media (width>=48rem) { @media (prefers-color-scheme:dark) { @media (hover:hover) { .x:hover {} } } }`.
  - `hover:dark:` compiles to `.x:hover:where(.dark, .dark *)`, and `dark:hover:` compiles to `.x:where(.dark, .dark *):hover`.
- For media and condition variants the order makes no difference to the result: all of the nested conditions must hold. Order only changes the result for selector variants that move the subject, such as `*`, `group-*` and `peer-*`.

## 7. Opacity modifiers on variable colours

- `bg-(--x)/50` compiles to [run]:
  ```css
  background-color: var(--x);                       /* fallback: alpha is dropped */
  @supports (color: color-mix(in lab, red, red)) {
    background-color: color-mix(in oklab, var(--x) 50%, transparent);
  }
  ```
- How the modifier becomes an alpha value (`withAlpha` / `asColor` [src: utilities.ts]; minified as `ie` / `ne` [pkg: `dist/lib.js`]):
  - A bare integer becomes a percentage: `/37` gives `37%`.
  - An arbitrary number is multiplied by 100: `/[0.5]` gives `50%`.
  - A named modifier resolves from `--opacity-*` and stays a variable: `/half` gives `var(--opacity-half)`.
  - `/(--o)` is passed through as `var(--o)`, so `--o` must hold a percentage.
  - `100%` returns the colour unchanged.
- A theme colour with a literal value gets an sRGB fallback first: `bg-red-500/50` gives `color-mix(in srgb, red 50%, transparent)` and then the oklab version inside `@supports` [run].
- In authored CSS, `--alpha(var(--c) / 50%)` compiles to the same `color-mix(in oklab, …, transparent)` ([docs: Functions and directives, --alpha()](https://tailwindcss.com/docs/functions-and-directives)). v4 depends on `color-mix()` and `@property` (Safari 16.4, Chrome 111, Firefox 128) ([docs: Upgrade guide, Browser requirements](https://tailwindcss.com/docs/upgrade-guide)).

## Implications for a runtime resolver without CSS

1. **No cascade, so `inline` is the only semantics that applies.** A runtime resolver has no `:root` or inheritance, so it should resolve a token reference such as `--color-primary: var(--brand)` against the variable scope at the point of use. That is the `@theme inline` behaviour, and it is the behaviour Tailwind's own docs recommend for themeable tokens. Non-inline `@theme`, where the reference is fixed at `:root`, is a CSS artefact and can be left out. `static` and `reference` only control which CSS variables are emitted, so they have nothing to do at runtime.
2. **Type hints need a default.** `text-(--x)` and `border-(--x)` must default to **colour**, matching Tailwind, which never infers a type from a `var()`. Parse `(type:--x)` hints (`color`, `length`, `percentage`, `image`, …). Literal arbitrary values (`text-[12px]`, `border-[2px]`) should be inferred from their syntax. Resolve `var(--x, fallback)` fallbacks recursively.
3. **Opacity on a variable means mixing at runtime.** Parse the colour once the variable resolves, then multiply its alpha. Tailwind uses `color-mix(in oklab, c p%, transparent)`, which in practice scales alpha. Modifier rules: an integer N means N%, `[0.x]` is multiplied by 100, `--opacity-*` names come from the theme, and `(--o)` is a variable holding a percentage. Tailwind's no-`color-mix` path drops the alpha. A resolver shouldn't copy that.
4. **Variants are predicates, and a stack is an AND.** For media and condition variants, order doesn't matter. Left to right only matters for selector-like variants, which do not apply to native views. `md:max-xl:` is `width >= md && width < xl`. `max-*` is a strict `<`. `min-[v]` and `max-[v]` take arbitrary lengths. Converting rem to points needs a base, and 16 is Tailwind's implicit assumption.
5. **Breakpoints belong in the theme.** The generator should also extract `--breakpoint-*` from `theme.css`; today `scripts/generate-theme.ts` does not read them. Users should be able to add, override and remove breakpoints (`initial`), with breakpoints sorted by value.
6. **`dark:` is a theme selector here, not a media query.** On the web it is either the OS media query or a `@custom-variant`. A native resolver should evaluate it against the current scheme or theme (system, or one set by the app). Tailwind has no `light:` variant, so nitrowind's `light:` is an addition and should be documented as one. Named themes (`ocean:`) correspond to `@custom-variant <name> (&:where([data-theme=<name>] *))`, and their variable overrides correspond to selector-scoped variable blocks.
7. **Media-feature variants need native inputs:** viewport size (breakpoints), orientation (`portrait` when height >= width), reduced motion (`motion-safe` and `motion-reduce` are mutually exclusive), and contrast (`contrast-more` and `contrast-less`; neither applies when there is no preference). Each one is a context dependency the resolver's cache must track (issue #7).
