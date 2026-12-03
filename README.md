# NitroUI libraries

A Turborepo of libraries for [NitroUI](https://github.com/margelo/nitro-ui), using Bun workspaces.

| Package | Description |
| --- | --- |
| [`nitrowind`](packages/nitrowind) | Tailwind CSS classes for NitroUI. `className` compiles to NitroUI `layout`, `style` and `Text` props. |
| [`nitrowind-native`](packages/nitrowind-native) | Optional native companion for `nitrowind`: reduced-motion variants and animated theme changes. |
| [`nitro-ui-background-downloader`](packages/nitro-ui-background-downloader) | Background file downloader for NitroUI with pause, resume, progress events, and relaunch reattachment on iOS and Android. |

| App | Description |
| --- | --- |
| [`NitroWindExample`](apps/NitroWindExample) | A NitroUI app (from `create-nitro-ui`) styled entirely with NitroWind. |
| [`docs`](apps/docs) | Unified Mintlify documentation site assembled from all `packages/*/docs/`. |

## Documentation

Each package owns its standalone Mintlify site under `packages/<pkg>/docs/`, and `apps/docs/` assembles all packages into one Mintlify site:

```sh
bun run docs:sync                # Assemble apps/docs/ from packages/*/docs/
bun run check:docs               # Run sync drift, examples, coverage, cross-link, link, and redirect checks
bun run docs:dev                 # Preview the all-packages site locally with Mintlify
bun run docs:dev:nitrowind       # Preview NitroWind standalone docs
bun run docs:dev:nitrowind-native # Preview NitroWind Native standalone docs
```

## Develop

```sh
bun install
bun run build      # turbo run build
bun run test       # turbo run test
bun run typecheck  # turbo run typecheck
```

Requires Bun 1.4 or newer (NitroUI's CLI uses `Bun.JSONC`). To run the example on iOS (Xcode 27, Apple Silicon):

```sh
cd apps/NitroWindExample
bun run start   # press i
```

The device harness runs the example app's `*.harness.tsx` tests on a simulator or emulator. It isn't in CI, and it's required before a release:

```sh
cd apps/NitroWindExample
bun run nitro-ui test --platform ios      # or --platform android
```

Before releasing `nitrowind` and `nitrowind-native`, follow [`packages/nitrowind-native/RELEASING.md`](packages/nitrowind-native/RELEASING.md): the harness run on both platforms and the manual visual checklist.

Packages live in `packages/*`, apps in `apps/*`. Bun has no nested workspaces, so an app's native `Modules/*` are listed in the root `workspaces` as `apps/*/Modules/*`. Shared compiler options are in `tsconfig.base.json` and task wiring in `turbo.json`.
