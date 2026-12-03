# Changelog

## 0.1.0

Initial release of `nitro-ui-background-downloader`.

- Background file downloads on iOS (`URLSession` background configuration) and Android (persistent resumable coroutine downloader).
- Pause, resume, cancel, custom headers, cellular access controls, and throttled progress callbacks.
- Task persistence and `checkForExistingDownloads()` reattachment across app restarts, plus `completeHandler()` for iOS background session wakeups.
- Fluent `DownloadTask` API with chainable event handlers (`begin`, `progress`, `done`, `error`, `stateChange`) and lazy `completion` promise.
