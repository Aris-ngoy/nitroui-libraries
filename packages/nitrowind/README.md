# NitroWind

Tailwind CSS classes for [NitroUI](https://github.com/margelo/nitro-ui). Write `className="p-4 bg-white rounded-xl"` on NitroUI components, and NitroWind compiles it into the `layout`, `style` and `Text` props NitroUI renders natively.

```tsx
import { Text, View } from 'nitro-ui-renderer'

export function NoteCard() {
  return (
    <View className="p-4 gap-1 border border-stone-300 bg-stone-50 dark:bg-stone-900 rounded-xl shadow-sm">
      <Text className="text-lg font-bold text-stone-900 dark:text-white">Station garden</Text>
      <Text className="text-sm text-stone-500 line-clamp-2">The first crocuses opened overnight.</Text>
    </View>
  )
}
```

The card compiles to:

```ts no-check
layout: { padding: 16, gap: 4, borderWidth: 1 }
style:  { borderColor: 0xd6d3d1ff, background: 0xfafaf9ff, cornerRadius: 12, boxShadow: [...] }
// Text: fontSize: 18, lineHeight: 28, fontWeight: 'bold', color: 0x1c1917ff
```

Feature guides:

1. [Themes](./docs/themes.md): named themes, `setTheme`, `dark:`/`light:` and `<name>:` variants, `ScopedTheme`.
2. [CSS variables](./docs/variables.md): variables per theme, `bg-(--x)`, CSS math (`calc()`, `min()`, `max()`, `clamp()`), tokens from variables, `updateCSSVariables`, `ScopedVariables`.
3. [Responsive variants](./docs/responsive.md): breakpoints, orientation, viewport units (`vw`/`vh`, `*-screen`), and `motion-reduce:`/`motion-safe:`.
4. [Theme transitions](./docs/theme-transitions.md): animating `setTheme` with a native snapshot.

## Setup

```sh
bun add nitrowind
```

Point the JSX transform at NitroWind in `tsconfig.json`:

```jsonc
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "nitrowind"
  }
}
```

If your bundler doesn't read `jsxImportSource` from tsconfig, add `/** @jsxImportSource nitrowind */` to the top of each file that uses `className`.

`nitrowind/jsx-runtime` wraps React's runtime. For NitroUI host elements (`View`, `Text`, `Image`...) and NitroUI's built-in wrapper components (`ScrollView`, `List`, `TextInput`, `MaskedView`), it compiles `className` (and `List`'s `contentPaddingClassName`) once, caches the result and passes the compiled props on. Your own components pass through untouched so they can forward `className` to a NitroUI view—or wrap them with [`withNitroWind`](#components-and-withnitrowind) to compile classes directly.

## How classes map to NitroUI

| NitroUI prop | Classes |
| --- | --- |
| `layout` | `p-*` `px-*` `pt-*`... `m-*` `mx-auto` `-mt-*`, `w-*` `h-*` `size-*` `min-w-*` `max-w-md`, `w-1/2` `w-full`, `w-screen` `h-screen` `min-w-screen` `max-h-screen`, `flex-1` `flex-row` `flex-wrap` `grow` `shrink-0`, `justify-*` `items-*` `self-*`, `gap-*` `gap-x-*` `gap-y-*`, `absolute` `relative` `inset-0` `top-*`..., `aspect-video` `aspect-[4/3]`, `overflow-hidden`, `border` `border-2` |
| `style` | `bg-*` and `bg-linear-to-r from-* via-* to-*` (also `bg-linear-45`, `bg-gradient-to-*`), `border-<color>`, `opacity-*`, `rounded-*` `rounded-t-*` `rounded-tl-*`..., `shadow-*` `shadow-<color>` `inset-shadow-*`, `translate-x-*` `scale-*` `rotate-*` |
| `Text` props | `text-<size>` (sets `fontSize` and `lineHeight`), `text-<color>`, `font-*`, `leading-*`, `text-left/center/right/justify`, `truncate`, `line-clamp-*`, `text-ellipsis` `text-clip`. Sizes reach NitroUI unchanged, so they follow the system font scale on Android (`sp`) and ignore Dynamic Type on iOS. |
| `Image` style | `tint-<color>` (sets `tintColor`), `drop-shadow-*` `drop-shadow-[...]` `drop-shadow-(--x)` (sets `filter`) |
| `List` `contentPaddingClassName` | `p-*` `px-*` `py-*` `pt-*` `pr-*` `pb-*` `pl-*` (compiled into `contentPadding`) |
| NitroUI extras | `corner-continuous` / `squircle` (iOS continuous corners), `corner-circular` |

Values follow Tailwind v4: a 4pt spacing scale (`p-4` = 16), any multiple (`p-13`), `px`, fractions, viewport units (`vw`, `vh`), same-unit CSS math (`calc()`, `min()`, `max()`, `clamp()`), the full v4 color palette with opacity modifiers (`bg-red-500/50`), arbitrary values (`w-[37px]`, `bg-[#0af]`, `text-[oklch(0.6_0.2_25)]`, `shadow-[0_8px_16px_rgb(0_0_0/0.2)]`, `drop-shadow-[0_4px_8px_rgb(0_0_0/0.25)]`), and CSS variables (`bg-(--brand)/50`, `text-(length:--size)`; see [CSS variables](./docs/variables.md#using-variables-in-classes)).

## Components and `withNitroWind`

NitroUI's four React wrapper components — `ScrollView`, `List`, `TextInput`, and `MaskedView` — are intercepted transparently by `nitrowind/jsx-runtime`. Passing `className` compiles into `layout` and `style` while preserving each component's built-in defaults (such as `ScrollView`'s `flex: 1, overflow: 'scroll'` or `TextInput`'s default height). `List` also accepts `contentPaddingClassName`, which compiles padding classes into `contentPadding` (`Partial<EdgeInsets>`):

```tsx
import { createListDataSource, List, ScrollView, Text, TextInput } from 'nitro-ui-renderer'

const dataSource = createListDataSource<{ row: { label: string } }>()

export function FeedScreen() {
  return (
    <ScrollView className="bg-white dark:bg-zinc-950">
      <TextInput className="mx-4 mt-4 rounded-lg border border-zinc-300 px-3" />
      <List
        dataSource={dataSource}
        renderers={{ row: ({ item }) => <Text className="text-base">{item.data.label}</Text> }}
        className="flex-1"
        contentPaddingClassName="px-4 py-3"
      />
    </ScrollView>
  )
}
```

To give a custom or third-party component the same reactive `className` (and optional custom `*ClassName`) support, wrap it with `withNitroWind(Component, propMapping?)`:

```tsx
import { Text, View } from 'nitro-ui-renderer'
import { withNitroWind, type EdgeInsets, type LayoutProps, type StyleOutput } from 'nitrowind'

interface CardProps {
  title: string
  layout?: LayoutProps
  style?: StyleOutput
  headerLayout?: LayoutProps
  headerStyle?: StyleOutput
  contentPadding?: Partial<EdgeInsets>
}

function Card({ title, layout, style, headerLayout, headerStyle }: CardProps) {
  return (
    <View layout={layout} style={style}>
      <View layout={headerLayout} style={headerStyle}>
        <Text className="text-base font-semibold">{title}</Text>
      </View>
    </View>
  )
}

export const StyledCard = withNitroWind(Card, {
  headerClassName: { layout: 'headerLayout', style: 'headerStyle' },
  contentPaddingClassName: { edgeInsets: 'contentPadding' },
})

export function CardDemo() {
  return (
    <StyledCard
      title="Station garden"
      className="rounded-xl bg-white p-4 dark:bg-zinc-900"
      headerClassName="mb-2 rounded-lg bg-zinc-100 px-3 py-2"
      contentPaddingClassName="px-4 py-2"
    />
  )
}
```

- **Default mapping.** `withNitroWind(Component)` maps `className` to `{ layout: 'layout', style: 'style' }`. When `propMapping` is provided, `className` keeps this default unless `propMapping` overrides `className`.
- **Target forms in `propMapping`.** Each entry maps a `*ClassName` prop name to one of:
  - `'layout'` or `'style'`: merges that resolved group into `layout` or `style`.
  - Another string (e.g. `'containerStyle'`): merges `{ ...resolved.layout, ...resolved.style }` into that prop.
  - An object `{ layout?, style?, text?, edgeInsets? }`: routes `resolved.layout`, `resolved.style`, top-level `Text` props (`text: true`), and/or padding-derived `Partial<EdgeInsets>` (`edgeInsets: '<prop>'`).
  - A mapper function `(resolved) => Record<string, unknown>`: returns arbitrary props to merge.
- **Explicit props always win** over values compiled from classes, and all mapped `*ClassName` props are stripped before rendering `Component`.

## Variants

Every variant NitroWind supports:

| Variant | Matches | Page |
| --- | --- | --- |
| `dark:` `light:` | The active theme's color scheme, so a dark named theme gets every `dark:` class. | [Themes](./docs/themes.md#scheme-matching-and-precedence) |
| `<name>:` (`premium:`, `ocean:`...) | A registered theme by name. It beats scheme and breakpoint variants wherever it appears in the class string. | [Themes](./docs/themes.md#scheme-matching-and-precedence) |
| `ios:` `android:` | The platform. Release bundles inline `Platform.OS`, so they cost nothing at runtime. | |
| `sm:`...`2xl:`, `min-<name>:` | A viewport at least as wide as the breakpoint. | [Responsive](./docs/responsive.md#variant-forms) |
| `max-sm:`...`max-2xl:` | A viewport narrower than the breakpoint. | [Responsive](./docs/responsive.md#variant-forms) |
| `min-[v]:` `max-[v]:` | An arbitrary width in `rem`, `px`, `pt` or points. | [Responsive](./docs/responsive.md#variant-forms) |
| `portrait:` `landscape:` | The viewport's orientation. | [Responsive](./docs/responsive.md#orientation-variants) |
| `motion-reduce:` `motion-safe:` | The OS reduced-motion setting. Needs [`nitrowind-native`](#native-package). | [Responsive](./docs/responsive.md#reduced-motion-variants) |

- Variants stack, and every one must match: `dark:ios:bg-black`, `ios:premium:bg-amber-500`, `md:max-xl:p-6`.
- An element subscribes only to the context its classes test. A class string with no `dark:` doesn't re-render when the color scheme changes.
- An unknown variant, such as `hover:`, never matches and follows `unknownClasses`.

## Differences from CSS and Tailwind

- **Scheme matching.** `dark:` and `light:` match the active theme's color scheme, not a media query. See [Themes](./docs/themes.md#scheme-matching-and-precedence).
- **Theme-name precedence.** A `<name>:` class beats unconditional, scheme and breakpoint classes, whatever the class order. See [Themes](./docs/themes.md#scheme-matching-and-precedence).
- **`light:` exists.** Tailwind has no built-in `light:`; NitroWind matches it against a light color scheme. See [Themes](./docs/themes.md#scheme-matching-and-precedence).
- **Breakpoint ranking.** Breakpoint classes are ranked by width, as in Tailwind's generated CSS, not by their order in the class string. See [Responsive](./docs/responsive.md#precedence-ranking).
- **The last class wins** among classes of equal rank, including shorthand-over-longhand overrides (`px-4 p-2`, `gap-x-4 gap-2`, `flex-none flex-1`, `scale-x-50 scale-100`, `bg-linear-to-r from-red-500 to-blue-500 bg-white`, `text-lg/7 text-sm`) both in the resolver (including across variants like `px-4 md:p-2`) and via conflict-aware deduplication in `cn()`. Last-wins doesn't apply across breakpoint or theme-name classes. See [Responsive](./docs/responsive.md#precedence-ranking).
- **`1rem = 16pt`.** `rem` lengths, including breakpoints, convert at 16 points. See [Responsive](./docs/responsive.md#default-breakpoints).
- **`var()` and CSS math resolve at runtime.** `bg-(--brand)` expands against the active theme's variables, and same-unit `calc()`, `min()`, `max()`, and `clamp()` (including `vw`/`vh` and `var()`) evaluate at resolve time. Mixed `% ± pt` math (such as `calc(100% - 16px)`) isn't supported because NitroUI's Yoga layout only accepts a point number or a percentage, not a mixed expression; it warns in development and leaves the class without effect. See [CSS variables](./docs/variables.md#var-chains-cycles-and-css-math).
- **`updateCSSVariables(variables, { theme })` takes the variables first.** The theme is an option; leave it out to update the shared layer. See [CSS variables](./docs/variables.md#runtime-updates).
- **Font scale.** `text-*` sizes are passed to NitroUI unchanged: on Android they follow the system font scale (`sp`), and on iOS they ignore Dynamic Type. See [How classes map](#how-classes-map-to-nitroui).
- **Explicit props win over classes.** `<View className="p-4" layout={{ padding: 2 }} />` gets `padding: 2`, and other keys from the class are kept.
- **No inheritance.** NitroUI doesn't cascade text styles, so put `text-*` and `font-*` on the `Text` itself.
- **One corner radius.** NitroUI has a single `cornerRadius` plus a set of masked corners. `rounded-t-lg rounded-bl-lg` rounds three corners by `lg`. Different radii per corner aren't possible.
- **Custom components pass `className` through.** NitroUI host elements and built-in wrapper components (`ScrollView`, `List`, `TextInput`, `MaskedView`) compile `className` automatically. Your own components receive `className` untouched so they can forward it—or wrap them with [`withNitroWind`](#components-and-withnitrowind).
- **Dynamic classes work.** Classes are compiled at runtime, so `` `bg-${color}-500` `` is fine. There's no source scanning to miss it.
- **No `hover:`, `grid`, `hidden`, `tracking-*`, percentage translations, and so on.** NitroUI has no equivalent prop. In development, NitroWind warns once per unsupported class (see `unknownClasses`).

## Without JSX

```tsx
import { Text, View } from 'nitro-ui-renderer'
import { cn, tw, useTw } from 'nitrowind'

const card = tw('p-4 bg-white rounded-xl')

export function Greeting({ compact }: { compact: boolean }) {
  // useTw re-renders when something its classes depend on changes, such as the theme.
  const title = useTw(cn('text-xl font-bold dark:text-white', compact && 'text-base'))
  return (
    <View layout={card.layout} style={card.style}>
      <Text {...title.text}>Hello</Text>
    </View>
  )
}
```

- `tw` and `useTw` return `{ layout?, style?, text? }`. `tw` reads the global store once and doesn't subscribe; `useTw` also sees the nearest `ScopedTheme` and `ScopedVariables`.
- `cn(...)` joins class values, drops falsy ones, and deduplicates conflicting utilities under the same variant (including shorthand-over-longhand overrides such as `cn('px-4', 'p-2')` → `'p-2'`, keeping cache keys clean).
- `createNitroWind(config)` returns an independent instance with `resolve(className, context)`, where `context` holds `colorScheme`, `theme`, `platform`, `viewport`, `reducedMotion` and `variables`. Use it for tools and tests.

## Configuration

Call `configure` once in your app's entry file, before the first render:

```ts
import { configure } from 'nitrowind'

configure({
  tokens: {
    extend: {
      colors: {
        brand: { DEFAULT: '#ff6600', light: 'oklch(0.9 0.05 50)' }, // bg-brand, bg-brand-light
      },
      fontSize: { hero: { fontSize: 40, lineHeight: 44 } }, // text-hero
      radius: { card: 20 }, // rounded-card
    },
  },
  variables: { '--color-primary': '#4f46e5' }, // bg-primary, text-primary...
  themes: {
    premium: { colorScheme: 'dark', variables: { '--color-primary': '#f59e0b' } },
  },
  unknownClasses: 'throw', // 'warn' (dev default) | 'ignore' (release default) | 'throw'
})
```

| Option | What it sets | Page |
| --- | --- | --- |
| `tokens` | Design tokens: colors, spacing, sizes, radii, shadows, breakpoints. | [Tokens](#tokens) below; breakpoints in [Responsive](./docs/responsive.md#customizing-breakpoints) |
| `themes` | Named themes, each with a `colorScheme` and optional `variables`. `light` and `dark` are built in. | [Themes](./docs/themes.md#registering-themes) |
| `initialTheme` | The theme preference at startup: `'system'` (default) or a theme name. | [Themes](./docs/themes.md#registering-themes) |
| `variables` | CSS variables shared by every theme. | [CSS variables](./docs/variables.md#declaring-variables) |
| `transition` | The default style and duration for `setTheme`. | [Theme transitions](./docs/theme-transitions.md#defaults-in-configure) |
| `native` | `nitroWindNative` from `nitrowind-native`. | [Native package](#native-package) |
| `unknownClasses` | What happens to a class or variant NitroWind can't map: `'warn'`, `'ignore'` or `'throw'`. | |

### Tokens

Defaults are generated from Tailwind's own `theme.css` (`bun run generate:theme`), with `1rem = 16pt`.

Groups under `extend` add to Tailwind's tokens. Groups set directly on `tokens` replace them. Token groups: `spacing`, `colors`, `fontSize`, `fontWeight`, `leading`, `radius`, `shadow`, `insetShadow`, `dropShadow`, `container`, `aspect`, `breakpoints`.

A token's value can point at a CSS variable (`colors: { primary: 'var(--brand)' }`), and variables in a token namespace, such as `--color-*` or `--radius-*`, become tokens themselves. See [Tokens from variables](./docs/variables.md#tokens-from-variables).

## Native package

`nitrowind` works on its own. A few features need the optional [`nitrowind-native`](../nitrowind-native/README.md) package, which reads OS signals and draws native overlays that NitroUI doesn't expose:

| Feature | Needs `nitrowind-native` | Without it |
| --- | --- | --- |
| Classes, tokens and `ios:`/`android:` | No | |
| Themes, `setTheme`, `dark:`/`light:`/`<name>:`, `ScopedTheme` | No | |
| CSS variables, `updateCSSVariables`, `ScopedVariables` | No | |
| Breakpoints and `portrait:`/`landscape:` | No | |
| `motion-reduce:`/`motion-safe:` | Yes | Reads as "no preference": `motion-reduce:` never matches and `motion-safe:` always matches. |
| Animated `setTheme` (`transition`) | Yes | The theme switches instantly, and in development NitroWind warns once. |

To add it, install `nitrowind-native` as a direct dependency of your app and pass it to `configure({ native: nitroWindNative })`. Both packages must be on the same version. See the [`nitrowind-native` README](../nitrowind-native/README.md).

## Editor support

Install the Tailwind CSS IntelliSense extension and add a CSS file with `@import "tailwindcss";` so it activates and completes class names in `className`.
