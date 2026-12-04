# Changelog

## Unreleased

- iOS Live Activities for downloads: opt in with `setConfig({ liveActivity: { enabled: true } })` or a per-task `liveActivity` option to show a progress bar on the lock screen and in the Dynamic Island. The `NitroBackgroundDownloaderLiveActivity` SwiftPM product ships the shared `ActivityAttributes` type and a ready-made widget for the host's Widget Extension.

## 0.1.0

Initial release of `nitro-ui-background-downloader`.

- Background file downloads on iOS (`URLSession` background configuration) and Android (persistent resumable coroutine downloader).
- Pause, resume, cancel, custom headers, cellular access controls, and throttled progress callbacks.
- Task persistence and `checkForExistingDownloads()` reattachment across app restarts, plus `completeHandler()` for iOS background session wakeups.
- Fluent `DownloadTask` API with chainable event handlers (`begin`, `progress`, `done`, `error`, `stateChange`) and lazy `completion` promise.
