# Scheme variants match by color scheme; theme-name variants win

Every theme declares a color scheme. `dark:` and `light:` match that color scheme, not the theme's name, so a registered dark theme such as `premium` applies every `dark:` class without restyling the app. A `<name>:` variant (`premium:`) matches only that theme. When it and a scheme variant both set the same property, the theme-name variant wins, wherever it appears in the class string; among equally specific classes, the last one still wins. Without that precedence, the result of `cn(base, overrides)` would depend on how a class string happened to be assembled.

## Considered Options

- **`dark:` matches only the theme named `dark`** (the reference NitroWind for React Native). It's simple and predictable, but every extra theme has to restyle each element with its own variant, or it falls back to the light styles under a dark native chrome.
- **Plain "last class wins" for theme-name variants too.** This keeps one rule, but `premium:` silently loses to a `dark:` class that a component appends later.

## Consequences

This differs from Tailwind, where `dark:` is a media query and theme names are custom variants with plain CSS cascade order. Docs must call out both the scheme matching and the precedence rule. See [Theme model and public API](https://github.com/Aris-ngoy/nitroui-libraries/issues/4).
