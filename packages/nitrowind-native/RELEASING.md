# Releasing nitrowind-native

`nitrowind` and `nitrowind-native` are released together, with the same version. Before each release, run the device harness and then the manual visual checklist on both platforms. Neither runs in CI.

## 1. Bump versions and changelogs

Set the same version in:

- `packages/nitrowind/package.json` and `packages/nitrowind/src/version.ts`;
- `packages/nitrowind-native/package.json`, its `peerDependencies.nitrowind`, and `VERSION` in `packages/nitrowind-native/src/index.ts`.

Update `packages/nitrowind/CHANGELOG.md` and `packages/nitrowind-native/CHANGELOG.md` for the release.

In development, `configure({ native })` warns when the two versions differ.

## 2. Verify build, packages, and harness (required)

From the repo root, run typecheck, unit tests, codegen drift check, and build:

```sh
bun run typecheck --force
bun run test --force
bun run check:codegen
bun run build
```

Verify tarball contents for both packages before publishing:

```sh
(cd packages/nitrowind && bun pm pack --dry-run)
(cd packages/nitrowind-native && bun pm pack --dry-run)
```

Then run the device harness in `apps/NitroWindExample` on both platforms:

```sh
cd apps/NitroWindExample
bun run nitro-ui test --platform ios
bun run nitro-ui test --platform android
```

Both platforms must pass. The harness checks the cover contract (it appears, leaves and resolves the promise for every style; a second `setTheme` wins; `transition: false` removes it), Android slide touch blocking, Android Activity recreation and capture survival (`nitrowind-native/testing`), and the reduce-motion signal.

## 3. Check visual quality by hand

The harness can't judge how a transition looks. Run the example app on an **iPhone simulator** and a **Pixel emulator**, open the **Motion** tab, and check each item on both.

- [ ] **No flash.** Switching between a light and a dark theme never shows a blank, white or black frame, including on Android, where the switch recreates the Activity.
- [ ] **Status-bar hold.** The status bar keeps its old style until the animation is halfway, so its icons don't change ahead of the screen.
- [ ] **Fade** is smooth.
- [ ] **Circle** is smooth and grows from the tapped button (try each button under "Reveal from the tapped button").
- [ ] **Slide** is smooth, both **Left** and **Right**.
- [ ] **Blur** is smooth. On Android before API 31 it fades instead.

Android slide and blur reached the right end state in the spike, but their smoothness has never been judged, because the emulator was short of CPU. Give them extra attention.
