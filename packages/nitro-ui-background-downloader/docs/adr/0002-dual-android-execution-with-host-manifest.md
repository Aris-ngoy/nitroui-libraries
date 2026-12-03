# Dual Android transfer execution with explicit host manifest entries

Android runs background transfers via User-Initiated Data Transfer (UIDT) `JobService` on API 34+ and a `dataSync` foreground `Service` with wake lock on API 26–33, so transfers survive screen lock, Doze mode, and app backgrounding. Host apps declare the services, cancel broadcast receiver, `FileProvider`, and permissions in their `AndroidManifest.xml`, mirroring iOS `AppDelegate` background wakeup wiring.

## Considered Options

- **In-process coroutines only** (our initial v0.1.0). Requires no manifest entries, but Android Doze and background network restrictions throttle or kill transfers once the screen locks, and there is no notification surface.
- **Auto-merging a module `AndroidManifest.xml`**. `nitro-ui-runtime` compiles module Kotlin sources directly into `:runtime` rather than building each module as an independent Android library subproject, so per-module manifests are not automatically merged.

## Consequences

Apps get full lock-screen reliability, progress/completion notifications, cancel actions, and notification grouping across Android 8–16, at the cost of a one-time `AndroidManifest.xml` snippet documented in the setup guide (and pre-wired in `NitroWindExample`).
