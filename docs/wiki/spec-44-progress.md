# Spec #44 progress

Spec: [#44](https://github.com/Aris-ngoy/nitroui-libraries/issues/44) (*NitroWind Ergonomics & Styling Gaps*).

## 2026-12-03, decisions
- **Utility conflicts & `cn()`:** Fix shorthand-after-longhand conflicts in the resolver (`packages/nitrowind/src/utilities.ts`) so `className`, `tw()`, `useTw()`, and cross-variant overrides all behave consistently, and add conflict-aware deduplication to `cn()`.
- **NitroUI function components:** Transparently intercept `ScrollView`, `List`, `TextInput`, and `MaskedView` in `nitrowind/jsx-runtime`, add `List` `contentPaddingClassName` (mapped to `EdgeInsets`), and export `withNitroWind(Component, propMapping?)`.
- **Interactive state variants (`active:`, `focus:`, `disabled:`):** Deferred until `nitro-ui-renderer` ships native focus-change listeners on `TextInput` and a press-down/up primitive or `Pressable` component.
- **CSS math, viewport units & namespaces:** Include same-unit `calc()`/`min()`/`max()`/`clamp()` with `var()` expansion (rejecting mixed `% ± pt`), `vw`/`vh` + `*-screen` utilities, and missing `drop-shadow-[...]`/`--drop-shadow-*`, `--spacing-*`, and `--inset-shadow-*` namespaces.

## 2026-12-03, implementation and merges
- **#45** (`ticket/45-utility-conflicts-and-cn`, `bf778e0`, merged into local `main` as `7081100`): cleared overridden sub-keys in `utilities.ts` for padding/margin, gap, flex, scale, solid-after-gradient `bg-*`, and `text-<size>`-after-`leading-*`; upgraded `cn()` with conflict-aware deduplication; 213/213 tests passed.
- **#46** (`ticket/46-function-components-with-nitrowind`, `b1b663c`, merged into local `main` as `3b944cb`): added reference-based component registry in `transform.ts` populated in `environment.ts` for `ScrollView`, `List`, `TextInput`, and `MaskedView`; added `extractEdgeInsets` + `List` `contentPaddingClassName`; exported `withNitroWind(Component, propMapping?)`; 224/224 tests passed.
- **#47** (`ticket/47-css-math-viewport-units-namespaces`, `daf1f63`, merged into local `main` as `318748b`): added `packages/nitrowind/src/math.ts` (`calc`/`min`/`max`/`clamp` with `var()`), `vw`/`vh` + `*-screen` with `ClassDependencies.viewport` reactivity, and `--spacing-*`, `--inset-shadow-*`, and `drop-shadow-[...]`/`drop-shadow-(--x)`/`--drop-shadow-*`; 240/240 tests passed.
- **#48** (`ticket/48-spec-44-docs`, `e72a966`, merged into local `main` as `bef9c4d`): updated `packages/nitrowind/README.md`, `docs/variables.md`, and `docs/responsive.md` for all Spec #44 features.
- **Verification on merged `main` (`bef9c4d`):** `bun run typecheck --force` passed 5/5, `bun run test --force` passed 240/240 across 10 files (1094 expect() calls), `bun run check:codegen` clean, `bun run check:docs` clean (6 files, 24 TS/TSX blocks typechecked, 1 skipped, 47 class examples resolved). Not pushed; `#44`–`#48` stay open pending user sign-off.
- **Pushed and closed on 2026-12-03:** with user approval, `main` was pushed to `origin/main` and `#44`, `#45` (`7081100`), `#46` (`3b944cb`), `#47` (`318748b`), and `#48` (`bef9c4d`) were closed.

Related: [Integration branch](decision-integration-branch.md), [Spec #15 progress](spec-15-progress.md).
