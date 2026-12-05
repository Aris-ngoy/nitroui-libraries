# Changelog

## 0.1.1

- README: screenshots of a download in progress, the iOS Live Activity, the Android Live Update and the Android transfer notification, shown on the npm package page.

## 0.1.0

Initial release of `nitro-ui-background-downloader`.

- Background file downloads on iOS (`URLSession` background configuration) and Android (user-initiated data transfer jobs, with a foreground-service fallback).
- Pause, resume, cancel, custom headers, cellular access controls, priorities, HTTP redirect limits, and throttled progress callbacks.
- Fluent `DownloadTask` API with chainable event handlers (`begin`, `progress`, `done`, `error`, `stateChange`), plus `onDownloadEvent` for all tasks.
- Task persistence and `getExistingDownloadTasks()` reattachment across app restarts, plus `completeHandler()` for iOS background session wakeups.
- Background uploads with `createUploadTask`: raw body or multipart form-data, and resumable S3-style part uploads with `partUrls` and `partSize`.
- iOS data protection levels for downloaded files.
- Android transfer notifications with grouping and a cancel action.
- iOS Live Activities for downloads: opt in with `setConfig({ liveActivity: { enabled: true } })` or a per-task `liveActivity` option to show a progress bar on the lock screen and in the Dynamic Island. The `NitroBackgroundDownloaderLiveActivity` SwiftPM product ships the shared `ActivityAttributes` type and a ready-made widget for the host's Widget Extension.
- Android Live Updates for downloads: on Android 16 QPR2 (API 36.1) and later, the same `liveActivity` option promotes the download notification to a `ProgressStyle` Live Update on the lock screen, with a status-bar chip. Declare `POST_PROMOTED_NOTIFICATIONS` in the app manifest. Earlier versions, and apps without the permission, keep the standard notification.
- Android: a transfer whose network drops mid-transfer waits instead of failing. A Wi-Fi-only download that loses Wi-Fi, or any transfer when the device has no network, moves to `PAUSED` and resumes when an allowed network returns, a download from its saved offset.
