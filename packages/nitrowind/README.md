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

Full documentation lives on the Mintlify site ([`packages/nitrowind/docs`](./docs)):

- **Quick starts:** [JSX `className`](https://nitrowind.mintlify.app/quick-start/jsx) · [Programmatic `tw()`](https://nitrowind.mintlify.app/quick-start/programmatic)
- **Learn:** [Why NitroWind](https://nitrowind.mintlify.app/learn/why-nitrowind) · [Classes, tokens, and components](https://nitrowind.mintlify.app/learn/classes-and-tokens) · [Themes](https://nitrowind.mintlify.app/learn/themes) · [CSS variables](https://nitrowind.mintlify.app/learn/css-variables) · [CSS stylesheets](https://nitrowind.mintlify.app/learn/css-stylesheets) · [Responsive](https://nitrowind.mintlify.app/learn/responsive) · [Theme transitions](https://nitrowind.mintlify.app/learn/theme-transitions)
- **Guides:** [Author `global.css` & `nitrowind/plugin`](https://nitrowind.mintlify.app/guides/author-global-css) · [Write custom CSS classes](https://nitrowind.mintlify.app/guides/write-custom-classes)
- **Reference:** [Core API](https://nitrowind.mintlify.app/reference/core) · [CSS & bundler plugin](https://nitrowind.mintlify.app/reference/css) · [React API](https://nitrowind.mintlify.app/reference/react) · [Tokens & colors](https://nitrowind.mintlify.app/reference/tokens-and-colors) · [Types](https://nitrowind.mintlify.app/reference/types)
- **Native companion:** [`nitrowind-native`](https://nitrowind-native.mintlify.app/quick-start) (optional; adds `motion-reduce:`/`motion-safe:` and animated theme transitions)
