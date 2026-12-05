# Changelog

## 0.1.1

### Changed

- README: screenshots of classes, themes, responsive variants and theme transitions, shown on the npm package page.

## 0.1.0

### Added

- Tailwind CSS class compilation for NitroUI (`className` to NitroUI layout, style, and text props), including `nitrowind/jsx-runtime` and `nitrowind/jsx-dev-runtime`.
- Named themes and color-scheme variants (`configure`, `setTheme`, `useTheme`, `ScopedTheme`), with `light:` and `dark:` matching by color scheme (Spec #15).
- Runtime CSS variables (`cssVariables`, `updateCSSVariables`, `getCSSVariable`, `useCSSVariable`) and `ScopedVariables` for subtree overrides with nested scope merging (Spec #15).
- Media-query and environment variants: responsive breakpoints, orientation (`portrait:`, `landscape:`), and reduced-motion (`motion-reduce:`, `motion-safe:`) (Spec #15).
- Animated theme transitions via `setTheme(name, { transition })` (`fade`, `circle`, `slide`, `blur`) with optional `configure({ native })` support and instant fallback when no native provider is configured or Reduce Motion is enabled (Spec #15).
- Guides in `docs/` (`themes.md`, `variables.md`, `responsive.md`, `theme-transitions.md`), including platform-native iOS vs. Android `blur` transition behavior (#40).

### Changed

- `<ScopedTheme>` inside `<ScopedVariables>` now matches CSS cascade precedence so an inner theme overrides an outer variable scope (#39).
- `ResolveContext.variables` is now plain data (`Readonly<CSSVariables>`), the merged values of enclosing variable scopes, instead of a lookup function; `CSSVariableLookup` is removed (#32).

### Fixed

- Scoped `var()` aliases referencing global variables (such as `'--brand': 'var(--accent)'`) now update when `updateCSSVariables` changes the referenced variable, and updated `ScopedVariables` values reach children on the same render (#32).
- `updateCSSVariables(..., { theme })` now notifies readers inside a `<ScopedTheme>` subtree even when that theme is not the active root theme (#35).
- Per-step transition safety timeouts prevent slow cold-launch theme switches from cancelling prematurely, and instant switches during an in-flight capture cancel immediately (#31, #36).
