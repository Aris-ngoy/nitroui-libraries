# NitroUI libraries

A Turborepo of libraries for [NitroUI](https://github.com/margelo/nitro-ui), using Bun workspaces.

| Package | Description |
| --- | --- |
| [`nitrowind`](packages/nitrowind) | Tailwind CSS classes for NitroUI. `className` compiles to NitroUI `layout`, `style` and `Text` props. |

| App | Description |
| --- | --- |
| [`NitroWindExample`](apps/NitroWindExample) | A NitroUI app (from `create-nitro-ui`) styled entirely with NitroWind. |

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

Packages live in `packages/*`, apps in `apps/*`. Bun has no nested workspaces, so an app's native `Modules/*` are listed in the root `workspaces` as `apps/*/Modules/*`. Shared compiler options are in `tsconfig.base.json` and task wiring in `turbo.json`.
