# Contributing to NitroUI Libraries

Thank you for your interest in contributing to `nitroui-libraries`!

## Repository Layout

- `packages/nitrowind` — Tailwind CSS classes for NitroUI.
- `packages/nitrowind-native` — Optional native companion (reduced-motion variants and animated theme transitions).
- `apps/NitroWindExample` — Example NitroUI app and device test harness (`*.harness.tsx`).
- `apps/docs` — Unified Mintlify documentation site assembled from `packages/*/docs/`.

## Development Setup

Prerequisites:

- [Bun](https://bun.sh/) `1.4.5` or newer
- For running the example app or native changes: Xcode 27 (Apple Silicon) for iOS and Android SDK / NDK for Android

Install dependencies:

```sh
bun install
```

Common commands from the repository root:

```sh
bun run build          # Build all packages
bun run lint           # Run Biome lint & format checks
bun run lint:fix       # Auto-fix Biome issues
bun run typecheck      # Typecheck all workspaces
bun run test           # Run unit tests
bun run check:codegen  # Verify Nitrogen codegen is up to date
bun run check:docs     # Verify docs sync, examples, links, and coverage
```

If you edit documentation inside `packages/<pkg>/docs/`, sync the unified site before committing:

```sh
bun run docs:sync
```

If you change `packages/nitrowind-native` or runtime UI behavior, also verify on a simulator/emulator:

```sh
cd apps/NitroWindExample
bun run nitro-ui test --platform ios
bun run nitro-ui test --platform android
```

## Pull Request Workflow

1. Fork the repository and create a branch from `main`.
2. Make focused changes with tests and documentation updates where applicable.
3. Run the local checks above (`lint`, `typecheck`, `test`, `check:codegen`, `check:docs`).
4. Keep your branch up to date with `main` by rebasing before merge:
   ```sh
   git fetch origin
   git rebase origin/main
   ```
5. Open a pull request against `main` using a concise [Conventional Commits](https://www.conventionalcommits.org/) title (for example, `feat(nitrowind): support arbitrary spacing values` or `fix(nitrowind-native): handle Android Activity recreation`).
   - All pull requests are **squash-merged** into `main`, and the **PR title becomes the commit message** on `main`.
   - `main` requires a linear history, an up-to-date branch, passing CI checks (`Typecheck, Test, Codegen & Docs`), resolved review conversations, and code owner approval.

## Questions, Bugs, and Ideas

- **Questions or ideas**: Start a thread in [GitHub Discussions](https://github.com/Aris-ngoy/nitroui-libraries/discussions).
- **Bug reports and feature requests**: Open an [Issue](https://github.com/Aris-ngoy/nitroui-libraries/issues/new/choose) using the appropriate template.
- **Security vulnerabilities**: See [SECURITY.md](SECURITY.md) — please do not open a public issue.

## Code of Conduct

Participation in this project is governed by the [Code of Conduct](CODE_OF_CONDUCT.md).
