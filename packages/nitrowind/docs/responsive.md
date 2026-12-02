# Responsive Variants

Style NitroUI views for different viewport widths using Tailwind v4 breakpoint variants. Breakpoints are measured against the app's **root view**, not the physical screen, so iPad split view, Slide Over, and resizable Android windows get the layout for their actual width.

See it live in the example app's [Responsive tab](../../../apps/NitroWindExample/src/screens/ResponsiveScreen.tsx).

```tsx
import { Text, View } from 'nitro-ui-renderer'

export function AdaptiveGrid() {
  return (
    <View className="flex-row flex-wrap -m-1.5">
      {items.map((item) => (
        <View key={item.id} className="w-full sm:w-1/2 md:w-1/3 lg:w-1/4 p-1.5">
          <View className="rounded-xl bg-white p-4 dark:bg-zinc-900 max-md:p-3">
            <Text className="text-base font-semibold text-zinc-900 dark:text-white">{item.title}</Text>
          </View>
        </View>
      ))}
    </View>
  )
}
```

## Default breakpoints

Defaults are extracted from Tailwind CSS v4 (`--breakpoint-*`) using `1rem = 16pt`:

| Variant | Minimum width | Max variant (`width < bp`) |
| --- | --- | --- |
| `sm:` | `40rem` (`640pt`) | `max-sm:` |
| `md:` | `48rem` (`768pt`) | `max-md:` |
| `lg:` | `64rem` (`1024pt`) | `max-lg:` |
| `xl:` | `80rem` (`1280pt`) | `max-xl:` |
| `2xl:` | `96rem` (`1536pt`) | `max-2xl:` |

`min-<name>:` (for example `min-md:`) is also accepted as an alias for `<name>:`.

## Variant forms

- **Minimum width (`sm:`…`2xl:`):** matches when `viewport.width >= bp`.
- **Maximum width (`max-sm:`…`max-2xl:`):** matches when `viewport.width < bp`. The comparison is strict `<`, so `md:` and `max-md:` never overlap.
- **Arbitrary widths (`min-[v]:`, `max-[v]:`):** accept `rem`, `px`, `pt`, or bare points (e.g. `min-[30rem]:p-4`, `max-[600px]:p-2`).
- **Stacked ranges:** combine variants with AND, such as `md:max-xl:p-6` (`768pt <= width < 1280pt`) or `dark:sm:bg-zinc-900`.
- **Unknown variants:** an unrecognized variant (such as `tablet:` when not configured) warns once in development and never matches.

## Precedence ranking

Unlike plain utilities where the last class wins, breakpoint classes are ranked so responsive overrides work regardless of class order (for example when composed with `cn()`):

1. **Any breakpoint class beats an unconditional class** (`sm:p-8 p-2` gives `p-8` at `>= 640pt`).
2. **A larger `min` beats a smaller `min`** (`lg:p-8 sm:p-4 md:p-6` gives `lg:p-8` at `>= 1024pt`).
3. **A smaller `max` beats a larger `max`** (`max-sm:p-2 max-lg:p-6` gives `max-sm:p-2` below `640pt`).
4. **Arbitrary values rank by their value in points** alongside named breakpoints (`min-[700px]:` ranks between `sm:` and `md:`).
5. **Equal ranks fall back to class order** (last class wins). Theme-name variants still take precedence over breakpoint variants.

## Customizing breakpoints

Breakpoints are design tokens configured once before the first render. Values accept `rem`, `px`, `pt`, or a number of points. Use `'initial'` to remove a default breakpoint:

```ts
import { configure } from 'nitrowind'

configure({
  tokens: {
    extend: {
      breakpoints: {
        xs: '30rem', // 480pt -> xs: and max-xs:
        tablet: '700px', // 700pt -> tablet: and max-tablet:
        '2xl': 'initial', // removes 2xl: and max-2xl:
      },
    },
  },
})
```

Setting `tokens.breakpoints` directly (outside `extend`) replaces Tailwind's default breakpoints.

## Viewport measurement and re-rendering

- NitroWind reads the root view's frame and attaches NitroUI's root-view size listener lazily on the first viewport subscription or `tw()` call that uses a breakpoint variant.
- **No root view:** outside a NitroUI root (such as `tw()` in unit tests), every viewport variant evaluates to `false`.
- **Bucketed re-renders:** each element's cache signature records only its **breakpoint bucket** (how many of its tested widths the viewport currently reaches). Resizing within the same bucket does not re-render the element.
