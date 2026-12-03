# Releasing `nitrowind` and `nitrowind-native`

`nitrowind` and `nitrowind-native` are released together with the exact same version. Releases are published to npm from GitHub Actions ([`.github/workflows/release.yml`](../../.github/workflows/release.yml)) using the `NPM_TOKEN` repository secret with provenance attestations (`--provenance`).

Before tagging a release, run the device harness and the manual visual checklist on both platforms.

## One-time CI/CD token setup

1. On **npmjs.com**, open **Access Tokens -> Generate New Token -> Granular Access Token**:
   - **Token name:** e.g. `nitroui-libraries-ci`
   - **Bypass two-factor authentication (2FA):** Enabled *(required for CI publishing)*
   - **Packages and scopes -> Permissions:** `Read and write`
   - **Packages and scopes -> Select packages:** Select **All packages** for the initial `0.1.0` publish (once both packages exist on npm, you can scope a rotated token strictly to `nitrowind` and `nitrowind-native`).
2. Add the token as a GitHub Actions repository secret named `NPM_TOKEN` in `Aris-ngoy/nitroui-libraries`:
   - Via GitHub UI: **Settings -> Secrets and variables -> Actions -> New repository secret** (`NPM_TOKEN`)
   - Or via CLI:

     ```sh
     gh secret set NPM_TOKEN --repo Aris-ngoy/nitroui-libraries
     ```

3. Push the `v0.1.0` tag from `main` (or run **Actions -> Release -> Run workflow** with `dry_run: true` first to verify).

## 1. Bump versions and changelogs

From the repo root, run the locked version-bump script (accepts `patch`, `minor`, `major`, or an explicit semver such as `0.2.0` or `0.2.0-rc.1`):

```sh
bun run release:version <patch|minor|major|X.Y.Z>
```

This updates all five version-locked locations together:

- `packages/nitrowind/package.json` (`version`)
- `packages/nitrowind/src/version.ts` (`VERSION`)
- `packages/nitrowind-native/package.json` (`version` and `peerDependencies.nitrowind`)
- `packages/nitrowind-native/src/index.ts` (`VERSION`)

Then add a `## <version>` section to both `packages/nitrowind/CHANGELOG.md` and `packages/nitrowind-native/CHANGELOG.md`.

In development, `configure({ native })` warns when the two versions differ.

## 2. Verify build, packages, and harness (required)

From the repo root, run lint, build, typecheck, unit tests, codegen drift, docs, and release tarball verification:

```sh
bun run lint
bun run build
bun run typecheck --force
bun run test --force
bun run check:codegen
bun run check:docs
bun run check:release --pack-check
```

`check:release --pack-check` verifies all five version locations match, `LICENSE` files match the repo root, both changelogs have a section for the version, every `exports` path exists, and packed tarballs contain no `workspace:` specifiers.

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

## 4. Publish via GitHub Actions

1. Merge the release PR (version bumps + changelogs) into `main`.
2. *(Optional)* Run the **Release** workflow manually via **Actions -> Release -> Run workflow** with `dry_run: true` to test the full CI verification and `npm publish --dry-run`.
3. Create and push the matching version tag from `main`:

   ```sh
   git checkout main
   git pull --ff-only
   git tag v<version>
   git push origin v<version>
   ```

The `Release` workflow verifies the repo and tag, packs both tarballs with `bun pm pack`, publishes `nitrowind` and `nitrowind-native` to npm using `NPM_TOKEN` with `--provenance` (routing prereleases like `0.2.0-rc.1` to the matching dist-tag instead of `latest`), and creates the GitHub Release from both `CHANGELOG.md` files.
