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

Related: [Integration branch](decision-integration-branch.md), [Subagent worktree base](problem-subagent-worktree-base.md).
