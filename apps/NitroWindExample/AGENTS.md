# NitroUI app

Before working on this app, run `bun run nitro-ui upgrade --json` to check whether an SDK upgrade needs native project changes. When migrations are pending, read the skill and guides returned by that command. Apply them within the user's requested scope, or report the pending work. Do not mark migrations complete until their native changes have been validated.

Use the [nitro-ui skill](.agents/skills/nitro-ui/SKILL.md) to find and read the SDK package documentation relevant to the task.

Use [nitro-ui-migrate-react-native](.agents/skills/nitro-ui-migrate-react-native/SKILL.md) when porting an existing React Native or Expo app from source.

Use [nitro-ui-performance](.agents/skills/nitro-ui-performance/SKILL.md) when adding remote images, reviewing a feature for performance, or profiling the app.

`ios/` and `android/` are permanent, user-owned native projects. Native app settings and delegate customizations belong in those projects. Local Nitro modules live in `Modules/`, with their specs, Swift and Kotlin implementations, and native build manifests. `.nitro/` contains disposable build metadata and links to those sources. Run `bun run nitro-ui prepare` after changing module configuration or specs; do not edit generated files in `.nitro/`.

When NitroUI seems to be missing a feature, prop, or API, start with [nitro-ui-missing-api](.agents/skills/nitro-ui-missing-api/SKILL.md). For app-specific native functionality, use [nitro-ui-native-code](.agents/skills/nitro-ui-native-code/SKILL.md) to create or extend an app-local module or native view. The CLI scaffolds modules with `bun run nitro-ui module FeatureName`.

## Running the app from a git worktree

The main checkout's dev server usually holds port 8081, so a worktree runs its own server on another port. `NITRO_DEV_SERVER_URL` sets that port for both the server and the CLI, which then passes it to the app as `NitroUIDevServerURL`. Run these from `apps/NitroWindExample`, with the same URL on every command:

0. Android only: run `scripts/adb-check.sh <serial>` from the worktree root. It probes `adb shell` with a 10 s limit and reconnects a hung device, which otherwise stalls every `adb` command.
1. At the worktree root, run `bun install`, then `bun run build`. Do this before anything else, including reading code: a fresh worktree has no `node_modules`, so `typecheck`, `lint` and `check:docs` fail, and upstream sources such as `node_modules/nitro-ui-renderer` aren't there to read. The bundler resolves `nitrowind` to its `dist/`, which a fresh worktree lacks; without it the Xcode "Bundle JavaScript" phase fails with `Could not resolve 'nitrowind'`.
2. Check that `lsof -iTCP:8082 -sTCP:LISTEN` prints nothing; otherwise pick another free port.
3. Start the server as a background task with a 2-hour timeout (7200000 ms): `NITRO_DEV_SERVER_URL=http://localhost:8082 bun run start`. The default 30-minute background limit kills it without a message, and a test running then records false results. It is ready when it prints `NitroUI waiting on http://localhost:8082`.
4. Launch on a simulator or emulator no other session is using. Installing replaces their copy of the app, because every checkout uses the same app ID, `com.example.nitrowindexample`.
   - iOS, with a build: `NITRO_DEV_SERVER_URL=http://localhost:8082 bun run ios --device <UDID>`. The worktree's first build is cold and takes several minutes, because `.nitro/build` is per checkout.
   - iOS, to run background downloads or uploads (`nitro-ui-background-downloader`): `bun run ios` builds with `CODE_SIGNING_ALLOWED=NO`. iOS 26.5+ simulators refuse a background `URLSession` from an unsigned app, so the transfer fails with `NSURLErrorDomain -1`. Build with ad-hoc signing instead, then install it and relaunch as in the next bullet:
     `xcodebuild -project ios/NitroUI.xcodeproj -scheme NitroUI -configuration Debug -destination "id=<UDID>" -derivedDataPath .nitro/build CODE_SIGN_IDENTITY="-" CODE_SIGNING_REQUIRED=NO build`
     Install with `xcrun simctl install <UDID> .nitro/build/Build/Products/Debug-iphonesimulator/NitroUI.app`. For harness runs, use `bun run nitro-ui test --skip-build`, so the test run doesn't rebuild the app unsigned.
   - iOS, relaunch only, when the installed native code is current: `xcrun simctl launch --terminate-running-process <UDID> com.example.nitrowindexample -NitroUIDevServerURL http://localhost:8082`.
   - Build only, no device: `bun run ios --build-only` or `bun run android --build-only`. From the repo root, use `bun --cwd apps/NitroWindExample nitro-ui android --build-only`; the `bun --cwd … run android` form prints only Bun's usage text.
   - Android, with a build: `NITRO_DEV_SERVER_URL=http://localhost:8082 bun run android --device <serial>`. This also sets up the port reverse. Gradle finds the SDK through `ANDROID_HOME`, or else `android/settings.gradle.kts` writes `android/local.properties` for the default SDK location. If the SDK is elsewhere, set `ANDROID_HOME`.
   - Android, relaunch only: `adb -s <serial> reverse tcp:8082 tcp:8082`, then `adb -s <serial> shell am start -S -n com.example.nitrowindexample/.MainActivity --es NitroUIDevServerURL http://localhost:8082`.
   - With agent-device, pass `--udid <UDID>` on every command. The user's agent-device config sets a default `udid` for a physical device, and `--device` matches device names, not UDIDs, so a command without `--udid` targets that device. A session from another worktree can still hold your simulator: check `agent-device session list` and pick a simulator no session uses.
5. The app is on the worktree's server when `lsof -nP -iTCP:8082 -sTCP:ESTABLISHED` lists a `NitroUI` process. The server log does not print connections.

To loop theme transitions on Android (cold launches, the `nitrowind-native` harness, CPU load, logcat timelines), use `scripts/transition-loop.sh --help` with the server from step 3 running. It waits for the app's ready line and triggers `setTheme` with a broadcast, so a launch that never got ready shows as NOT-READY.

Harness tests and hooks time out after 5 s. Give a slow device test a third, timeout argument, as in `it(name, fn, 30_000)`, or raise the limit for the whole run, `beforeAll` and `afterAll` included, with `--test-timeout`: `bun run nitro-ui test --platform android --device <serial> --test-timeout 30000`.
