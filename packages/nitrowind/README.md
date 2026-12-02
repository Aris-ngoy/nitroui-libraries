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

```ts
layout: { padding: 16, gap: 4, borderWidth: 1 }
style:  { borderColor: 0xd6d3d1ff, background: 0xfafaf9ff, cornerRadius: 12, boxShadow: [...] }
// Text: fontSize: 18, lineHeight: 28, fontWeight: 'bold', color: 0x1c1917ff
```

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

`nitrowind/jsx-runtime` wraps React's runtime. For a NitroUI host element (`View`, `Text`, `Image`, `TextInput`, `ScrollView`...) with a `className`, it compiles the classes once, caches the result and passes the props on. Other elements pass through untouched, and so do your own components, so they can forward `className` to a NitroUI view.

## How classes map to NitroUI

| NitroUI prop | Classes |
| --- | --- |
| `layout` | `p-*` `px-*` `pt-*`... `m-*` `mx-auto` `-mt-*`, `w-*` `h-*` `size-*` `min-w-*` `max-w-md`, `w-1/2` `w-full`, `flex-1` `flex-row` `flex-wrap` `grow` `shrink-0`, `justify-*` `items-*` `self-*`, `gap-*` `gap-x-*` `gap-y-*`, `absolute` `relative` `inset-0` `top-*`..., `aspect-video` `aspect-[4/3]`, `overflow-hidden`, `border` `border-2` |
| `style` | `bg-*` and `bg-linear-to-r from-* via-* to-*` (also `bg-linear-45`, `bg-gradient-to-*`), `border-<color>`, `opacity-*`, `rounded-*` `rounded-t-*` `rounded-tl-*`..., `shadow-*` `shadow-<color>` `inset-shadow-*`, `translate-x-*` `scale-*` `rotate-*` |
| `Text` props | `text-<size>` (sets `fontSize` and `lineHeight`), `text-<color>`, `font-*`, `leading-*`, `text-left/center/right/justify`, `truncate`, `line-clamp-*`, `text-ellipsis` `text-clip` |
| `Image` style | `tint-<color>` (sets `tintColor`), `drop-shadow-*` (sets `filter`) |
| NitroUI extras | `corner-continuous` / `squircle` (iOS continuous corners), `corner-circular` |

Values follow Tailwind v4: a 4pt spacing scale (`p-4` = 16), any multiple (`p-13`), `px`, fractions, the full v4 color palette with opacity modifiers (`bg-red-500/50`), arbitrary values (`w-[37px]`, `bg-[#0af]`, `text-[oklch(0.6_0.2_25)]`, `shadow-[0_8px_16px_rgb(0_0_0/0.2)]`), and CSS variables (`bg-(--brand)/50`, `text-(length:--size)` — see [CSS Variables](./docs/variables.md)).

### Variants

- `dark:` and `light:` match the active theme's color scheme (see [Themes](./docs/themes.md)). Elements that use them subscribe to theme updates; other elements don't pay for a subscription.
- `<name>:` matches a registered named theme such as `premium:` or `ocean:`, and beats `dark:`/`light:` wherever it appears in the class string (see [Themes](./docs/themes.md)).
- `ios:` and `android:` match the platform. Release bundles inline `Platform.OS`, so they cost nothing at runtime.
- `sm:`…`2xl:`, `max-*`, and arbitrary `min-[v]:`/`max-[v]:` match the root view's width. See [Responsive variants](./docs/responsive.md).
- `motion-reduce:` and `motion-safe:` match the OS reduced-motion setting when `nitrowind-native` is configured.

`setTheme(name, { transition: 'fade' | 'circle' | 'slide' | 'blur' })` animates a theme change with `nitrowind-native`. See [Theme transitions](./docs/theme-transitions.md).
- Variants stack: `dark:ios:bg-black`, `ios:premium:bg-amber-500`, `md:max-xl:p-6`.

### Rules that differ from CSS

- **Scheme matching and theme-name precedence.** `dark:` and `light:` match the active theme's `colorScheme` (so a dark named theme gets all `dark:` classes automatically), while `<name>:` variants beat breakpoint and scheme variants regardless of class order. See [Themes](./docs/themes.md).
- **The last class wins** among equal-precedence classes (`cn('p-4', compact && 'p-2')` gives `p-2` when `compact` is true). Breakpoint classes are ranked by width (larger `min` beats smaller, smaller `max` beats larger, any breakpoint beats unconditional) regardless of order.
- **Explicit props win over classes.** `<View className="p-4" layout={{ padding: 2 }} />` gets `padding: 2`, and other keys from the class are kept.
- **No inheritance.** NitroUI doesn't cascade text styles, so put `text-*` and `font-*` on the `Text` itself.
- **One corner radius.** NitroUI has a single `cornerRadius` plus a set of masked corners. `rounded-t-lg rounded-bl-lg` rounds three corners by `lg`. Different radii per corner aren't possible.
- **Host elements only.** `ScrollView` and `List` are function components compiled inside NitroUI, so a `className` given to them isn't compiled. Pass `layout={tw('flex-1 p-4').layout}` to them instead.
- **Dynamic classes work.** Classes are compiled at runtime, so `` `bg-${color}-500` `` is fine. There's no source scanning to miss it.
- **No `hover:`, `grid`, `hidden`, `tracking-*`, percentage translations, and so on.** NitroUI has no equivalent prop. In development, NitroWind warns once per unsupported class (see `unknownClasses`).

## Without JSX

```tsx
import { cn, tw, useTw } from 'nitrowind'

const card = tw('p-4 bg-white rounded-xl')
<View layout={card.layout} style={card.style} />

// In a component, useTw re-renders when the color scheme changes:
const title = useTw('text-xl font-bold dark:text-white')
<Text {...title.text}>Hello</Text>
```

`tw` and `useTw` return `{ layout?, style?, text? }`.

## Tokens

Defaults are generated from Tailwind's own `theme.css` (`bun run generate:theme`), with `1rem = 16pt`. Customize them once, before the first render:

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
  unknownClasses: 'throw', // 'warn' (dev default) | 'ignore' (release default) | 'throw'
})
```

Groups under `extend` add to Tailwind's tokens. Groups set directly on `tokens` replace them. Token groups: `spacing`, `colors`, `fontSize`, `fontWeight`, `leading`, `radius`, `shadow`, `insetShadow`, `dropShadow`, `container`, `aspect`, `breakpoints`.

`createNitroWind(config)` returns an independent instance with `resolve(className, { colorScheme, platform, viewport })`, for tools and tests.

## Editor support

Install the Tailwind CSS IntelliSense extension and add a CSS file with `@import "tailwindcss";` so it activates and completes class names in `className`.
