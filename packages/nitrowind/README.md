# NitroWind

Tailwind CSS v4 classes for [NitroUI](https://github.com/margelo/nitro-ui). Write `className="p-4 bg-white rounded-xl"` on NitroUI components, and NitroWind compiles it into the `layout`, `style`, and `Text` props NitroUI renders natively.

## Install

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

## Example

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

## Documentation

Full documentation lives in [`packages/nitrowind/docs`](./docs):

- **Quick starts:** [JSX `className`](./docs/quick-start/jsx.mdx) · [Programmatic `tw()`](./docs/quick-start/programmatic.mdx)
- **Learn:** [Why NitroWind](./docs/learn/why-nitrowind.mdx) · [Classes, tokens, and components](./docs/learn/classes-and-tokens.mdx) · [Themes](./docs/learn/themes.mdx) · [CSS variables](./docs/learn/css-variables.mdx) · [CSS stylesheets](./docs/learn/css-stylesheets.mdx) · [Responsive](./docs/learn/responsive.mdx) · [Theme transitions](./docs/learn/theme-transitions.mdx)
- **Guides:** [Author `global.css` & `nitrowind/plugin`](./docs/guides/author-global-css.mdx) · [Write custom CSS classes](./docs/guides/write-custom-classes.mdx)
- **Reference:** [Core API](./docs/reference/core.mdx) · [CSS & bundler plugin](./docs/reference/css.mdx) · [React API](./docs/reference/react.mdx) · [Tokens & colors](./docs/reference/tokens-and-colors.mdx) · [Types](./docs/reference/types.mdx)
- **Native companion:** [`nitrowind-native`](../nitrowind-native/docs/quick-start.mdx) (optional; adds `motion-reduce:`/`motion-safe:` and animated theme transitions)
