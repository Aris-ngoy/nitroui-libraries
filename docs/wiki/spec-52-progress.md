# Spec #52 progress

Spec: [#52](https://github.com/Aris-ngoy/nitroui-libraries/issues/52) (*NitroWind CSS Parser, Theming & Bundler Plugin*).

## 2026-12-03, implementation and merges

All four tickets (`#53`–`#56`) plus a two-axis code review fix pass were implemented in isolated worktrees and merged into local `main` (starting from `Aris-ngoy/nitroui-libraries@4b04acd`):

- **#53** (`ticket/53-css-parser-theming`, `4839b07`, merged into local `main` as `70d0888`): zero-dependency Hermes-compatible CSS tokenizer, recursive-descent AST parser, and compiler in `packages/nitrowind/src/css/` (`parseCSS`, `CSSParseError`, `NitroWindCSSConfig`), `@import` presets (`tailwindcss`, `nitrowind`, `uniwind`) + recursive `resolveImport` with cycle detection, `@theme` / `@theme inline` / `initial` resets, `Tokens.spacingScale` (`--spacing-*`), `@layer theme` / `:root` / `@variant` themes with `color-scheme` validation and variable parity diagnostics, and `configure({ css })` / `createNitroWind({ css })` with JS-over-CSS precedence; 268/268 tests passed.
- **#55** (`ticket/55-bundler-plugin`, `84f268f`, merged into local `main` as `d534299`): `nitrowind/plugin` subpath export (`packages/nitrowind/src/plugin.ts`) implementing `BundlerPluginFactory` from `margelo/nitro-ui#927`, recursive relative `@import` watch tracking via `this.addWatchFile`, build-time `parseCSS` output (`moduleType: 'js'`), warning/error forwarding, isolated `tsconfig.build.plugin.json` (`types: ["node"]`) preserving `"types": []` for Hermes runtime code, `packages/nitrowind/css.d.ts` (`nitrowind/css`) for wildcard `*.css` typing, and idempotent `nitrowind.d.ts` generation (verified with real `tsc --noEmit`); 282/282 tests passed.
- **#54** (`ticket/54-css-custom-classes`, `e164799`, merged into local `main` as `0c59b8d`): custom CSS classes (`.class`, `@layer components`, `@layer utilities`, `@utility`), source-ordered `@apply` (with variants and cycle detection), 1:1 NitroUI raw CSS declarations (`packages/nitrowind/src/css/declarations.ts`), nested `@variant` blocks, `ClassDependencies` tracking, and component-vs-utility rank in both the resolver and `cn()`; 297/297 tests passed. Note: `flex-basis` emits an `unsupported-declaration` warning because `nitro-ui-renderer`'s `LayoutStyleProps` has no `flexBasis`.
- **#56** (`ticket/56-css-docs-and-example`, `16b8b78`, merged into local `main` as `6f1663e`): added 4 Mintlify pages (`learn/css-stylesheets.mdx`, `guides/author-global-css.mdx`, `guides/write-custom-classes.mdx`, `reference/css.mdx`), updated `reference/types.mdx`, `reference/core.mdx`, `docs.json`, `README.md`, and synced `apps/docs/`. Added `apps/NitroWindExample/src/global.css` and updated `src/theme.ts` / `src/index.tsx` / `nitrowind.harness.tsx` to use `configure({ css })` (with `test/example-css.test.ts` guarding byte-for-byte sync and verified `nitro-ui bundle --platform ios` on `nitro-ui-cli@0.2.1`, which predates `margelo/nitro-ui#927`); 301/301 tests passed.
- **Review fix pass** (`ticket/52-review-fixes`, `b4d45de`, merged into local `main` as `4be7ff2`): fixed `@theme inline` length-based `--leading-*` bug (`TokenLineHeight = number | { points: number } | string` so `20px` resolves to `{ points: 20 }` instead of a `20×` multiplier), fixed 3 glossary violations (`custom property` / `theme variable` → `CSS variable`), deduplicated ratio/shadow helpers into `src/css/values.ts`, and bundled `expandCustomClassEntries`'s 9 parameters into `CustomClassExpandContext`; 302/302 tests passed.

## 2026-12-03, verification on merged `main` (`4be7ff2`)

- `bun run check:docs`: passed (29 files, 94 exports covered, 131 TS/TSX blocks typechecked, 2 skipped, 63 class examples resolved, 3 Mintlify sites verified).
- `bun run lint`: passed (96 files checked, 0 issues).
- `bun run typecheck --force`: passed (5/5 turbo tasks).
- `bun run test --force`: passed (302 pass, 0 fail, 1492 `expect()` calls across 14 files).
- `bun run check:codegen`: passed (`packages/nitrowind-native/nitrogen` up to date).
- **Pushed and closed on 2026-12-03:** after refreshing `bun.lock` for `apps/docs` (`@nitroui/docs`), `main` was pushed to `origin/main` and `#52`, `#53` (`70d0888`), `#54` (`0c59b8d`), `#55` (`d534299`), and `#56` (`6f1663e`) were closed (including review fixes `4be7ff2`).

## Open questions / follow-ups (as of 2026-12-03)

- **Component rank vs ADR-0001**: As of `4be7ff2`, `compareClassPrecedence` evaluates `rank` (component `0` < utility `1`, per Spec #52 §5 CSS cascade layers) before `tier` (ADR-0001 theme-name vs scheme variant). Confirm whether to keep cascade-layer dominance and record an ADR note.
- **`NitroWindExample` bundler plugin migration**: Once `nitro-ui-cli` publishes a release containing `margelo/nitro-ui#927`, replace the `globalCSS` mirror in `apps/NitroWindExample/src/theme.ts` with `"bundler": { "plugins": ["nitrowind/plugin"] }` in `app.json` and `import css from './global.css'`.

Related: [Integration branch](decision-integration-branch.md), [Retro: Spec #52](retro-2026-12-03-spec-52.md), [Subagent worktree base](problem-subagent-worktree-base.md).
