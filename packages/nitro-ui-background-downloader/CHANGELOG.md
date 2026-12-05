# Changelog

## Unreleased

- iOS Live Activities for downloads: opt in with `setConfig({ liveActivity: { enabled: true } })` or a per-task `liveActivity` option to show a progress bar on the lock screen and in the Dynamic Island. The `NitroBackgroundDownloaderLiveActivity` SwiftPM product ships the shared `ActivityAttributes` type and a ready-made widget for the host's Widget Extension.
- Android Live Updates for downloads: on Android 16 QPR2 (API 36.1) and later, the same `liveActivity` option promotes the download notification to a `ProgressStyle` Live Update on the lock screen, with a status-bar chip. Declare `POST_PROMOTED_NOTIFICATIONS` in the app manifest. Earlier versions, and apps without the permission, keep the standard notification.
- Android: a transfer whose network drops mid-transfer now waits instead of failing with "Socket closed". A Wi-Fi-only download that loses Wi-Fi, or any transfer when the device has no network, moves to `PAUSED` and resumes when an allowed network returns, a download from its saved offset.
- Docs: new guides for the Android host manifest (job service, foreground service, permissions), iOS data protection levels, background uploads and S3 part uploads, and a Learn section on what happens to transfers when the app is suspended, terminated or force-quit.

## 0.1.0

Initial release of `nitro-ui-background-downloader`.

- Background file downloads on iOS (`URLSession` background configuration) and Android (persistent resumable coroutine downloader).
- Pause, resume, cancel, custom headers, cellular access controls, and throttled progress callbacks.
- Task persistence and `checkForExistingDownloads()` reattachment across app restarts, plus `completeHandler()` for iOS background session wakeups.
- Fluent `DownloadTask` API with chainable event handlers (`begin`, `progress`, `done`, `error`, `stateChange`) and lazy `completion` promise.
