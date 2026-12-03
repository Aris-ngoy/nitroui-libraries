# Themes

Register named themes in `configure`, switch them at runtime with `setTheme`, and style views with scheme (`dark:`/`light:`) and theme-name (`<name>:`) variants.

See the working showcase in the example app's **Themes** tab: [`ThemesScreen.tsx`](../../../apps/NitroWindExample/src/screens/ThemesScreen.tsx) and [`theme.ts`](../../../apps/NitroWindExample/src/theme.ts).

> **Native only:** animating a theme change (`setTheme(name, { transition })`) needs `nitrowind-native`; everything else on this page works without it. See [Native package](../README.md#native-package).

## Quick example

```tsx
import { Text, View } from 'nitro-ui-renderer'
import { configure, setTheme, useTheme } from 'nitrowind'

declare module 'nitrowind' {
  interface NitroWindThemes {
    premium: true
    ocean: true
  }
}

configure({
  themes: {
    premium: { colorScheme: 'dark' },
    ocean: { colorScheme: 'light' },
  },
})

export function ThemeCard() {
  const { theme, colorScheme, preference } = useTheme()

  return (
    <View className="gap-2 rounded-2xl bg-white p-4 dark:bg-zinc-900 premium:border-amber-500/40 ocean:bg-teal-50">
      <Text className="text-lg font-bold text-zinc-900 dark:text-white">
        {theme} ({colorScheme})
      </Text>
      <Text className="text-sm text-zinc-500 dark:text-zinc-400">
        Preference: {preference}
      </Text>
    </View>
  )
}

// Switch anywhere in your app, for example from a button's handler:
const choosePremium = () => void setTheme('premium')
const followDevice = () => void setTheme('system')
```

## Registering themes

Call `configure` once before your first render:

```ts
import { configure } from 'nitrowind'

configure({
  themes: {
    premium: { colorScheme: 'dark' },
    ocean: { colorScheme: 'light' },
  },
  initialTheme: 'system', // optional: 'system' (default) or any registered theme name
})
```

- `light` (`{ colorScheme: 'light' }`) and `dark` (`{ colorScheme: 'dark' }`) are built in.
- Every theme declares a `colorScheme` (`'light' | 'dark'`) so NitroUI and the OS match native chrome (status bar, keyboard, system controls) to the theme.
- `initialTheme` lets you restore a preference you persisted yourself before the first render. If it is a named theme, NitroWind syncs the native color scheme immediately.
- **Reserved names are rejected at registration.** Theme names cannot clash with variants or reserved names (`system`, `ios`, `android`, `sm`, `md`, `lg`, `xl`, `2xl`, `portrait`, `landscape`, `motion-reduce`, `motion-safe`, or names starting with `min-` / `max-`).

## Switching and reading the active theme

| API | Description |
| --- | --- |
| `setTheme(preference, options?)` | Switches to a registered theme name or `'system'`. Updates the store immediately, calls `Appearance.setColorScheme` with the theme's color scheme (or `'auto'` for `'system'`), and returns `Promise<void>`. Throws if `preference` is not registered. `options` can animate the change: see [Theme transitions](./theme-transitions.md). |
| `getTheme()` | Returns `{ theme, colorScheme, preference }` synchronously. |
| `useTheme()` | React hook that returns `{ theme, colorScheme, preference }` and re-renders only when it changes. |
| `subscribeTheme(listener)` | Calls `listener(state)` whenever `{ theme, colorScheme, preference }` changes. Returns an unsubscribe function. Useful for persisting the user's preference. |

### `system` vs. an explicit theme

- Under `'system'`, `theme` resolves to `'light'` or `'dark'` by following what NitroUI reports for the device appearance. OS appearance changes update the store and re-render subscribed views.
- Under an explicit theme (such as `'premium'`, `'ocean'`, `'light'`, or `'dark'`), OS appearance changes are ignored so the user's choice sticks.
- NitroWind does not persist the preference for you. Use `subscribeTheme` to save `state.preference` and pass it back via `configure({ initialTheme })` on startup.

## Scheme matching and precedence

1. **`dark:` and `light:` match by color scheme.** Because `premium` declares `colorScheme: 'dark'`, every `dark:` class applies when `premium` is active. Similarly, `light:` applies in both `light` and `ocean`. You don't have to restyle your whole app to add a new brand theme.
2. **`<name>:` matches by theme name and always beats scheme variants.** A class with a theme-name variant (tier 2) overrides breakpoint classes (tier 1) and unconditional and scheme classes (tier 0) regardless of where it appears in the class string:
   ```tsx
   import { View } from 'nitro-ui-renderer'

   // In the `premium` theme (colorScheme: 'dark'), bg-amber-500 wins even though dark: comes later:
   <View className="premium:bg-amber-500 bg-white dark:bg-zinc-900" />
   ```
   This keeps `cn(base, overrides)` predictable regardless of class assembly order.
3. **Last class wins among equals.** Within the same tier, later classes override earlier ones (`premium:p-2 premium:p-4` resolves to `p-4`).
4. **Variants stack.** Combine theme-name and platform variants freely, e.g. `ios:premium:bg-amber-500`.

> **Differences from CSS and Tailwind:** In Tailwind CSS, `dark:` is a media query, custom theme variants follow plain stylesheet cascade order, and there's no built-in `light:`. In NitroWind, `dark:`/`light:` match the active theme's declared `colorScheme`, and `<name>:` variants sit in a higher precedence tier (see [ADR 0001](./adr/0001-scheme-variants-match-by-color-scheme.md)). All differences are listed in the [README](../README.md#differences-from-css-and-tailwind).

## Scoped themes

Wrap any subtree in `<ScopedTheme theme="premium">` to render that section in another registered theme while the rest of the app and the native color scheme stay unchanged:

```tsx
import { Text, View } from 'nitro-ui-renderer'
import { ScopedTheme } from 'nitrowind'

export function PromoBanner() {
  return (
    <ScopedTheme theme="premium">
      <View className="rounded-2xl bg-white p-4 dark:bg-zinc-900 premium:border-amber-500/50">
        <Text className="font-semibold text-zinc-900 dark:text-white">
          Always rendered in Premium
        </Text>
      </View>
    </ScopedTheme>
  )
}
```

- Inside the scope, `<name>:` matches the scoped theme and `dark:`/`light:` match that theme's declared `colorScheme`.
- `ScopedTheme` takes a registered theme name (`'light'`, `'dark'`, or a custom theme). Passing `'system'` or an unregistered name is rejected at both compile time and runtime.
- `useTw` respects the nearest `ScopedTheme`; `tw()` reads the global store and does not see React scopes.
- Nested `<ScopedTheme>` components override outer ones without affecting siblings or native chrome.
- When combined with `<ScopedVariables>`, CSS-cascade precedence applies ("closest override wins"): an inner `<ScopedTheme>` overrides outer scoped variables for keys the theme declares, while variables the theme does not declare inherit from outer `<ScopedVariables>`. See [Variable scopes](./variables.md#variable-scopes).

## TypeScript typing

Augment `interface NitroWindThemes` via module declaration merging so `setTheme`, `getTheme`, `useTheme`, and `initialTheme` type-check your custom theme names:

```ts
declare module 'nitrowind' {
  interface NitroWindThemes {
    premium: true
    ocean: true
  }
}
```

With this declaration, `ThemeName` becomes `'light' | 'dark' | 'premium' | 'ocean'` and `ThemePreference` adds `'system'`. Passing an unregistered name to `setTheme` is both a TypeScript compile error and a runtime error.
