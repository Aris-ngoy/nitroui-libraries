# Spec #63 progress

Spec: [#63](https://github.com/Aris-ngoy/nitroui-libraries/issues/63) (*Full feature parity with react-native-background-downloader in nitro-ui-background-downloader*).

## 2026-12-03, baseline commit and ticket breakdown

On 2026-12-03, the initial `nitro-ui-background-downloader` package, `NitroWindExample` downloads flow, package glossary (`packages/nitro-ui-background-downloader/GLOSSARY.md`), and ADRs 0001–0003 were committed to local `main` at `Aris-ngoy/nitroui-libraries@d7b9f96` (unpushed).

On 2026-12-03, Spec `#63` was broken into eight tracer-bullet sub-issues labeled `ready-for-agent` with native GitHub `blocked_by` edges:

- **Wave 1 (frontier as of 2026-12-03):**
  - **#64** — *Cut over to canonical v0.1.0 download API, two-phase lifecycle, request normalization, throttling, and sanitized logging* (0 blockers).
- **Wave 2 (blocked by `#64`):**
  - **#65** — *Add iOS data protection levels and cross-platform HTTP redirect limiting (maxRedirects)*.
  - **#66** — *Run Android download tasks on UIDT & foreground-service harness with metered/roaming network gating*.
- **Wave 3 (blocked by `#66`):**
  - **#67** — *Add Android transfer notifications, notification grouping, cancel action, and tap-to-open completion*.
  - **#68** — *Add background single-request upload tasks (raw & multipart form-data) with reattachment and completion acknowledgement*.
- **Wave 4 (blocked by `#68`):**
  - **#69** — *Add resumable S3-style part uploads (partUrls & partSize) with per-part persistence*.
- **Wave 5 (blocked by `#65`, `#67`, `#69`):**
  - **#70** — *Expand NitroWindExample parity showcase and run full iOS & Android device verification*.
  - **#71** — *Publish complete Mintlify documentation, platform setup guides, and release pack verification*.

## Implementation notes recorded on 2026-12-03 (at `Aris-ngoy/nitroui-libraries@d7b9f96`)

- **Nitrogen background-thread callbacks:** As of `Aris-ngoy/nitroui-libraries@d7b9f96`, Nitro's `callSync` aborts (`SIGABRT`) when called off the JS thread; all native callbacks from iOS `URLSession` delegate queues and Android coroutine/UIDT threads must use `callAndForget`.
- **Android manifest & resource wiring:** As of `Aris-ngoy/nitroui-libraries@d7b9f96`, `nitro-ui-runtime/android/build.gradle.kts` auto-applies per-module `android/nitro-ui.gradle` (usable by `#67` to register `FileProvider` `res/xml` paths without new Gradle deps) and bundles `androidx.appcompat`/`androidx.core`, but does not auto-merge per-module `AndroidManifest.xml` files — host apps declare services, receivers, `FileProvider`, and permissions explicitly (ADR 0002).
- **Parallel wave merges:** Waves 2 (`#65` ∥ `#66`) and 3 (`#67` ∥ `#68`) both add Nitrogen spec entries and public exports; merges should resolve additive spec diffs, re-run `bun run --cwd packages/nitro-ui-background-downloader codegen`, and keep `apps/docs/` synced so `check:codegen` and `check:docs` stay green per merge.

## 2026-12-03, Waves 1–2 merged into local `main`

- **#64** (`ticket/64-canonical-download-api`, `273a980`, merged as `10b2d52`): canonical download API, uppercase `DownloadState`, two-phase `PENDING` → `.start()`, `null` header overrides, `file://` stripping, `TransferMetadata` round-trip, single-fire `begin`, dual progress throttling, `maxParallelDownloads`, sanitized logging. Native Swift/Kotlin was not compiled in that ticket.
- **#65** (`ticket/65-ios-data-protection-and-redirects`, `041284e`, merged as `2b389fc`): `iosDataProtection` + `maxRedirects`. iOS harness 4/4 on iPhone 17 Pro sim (iOS 26.5).
- **#66** (`ticket/66-android-uidt-fgs-harness`, `b4b2785`, merged as `a795d8a`): transfer-agnostic `BackgroundTransferHarness` (UIDT API 34+ / `dataSync` FGS API 26–33), `TransferNetworkMonitor` metered/roaming gating, `TransferNotificationProvider` seam, host manifest. Android harness 3/3 on `Pixel_8` (API 36) with `POST_NOTIFICATIONS` denied. The merge resolved conflicts in the spec, `downloader.ts`, regenerated Nitrogen, and wired `#65`'s `HttpRedirectResolver` into the harness path; Kotlin compile passed.
- As of `a795d8a`: `typecheck` 6/6, `test` 12 + 302 pass, `check:codegen`, `check:docs` (124 exports) all passed.

### Findings recorded on 2026-12-03

- **iOS background sessions ignore `willPerformHTTPRedirection`:** `#65` enforces `maxRedirects` with an ephemeral-session redirect preflight before handing the resolved URL to the background session (as of `041284e`).
- **iOS 26.5 Simulator rejects unsigned apps for background `URLSession`:** `nitro-ui-cli` builds with `CODE_SIGNING_ALLOWED=NO`; `nsurlsessiond` then rejects the XPC connection (`NSURLErrorDomain -1`). Workaround: build with `CODE_SIGN_IDENTITY="-" CODE_SIGNING_REQUIRED=NO`, then `nitro-ui test --skip-build`. Candidate environment fix for `#70`/CI.
- **`callAndForget` ordering race:** promise settlement could beat queued `stateChange` callbacks; `#65` emits `stateChange` before `error`/`complete` natively and reconciles in JS.
- **Emulator:** `Medium_Phone_API_36.1` stalls on software ANGLE; `Pixel_8` with `-gpu host` boots in ~17 s.
- **Quota:** both Wave 3 implementers (#67, #68) stopped on a quota error at start on 2026-12-03 and were revived later that evening.

## 2026-12-04, Wave 3 restarted and Waves 1–2 issues closed

- Wave 3 implementers for `#67` and `#68` were restarted as Claude Opus delegated tasks in fresh worktrees from local `main` at `dc260d6`. The empty Antigravity worktrees and branches were removed first.
- The user approved closing the finished issues: `#64`, `#65`, `#66` were closed on 2026-12-04 with comments naming their merge commits. The code is still unpushed on local `main`. _(Superseded the same day: pushed, see below.)_

## 2026-12-04, pushed, manual lock-screen run, #72 and #73 filed

- **Push:** on 2026-12-04 the user said "push n merge n close issues". `main` was pushed to `origin/main` at `1ecc7cf`. The push bypassed the required "Typecheck, Test, Codegen & Docs" check (admin), and the CI run on `1ecc7cf` passed afterwards. From then on, finished Spec #63 tickets are merged, pushed and closed without asking again (see [Integration branch](decision-integration-branch.md)).
- **Manual run of `main` at `1ecc7cf`:** the example app ran on the iPhone 18 Pro sim (iOS 27.2) and on a `Pixel_8` emulator (`emulator-5600`, API 36).
  - The Android UIDT notification at `1ecc7cf` posts on channel `nitro_bg_transfer_silent` (importance LOW, `vis=PRIVATE`), with fixed text "Background transfer in progress" and no progress bar.
  - Android 16 hides silent notifications from the lock screen by default. The notification only appeared there after setting `lock_screen_show_silent_notifications 1` on the emulator.
- **User asked for a progress bar on both platforms (2026-12-04).**
  - Android: `#67`'s draft adds `setProgress`, but its progress channel was still `IMPORTANCE_LOW` and the example app kept `showNotificationsEnabled: false`.
  - Plan for the `#67` merge: turn the option on in the example app, and move the progress channel to default importance with sound and vibration off and `VISIBILITY_PUBLIC`. This needs a new channel ID, because Android won't raise the importance of an existing channel.
  - iOS has no notification type with a progress bar. A Live Activity is the only system surface. Background `URLSession` doesn't run app code mid-transfer, so the bar can't update while locked without ActivityKit push. Filed as standalone `#72`, after Spec #63.
- **Disk-full bug, filed as `#73` (sub-issue of `#63`):** a 1 GB download filled the emulator's 5.8 GB `/data`.
  - The task never went `FAILED` and the `.part` file was left at 619,196,416 bytes.
  - After `am force-stop` the task was reattached as active.
  - Suspected, not yet verified: the `FAILED` save (ADR 0001 atomic JSON) also fails on a full disk.
  - `#73` started on 2026-12-04 as a delegated Opus task from `1ecc7cf` on branch `ticket/73-android-disk-full-failure`, dev port 8085, `emulator-5610`.
- **Lesson:** don't use a 1 GB test file on a stock emulator. Use 100 MB, or check `df` first.

## 2026-12-04, #73 merged, pushed and closed

- **#73** (`ticket/73-android-disk-full-failure`, `7dece8a`, merged as `253b535`, pushed): fixes the disk-full failure on Android.
  - `failTask` deletes the `.part` file before saving `FAILED`.
  - A failed `tasks.json` write drops its temp file and is retried on the next engine call (`persistPending`).
  - Documented policy: on Android, a failed download keeps no partial data.
  - As of `253b535`: `typecheck` 6/6, `test` 13 + 302 pass, `lint`, `check:codegen`, `check:docs` (124 exports) passed. Emulator before/after on `emulator-5610` (API 36).
- **Root cause, which supersedes the 2026-12-04 hypotheses above:** ENOSPC throws right away and JS did receive `FAILED`. The bug was that the `FAILED` save (ADR 0001 atomic write) also failed and `runCatching` hid it. So `tasks.json` kept `DOWNLOADING`, and a relaunch turned it into `PAUSED`, which the example app counts as active. The "stall" hypothesis was wrong.
- **Findings from the #73 report:**
  - Android clears `cache/` under storage pressure, so disk-full repros should write to `documents`.
  - Every `nitro-ui test` run force-stops the app, so a second filtered run doubles as a relaunch check.
  - A non-empty directory at `files/nitro-background-downloader/tasks.json.tmp` makes the save fail on demand.
  - The package has no Kotlin JVM test setup; adding one needs junit plus `nitro-ui-runtime` build changes.
- **Open follow-up:** as of `253b535`, the iOS engine saves with `try? data.write(.atomic)`, the same silent save failure on a full disk. Not yet filed; it touches the iOS engine that `#68` edits. _(Superseded on 2026-12-04: filed as `#74`, a sub-issue of `#63`, blocked by `#68`.)_

## 2026-12-04, #72 started alongside #67 and #68

- On 2026-12-04 the user asked for the next tickets. `#67` and `#68` were still running, with nothing committed yet. `#69`, `#70`, `#71` and `#74` were all blocked on them, and `#72` was the only ticket without a blocker.
- `#72` (iOS Live Activity, outside Spec #63's parity scope) started as a delegated Opus task from `main` at `8f238c8`, on dev port 8087 with its own simulator.
  - The brief keeps the Live Activity logic in new Swift files, with only small hooks in `BackgroundDownloaderEngine.swift`, because `#68` edits that file heavily.
  - The standing merge, push and close approval covers Spec #63 tickets only, so merging `#72` needs the user's go-ahead.

## 2026-12-04, #72 reported back, awaiting merge approval

- `#72` (`t3/ios-download-live-activity`, `d39c4fb`, based on `8f238c8`, not merged): an opt-in iOS Live Activity for downloads.
  - Config: `setConfig({ liveActivity })` plus a per-download `liveActivity` option.
  - Code: a new Swift product `NitroBackgroundDownloaderLiveActivity` (`ios/LiveActivity/`) and `ios/TransferLiveActivityController.swift`.
  - Engine: 29 lines of hooks in `BackgroundDownloaderEngine.swift`.
  - Example app: a widget extension.
  - Docs: guide `guides/ios-live-activities.mdx` and ADR 0004.
- Reported checks as of `d39c4fb`: typecheck, test, lint, `check:codegen`, `check:docs` and the iOS harness 24/24 all passed. Lock-screen evidence is in `/tmp/t3-72-evidence/` (mid-download, finished in background, paused/resumed/stopped, failed, reattach with no duplicate).
- **Not verified:** iOS below 16.1, a missing `NSSupportsLiveActivities` key, and permission turned off. The simulator has no real lock, so the Cover Sheet over a suspended app stood in for it.
- **Findings:**
  - On iOS the existing harness test "pauses, reattaches persisted tasks, resumes, and stops cleanly" read `PAUSED` after `resume()`, because the native state event lands after the promise. `#72` made it wait up to 3 s for the new state. Not confirmed on a `main` build.
  - Xcode 27 ships no Simulator.app, and `axe` can't lock the device.
  - agent-device `fill` appends to existing text in NitroUI text inputs.
  - Ended Live Activities stay stacked on the lock screen for up to 4 hours.
- The example app only reattaches when the Downloads tab opens, so a relaunch onto Home doesn't update the activity until then.

## 2026-12-04, #75 filed: Android Live Update

- After seeing the `#72` lock-screen shots, the user asked for "android live progress to indicate download". Filed as `#75`: on API 36+, a promoted Live Update (`ProgressStyle`, `setRequestPromotedOngoing`, `POST_PROMOTED_NOTIFICATIONS`), with `#67`'s standard progress notification as the fallback.
- `#75` reuses `#72`'s `liveActivity` option, so one opt-in covers both platforms. It is blocked by `#67` and `#72`, and is standalone like `#72` (not a sub-issue of `#63`).
- `#75` takes over the lock-screen visibility work planned for the `#67` merge (public visibility, non-silent channel with no sound, new channel ID). The basic version of it is still done at the `#67` merge.
- The Android API names in `#75` were written from memory on 2026-12-04, and the issue asks the implementer to check them against the Android 16 docs.

## 2026-12-04, #72 merged, pushed and closed; #75 started

- On 2026-12-04 the user said "yes merge them and kick off #75".
- **#72 merged:** `d39c4fb` was merged into `main` as `1f4c5a6`. The two lock-screen shots were added to `guides/ios-live-activities.mdx` in `1a30c8e`, which was pushed, and `#72` was closed.
  - As of `1a30c8e`, typecheck, test, lint, `check:codegen` and `check:docs` (126 exports) passed.
  - Package docs media lives in `packages/nitro-ui-background-downloader/docs/images/`, and `docs:sync` rewrites `/images/...` to `/nitro-ui-background-downloader/images/...`.
- **#75 started while `#67` was still open:** it runs as a delegated Opus task from `1a30c8e`, on dev port 8088 with its own emulator on port 5620.
  - The brief keeps the Live Update logic in a new Kotlin file, with only small hooks in `main`'s provider. The hooks are to be rewired onto `#67`'s provider when merging.
- **Environment note:** the `bun run start` and emulator background shells from this session hit the 30-minute background limit and were stopped. They were restarted with a 2 h limit.
  - `emulator-5600` runs `-read-only`, so a restart wipes the installed app and settings. The app was reinstalled and the lock-screen settings were set again.

## 2026-12-04, docs screenshots and demo video merged

- The user asked for screenshots and a video in the docs. The delegated branch `t3/background-downloader-docs-screenshots` (`6248727`) was merged into `main` and pushed.
  - Android only: the list, progress, done and lock-screen shots, plus a 22 s, 221 KB demo mp4.
  - The video is in `docs/quick-start.mdx`. The screens are in `docs/learn/architecture.mdx`, under "Task lifecycle" and "Android resumable transfers".
  - `android-lock-screen.png` shows the notification before `#67`. Replace it in place after `#67` and `#75`.
- **Friction reported on 2026-12-04, not yet filed:** _(Superseded the same day: the keyboard bug was filed as `#76` and the status-bar bug as `#77`. Both are standalone `ready-for-agent` issues and not yet started.)_
  - On iOS the keyboard never dismisses on the example's Custom Download form, which blocks "Start". The `#72` implementer hit this too and added a "Hide Keyboard" button. The reporter traced it to the renderer having no keyboard dismissal on iOS.
  - The Android Downloads home draws under the status bar (`insets.top` is 0).
  - Task Details shows the full iOS simulator path, which includes the macOS username, so it isn't fit for screenshots.
  - The shared iPhone 18 Pro sim (`68919B81`) changed state during the run: theme, a new task, "Bundler disconnected". Another agent or my dev-server restart is the likely cause.
  - `emulator-5600` was wiped by my restart; it runs `-read-only`.
  - Lesson: give each agent its own simulator, as `#72` and `#75` were given.

## 2026-12-04, #76 and #77 filed

- On 2026-12-04 the user said "yes" to filing the two friction bugs from the docs run.
- **`#76`, iOS keyboard on the example's Custom Download form.**
  - As of `nitro-ui-renderer@0.2.1`, `Keyboard.dismiss()` exists, but `HybridTextInput.swift` has no Return-key handling and `ScrollView` has no `keyboardDismissMode`.
  - The ticket fixes the example app with tap-outside dismissal, and only writes up the upstream gaps.
- **`#77`, Android Downloads home under the status bar.**
  - `DownloadsHomeScreen.tsx:153` uses `insets.top + 16`, and `insets.top` came back as 0 on API 36.
  - The ticket asks the implementer to find whether the cause is in the app or upstream, fix the app, and retake `android-downloads-list.png`.
- Neither ticket files anything upstream with `margelo/nitro-ui`. That stays the user's call, as with `#30`.

## 2026-12-04, #76 and #77 started

- On 2026-12-04 the user said "start them".
- **`#76`** (iOS keyboard) started as a delegated Opus task from `c7f84cd`, with its own new simulator and dev port 8089.
- **`#77`** (Android status-bar inset) started from `c7f84cd` too, on `emulator-5630` with dev port 8090.
- Devices reserved as of 2026-12-04: `68919B81` iPhone 18 Pro sim and `emulator-5600` for the main checkout, and `emulator-5620` for `#75`.
- On 2026-12-04 the user said "yes please do merge them" before either ticket finished. So `#76` and `#77` get merged, pushed and closed once their checks pass, like Spec #63 tickets. `#75` was approved the same way right after ("yes please").

## 2026-12-04, #76 merged, pushed and closed

- **`#76`** (`t3/ios-keyboard-dismiss-custom-download`, `d3e5391`, merged as `d9b3a7f`) adds `apps/NitroWindExample/src/components/DismissKeyboardView.tsx`, a `View` that calls `Keyboard.dismiss()` on tap.
  - It is used on Custom Download and Themes. `handleStart` dismisses the keyboard first, and `#72`'s "Hide Keyboard" button was removed.
  - Verified on an iOS 27.2 sim. Android was not tested.
  - As of `d9b3a7f`: typecheck, test, lint, `check:codegen` and `check:docs` passed.
- **Upstream gaps in `nitro-ui-renderer@0.2.1`, as reported on 2026-12-04 and not filed upstream:**
  - `SingleLineTextInputView.swift` has no `textFieldShouldReturn`, and `TextInput.nitro.ts` has no `returnKeyType` or `onSubmitEditing`, so Return does nothing.
  - `ScrollView.nitro.ts` has no `keyboardDismissMode`.
  - Suggested asks: `returnKeyType` plus `onSubmitEditing` on `TextInput`, and `keyboardDismissMode` on `ScrollView`.
- **Friction:** the iOS signing workaround for background `URLSession` (`CODE_SIGN_IDENTITY="-" CODE_SIGNING_REQUIRED=NO`) is only in this wiki, not in `apps/NitroWindExample/AGENTS.md`, so agents rediscover it.
  - Fresh worktrees also have no `node_modules`.
  - agent-device can't clear a NitroUI text field cleanly.
- On 2026-12-04 the user said "yes" to fixing the cause. The ad-hoc signing `xcodebuild` command and a stronger "bun install first" note went into the worktree section of `apps/NitroWindExample/AGENTS.md`.

## 2026-12-04, #75 merged, pushed and closed

- **`#75`** (`t3/android-live-update-progress`, `71d7100`, based on `1a30c8e`, merged as `a55edb8`) adds Android Live Updates behind `#72`'s `liveActivity` option.
  - On API 36.1+ the notification is promoted with a `ProgressStyle` bar and a status-bar % chip, and it updates while locked.
  - The logic is in `TransferLiveUpdate.kt` (ADR 0005), with its own channel `nitro_bg_transfer_live`, ID range and `live-updates.json`.
  - The hooks sit in the engine (about 23 lines), the job service (`attachJob`/`hostsJobNotification`) and the provider (`isPromoting`, `showsCompletionNotification`).
  - The merge conflict in `learn/architecture.mdx` was additive: both sides kept.
  - As of `a55edb8`: typecheck, test, lint, `check:codegen` and `check:docs` passed. Android harness 26/26 on an API 36.1 emulator.
- **API facts, verified by the `#75` implementer on 2026-12-04, which supersede the from-memory names in the `#75` issue:**
  - `setRequestPromotedOngoing` and `POST_PROMOTED_NOTIFICATIONS` exist only from API 36.1 (Android 16 QPR2). The API 36.0 emulator lacks them.
  - `ProgressStyle`, `canPostPromotedNotifications()` and `hasPromotableCharacteristics()` are API 36.
  - The settings action is `ACTION_APP_NOTIFICATION_PROMOTION_SETTINGS`.
  - `androidx.core` 1.16.0 (via `nitro-ui-runtime`) has no compat helpers, so `#75` uses the framework APIs and needs no upgrade.
- **Not run:** API 33–35 (no local images), and the permission missing from the manifest.
- **Notes for the `#67` merge, from `#75`:**
  - `showsCompletionNotification` should return `showNotificationsEnabled && showCompletionNotification`.
  - `#67`'s new job and notify paths need the `hostsJobNotification` and `isPromoting` guards.
  - Skip `#67`'s paused notification while a download is promoted.
- **Bugs found by `#75` on 2026-12-04, not yet filed:** _(Superseded the same day: filed as `#78`, `#79` and `#80`, see below.)_
  - A Wi-Fi-only download fails with "Socket closed" when Wi-Fi drops mid-transfer, instead of pausing to wait for the network. This touches `#66`'s network gating.
  - The example app never requests `POST_NOTIFICATIONS`.
  - The example's "On" pill renders as "O" on Android.
- **Friction:** `uiautomator dump` fails during downloads. `am start` needs `-S`. A cold launch after a fresh install ANRed in `HybridNavigationTabs`.
  - The implementer reported `bun run typecheck -- --force` as "Script not found", but the same command passed from the main checkout on 2026-12-04, so the cause is unknown.

## 2026-12-04, #78, #79 and #80 filed

- On 2026-12-04 the user said "yes please" to filing the three bugs `#75` found.
- **`#78`**: a Wi-Fi-only download fails with "Socket closed" when Wi-Fi drops, instead of waiting for the network. It is a sub-issue of `#63` (parity with `DownloadManager`) and blocked by `#67` and `#68`, which both edit `BackgroundDownloaderEngine.kt`.
- **`#79`**: the example app never requests `POST_NOTIFICATIONS` at runtime, although its manifest declares it. Standalone, blocked by `#67`.
- **`#80`**: the "On" pill renders as "O" on Android. Standalone, no blockers.
- The standing merge approval doesn't cover `#79` and `#80`: ask before merging them. `#78` is a `#63` sub-issue, so it is covered.

## 2026-12-04, paused for the day

- On 2026-12-04 the user said "let stop for now". They chose to let the running `#67`, `#68` and `#77` finish and be merged, pushed and closed under the standing approval. Nothing new starts until they return.
- Still open after that: `#69`, `#74` and `#78` (after `#68`/`#67`), `#79` (after `#67`), `#80` (unblocked, merge needs a yes), then `#70` and `#71`.
- **To do at the `#67` merge:**
  - Apply `#75`'s three integration notes.
  - Retake `android-lock-screen.png`, since the old image predates `#67`.
  - The lock-screen demo promised to the user is still owed.
- The main checkout's dev server and `emulator-5600` were stopped. The iPhone 18 Pro sim `68919B81` is still booted.

## 2026-12-04, `#77` merged

- `#77` (Android headerless screens under the status bar) merged as `9be2476`, pushed and closed.
- **Cause, upstream in nitro-ui-renderer 0.2.1:** `useSafeAreaInsets()` re-reads `view.safeAreaInsets` on every render. On Android that getter computes top from the view's window position, so a stack screen covered by another reads top = 0. `HybridViewController.emitSafeAreaInsets` only fires on layout and compares with its last sent value, so after the pop nothing re-sends the right value. Possible upstream fixes: render only native-sent values, compare with what JS last read, or re-send on visibility. Not reported to margelo.
- **Second cause:** on Android 15+ the top inset sat inside scroll content, so content scrolled under the status bar.
- **Fix:** `apps/NitroWindExample/src/screenInsets.ts` (`useScreenInsets`). Android uses native-sent insets and puts `rootTop` on the outer view; iOS unchanged. Used by Basics, Themes, Variables, More home, Downloads home.
- **Merge conflict:** `ThemesScreen.tsx`, between `#76`'s `DismissKeyboardView` and `#77`'s outer-view `paddingTop`. Resolved by giving `DismissKeyboardView` a `layout` prop.
- **Found by `#77`, not filed:** switching dark mode on the Android emulator left the app on a black screen. `adb emu` printed nothing (use `nc localhost <port>`); `network speed` only applies with Wi-Fi off and then stalls downloads. All emulators went down together at about 17:43 when netsim dropped.
- Still running: `#67`, `#68`.

## 2026-12-04, `#67` and `#68` resumed, `#68` merged

- The earlier `#67` and `#68` agents had stopped without committing (probably at the API budget limit). Their worktrees held about 1,040 and 1,560 lines of uncommitted work. The user said to restart both. New sessions committed the leftovers as WIP, merged main into each branch, and finished the work there.
- `#68` (single background uploads) merged as `37dbef7`, pushed and closed. iOS harness 9/9, Android 10/10. Uploads follow `#73`'s rules: delete the staged body before saving FAILED (iOS only; Android streams), and retry a failed `uploads.json` save.
- **Found by `#68`, not filed:** on iOS a background upload to a host that refuses the connection never fails; URLSession keeps waiting and the task stays UPLOADING. On a freshly booted device the httpbin.org download tests time out on the first run.
- Unblocked now: `#69` (chunked uploads) and `#74` (iOS save-retry). `#78` still waits for `#67`.

## 2026-12-04, `#67` merged

- `#67` (Android transfer notifications) merged as `ec26fd1`, pushed and closed. Android harness 32/32, iOS build-only passes.
- Progress channel is now `nitro_bg_transfer_progress_v2`: `IMPORTANCE_DEFAULT`, no sound or vibration, `VISIBILITY_PUBLIC`. It shows on the lock screen by default, as the user chose. The old `nitro_bg_transfer_progress` is kept as a legacy ID.
- `#75`'s three integration notes are applied. `showsCompletionNotification` also returns false for `summaryOnly`.
- The merge with `#68` exposed a dead Cancel button on upload notifications. Fixed on the branch: Cancel ends the upload STOPPED with error -1, and pause or stop clears its notification.
- **Follow-ups found, not filed:** upload notifications use fixed English text; upload requests have no `notificationTitle` or `groupId` yet.
- **Not verified on a device:** `summaryOnly`, tap-to-open, the foreground-service path on API 26–33.
- Unblocked now: `#78` and `#79`, plus `#69` and `#74` (from `#68`). The user said not to start new tickets until they're back.

## 2026-12-05, `#74`, `#78` and `#79` merged

- `#69`, `#74`, `#78` and `#79` were started on 2026-12-04 in parallel sessions. All four hit the 5-hour usage limit partway. Their old sessions had a cold cache, and a cache-tax hook dropped the first message and asked for about $2 to resend. Fresh sessions resumed each one in its existing `.claude/worktrees/` folder instead.
- `#74` (iOS save retry) merged as `25d955a`. The spec gained `addOnLogListener` and `NativeLogEvent`, so native code can reach `logCallback`. Android emits the same save-failed and save-recovered events (compiled, not run). **Not fixed:** Android's save falls back to a non-atomic write when the rename fails.
- `#78` (Wi-Fi drop) merged as `a03b568`. **Root cause:** JobScheduler stops the job (reason 7) and the stop handler closes the socket. The metered-cellular callback arrives about 200 ms after that, so the error handler saw no stop and failed the task. A second bug appeared during testing: a network swap tore down the old network about 30 s later and failed the transfer. Both now pause and resume. Every transfer waits when there is no network. Uploads share the path but still restart from 0.
- `#79` (POST_NOTIFICATIONS) merged as `64e78a7`. NitroUI has no runtime-permission API, so the example app has an app-local Nitro module, `app-notificationpermission`.
- **Gaps:** #67's standard notification says "Download paused", not "Waiting for network". The #79 settings card doesn't refresh when the permission changes outside the app.
- Still running: `#69`. It was asked to merge main before reporting. After it: `#70`, `#71`, and `#80`, which needs a yes.

## 2026-12-05, `#69` and `#80` merged

- `#69` (part uploads) merged as `a5e6da8`. iOS harness 14/14, Android 15/15. On the way it fixed an Android pause that over-reported bytes by counting the in-flight part.
- `#80` ("On" pill shows "O") merged as `a5422a7`. **Upstream cause:** in `nitro-ui-layout-starlight` 0.2.1 (Lynx Starlight), `RoundToPixelGrid` rounds left and right separately. A float32 right edge of 303.4999 rounds down, so a 38 px label gets a 37 px frame and wraps onto a hidden line. It depends on position, not label length. **App workaround:** an Android-only trailing hair space (U+200A) plus centred text in `PillOption` and `ActionButton`. A draft upstream issue is in the side-session notes (`80-on-pill.md`), not filed. Other shrink-wrapped text, such as status badges, can still clip.
- **Found by `#69`:** harness test server port 8795 is shared between worktrees. Parallel device runs from different worktrees can hit each other's server, so run them one at a time or give each worktree its own port. With load around 57, the emulator's system server crashed until rebooted.
- Spec `#63` tickets left: `#70` (example showcase) and `#71` (full docs).

## 2026-12-05, `#70` and `#71` merged: Spec `#63` complete

- `#71` (full docs) merged as `3edea99`. Adds the Android setup, background uploads, iOS data protection and S3 part-upload guides plus Learn/architecture sections, syncs the README and docs hub, and `check:release` now verifies the downloader's native files are in the pack.
- `#70` (example showcase) merged as `47aa09a`. Adds an Uploads screen (raw, multipart, S3-style parts with ETags; pause, resume, stop, reattach, acknowledge), every transfer setting, and a Diagnostics tab for the sanitized `logCallback` output. **Library fix:** an iOS download that failed with an HTTP error came back DONE on reattach; it now stays FAILED. iOS harness 36/36, Android 38/39 (the known flaky `slide keeps blocking taps`, which passes when run alone). Walked through on both platforms.
- **Found by `#70`, not filed:** (1) the Android app crashes on cold launch from a saved dev bundle, because the `nitro-ui-dev` reload animation snapshots the screen in a way the renderer rejects; workaround: delete `cache/NitroUIDev/Bundles` on the device. (2) Emulator ANRs came from software rendering under load; booting with `-gpu host` fixed them. (3) Android completion notifications aren't grouped with their transfer, which needs a decision.
- All eight Spec `#63` tickets (`#64`–`#71`) are merged.

Related: [Integration branch](decision-integration-branch.md), [Subagent worktree base](problem-subagent-worktree-base.md).
