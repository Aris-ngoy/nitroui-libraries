# Route Android uploads through the shared UIDT / Foreground Service harness

Android runs both background downloads and background uploads through the same execution harness: User-Initiated Data Transfer (UIDT) `JobService` on API 34+ and the `dataSync` foreground `Service` on API 26–33.

## Considered Options

- **In-process thread pool for uploads only** (upstream `react-native-background-downloader`'s `Uploader.kt`). Simpler to wire, but large uploads are throttled or killed by Android Doze when the screen locks, and cannot display system progress notifications.

## Consequences

Uploads gain lock-screen resilience, network-policy gating (`isAllowedOverMetered` / `isAllowedOverRoaming`), and optional progress notifications on parity with downloads. Single-request uploads still restart from byte 0 on resume (HTTP limitation), while part uploads (`partUrls`) skip persisted completed parts across job reschedules or app restarts.
