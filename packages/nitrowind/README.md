# NitroWind

Tailwind CSS v4 classes for [NitroUI](https://github.com/margelo/nitro-ui). Write `className="p-4 bg-white rounded-xl"` on NitroUI components, and NitroWind compiles it into the `layout`, `style`, and `Text` props NitroUI renders natively.

<p align="center">
  <img src="https://raw.githubusercontent.com/Aris-ngoy/nitroui-libraries/main/packages/nitrowind/docs/images/basics.png" alt="NitroWind classes on NitroUI components" width="200" />
  <img src="https://raw.githubusercontent.com/Aris-ngoy/nitroui-libraries/main/packages/nitrowind/docs/images/themes.png" alt="Named themes and light/dark variants" width="200" />
  <img src="https://raw.githubusercontent.com/Aris-ngoy/nitroui-libraries/main/packages/nitrowind/docs/images/responsive.png" alt="Responsive breakpoint variants" width="200" />
  <img src="https://raw.githubusercontent.com/Aris-ngoy/nitroui-libraries/main/packages/nitrowind/docs/images/theme-transitions.gif" alt="Animated theme transitions" width="200" />
</p>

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

Full documentation lives in [`packages/nitrowind/docs`](https://github.com/Aris-ngoy/nitroui-libraries/tree/main/packages/nitrowind/docs):

- **Quick starts:** [JSX `className`](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitrowind/docs/quick-start/jsx.mdx) · [Programmatic `tw()`](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitrowind/docs/quick-start/programmatic.mdx)
- **Learn:** [Why NitroWind](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitrowind/docs/learn/why-nitrowind.mdx) · [Classes, tokens, and components](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitrowind/docs/learn/classes-and-tokens.mdx) · [Themes](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitrowind/docs/learn/themes.mdx) · [CSS variables](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitrowind/docs/learn/css-variables.mdx) · [CSS stylesheets](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitrowind/docs/learn/css-stylesheets.mdx) · [Responsive](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitrowind/docs/learn/responsive.mdx) · [Theme transitions](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitrowind/docs/learn/theme-transitions.mdx)
- **Guides:** [Author `global.css` & `nitrowind/plugin`](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitrowind/docs/guides/author-global-css.mdx) · [Write custom CSS classes](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitrowind/docs/guides/write-custom-classes.mdx)
- **Reference:** [Core API](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitrowind/docs/reference/core.mdx) · [CSS & bundler plugin](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitrowind/docs/reference/css.mdx) · [React API](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitrowind/docs/reference/react.mdx) · [Tokens & colors](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitrowind/docs/reference/tokens-and-colors.mdx) · [Types](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitrowind/docs/reference/types.mdx)
- **Native companion:** [`nitrowind-native`](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitrowind-native/docs/quick-start.mdx) (optional; adds `motion-reduce:`/`motion-safe:` and animated theme transitions)
