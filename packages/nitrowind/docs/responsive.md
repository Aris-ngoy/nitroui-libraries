# Responsive Variants

Style NitroUI views for different viewport widths and orientations using Tailwind v4 breakpoint variants, orientation variants, and viewport-relative units (`vw`, `vh`, `w-screen`, `h-screen`), and respect the user's reduced-motion setting with `motion-reduce:` and `motion-safe:`. Breakpoints, orientation, and viewport units are measured against the app's **root view**, not the physical screen or device sensors, so iPad split view, Slide Over, and resizable Android windows get the layout for their actual dimensions.

See it live in the example app's [Responsive tab](../../../apps/NitroWindExample/src/screens/ResponsiveScreen.tsx); the reduced-motion demo is in the [Motion tab](../../../apps/NitroWindExample/src/screens/MotionScreen.tsx).

```tsx
import { Text, View } from 'nitro-ui-renderer'

const items = [
  { id: 'a', title: 'Station garden' },
  { id: 'b', title: 'Harbour walk' },
  { id: 'c', title: 'Night market' },
]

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

Defaults are extracted from Tailwind CSS v4 (`--breakpoint-*`) using `1rem = 16pt`, the same conversion NitroWind uses for every `rem` length:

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

> **Differences from CSS and Tailwind:** Tailwind orders breakpoint rules by width in its generated CSS, and NitroWind ranks them the same way, so "the last class wins" doesn't apply across breakpoint classes. `rem` converts at `1rem = 16pt`. All differences are listed in the [README](../README.md#differences-from-css-and-tailwind).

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

## Orientation variants

`portrait:` and `landscape:` are derived from the root view's aspect ratio (the device's own orientation sensor is never read):

- **`portrait:`** matches when `viewport.height >= viewport.width` (a square viewport counts as portrait).
- **`landscape:`** matches when `viewport.width > viewport.height`.
- **No root view:** outside a NitroUI root (such as `tw()` in unit tests), both `portrait:` and `landscape:` evaluate to `false`.
- **Precedence:** orientation variants sit in the base tier alongside scheme, platform, and motion variants (later classes win; breakpoint and theme-name variants take precedence).

```tsx
import { View } from 'nitro-ui-renderer'

<View className="gap-3 portrait:flex-col landscape:flex-row">
  <View className="flex-1 rounded-xl bg-white p-4 dark:bg-zinc-900" />
  <View className="flex-1 rounded-xl bg-white p-4 dark:bg-zinc-900" />
</View>
```

## Reduced-motion variants

> **Native only:** without `nitrowind-native`, `motion-reduce:` never matches and `motion-safe:` always matches. See [Native package](../README.md#native-package).

`motion-reduce:` matches when the user has turned on **Reduce Motion** (iOS) or removed animations (Android), and `motion-safe:` matches otherwise. They follow the setting live, and only elements whose classes use them re-render when it changes.

```tsx
import { Text, View } from 'nitro-ui-renderer'

export function MotionNote() {
  return (
    <View className="rounded-xl bg-emerald-50 p-4 motion-reduce:bg-amber-50">
      <Text className="text-sm text-emerald-900 motion-reduce:text-amber-900">
        Animations are on, unless you've asked your device to reduce motion.
      </Text>
    </View>
  )
}
```

- **Setup.** Install `nitrowind-native` and pass it to `configure({ native: nitroWindNative })`. See the [`nitrowind-native` README](../../nitrowind-native/README.md).
- **Precedence:** motion variants sit in the base tier alongside scheme, platform, and orientation variants (later classes win).
- **Theme transitions.** Under reduced motion, animated `setTheme` calls switch instantly. See [Theme transitions](./theme-transitions.md#what-never-animates).

## Viewport units and screen sizing

Use `vw`, `vh`, and `*-screen` utilities to size views directly against the viewport (the app's root view):

- **`vw` and `vh`:** `1vw` is 1% of the viewport width and `1vh` is 1% of the viewport height. They work in arbitrary lengths (`w-[80vw]`, `h-[50vh]`, `p-[4vw]`) and inside CSS math (`w-[calc(100vw-32px)]`, `text-[clamp(14px,4vw,24px)]`).
- **`*-screen` utilities:**
  - `w-screen`, `min-w-screen`, `max-w-screen` resolve to the viewport's width in points.
  - `h-screen`, `min-h-screen`, `max-h-screen` resolve to the viewport's height in points.
- **No root view:** outside a NitroUI root (such as `tw()` in unit tests without `context.viewport`), viewport-dependent lengths omit their value without warning until a viewport is available. In tests, pass `viewport` in `createNitroWind().resolve(className, { viewport: { width: 390, height: 844 } })`.

```tsx
import { Text, View } from 'nitro-ui-renderer'

export function HeroBanner() {
  return (
    <View className="w-screen min-h-[40vh] items-center justify-center bg-indigo-600 p-[4vw]">
      <View className="w-[calc(100vw-32px)] max-w-md rounded-2xl bg-white p-4 dark:bg-zinc-900">
        <Text className="text-[clamp(16px,4.5vw,24px)] font-bold text-zinc-900 dark:text-white">
          Full-viewport hero
        </Text>
      </View>
    </View>
  )
}
```

## Viewport measurement and re-rendering

- NitroWind reads the root view's frame and attaches NitroUI's root-view size listener lazily on the first viewport subscription or `tw()` call that uses a breakpoint, orientation, `vw`/`vh`, or `*-screen` class.
- **No root view:** outside a NitroUI root (such as `tw()` in unit tests), every viewport variant evaluates to `false`, and viewport-relative lengths omit their value.
- **Bucketed vs. exact re-renders:** for breakpoint and orientation variants, each element's cache signature records only its **breakpoint bucket** (how many of its tested widths the viewport currently reaches) and, if it tests orientation, a single **orientation boolean** (`portrait` vs `landscape`), so resizing within the same bucket does not re-render it. Elements using `vw`/`vh` or `*-screen` (`dependencies(className).viewport === true`) record the viewport dimensions and re-render whenever the viewport size changes.
