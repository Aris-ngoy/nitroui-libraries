# Keep Android Live Updates outside the notification provider and the engine

Android Live Update logic lives in `TransferLiveUpdate.kt`, not in `TransferNotificationProvider` or `BackgroundDownloaderEngine`. A pure `LiveUpdateBuilder` turns a transfer-agnostic state and the device's capabilities into a plan: promote, settle, dismiss, or not promotable with a reason. `TransferLiveUpdate` owns the throttle, its own channel (`nitro_bg_transfer_live`), its own notification ID range for posts outside a job, and its own store (`live-updates.json`). The other files keep only small hooks:

- The engine calls `register` from `startDownload`, `progress` and `stateChanged` from its emitters, and `setUpdateInterval` from `setConfig`, like the iOS controller in ADR 0004.
- `NitroTransferJobService` asks `attachJob` for the job's notification and gets a sink that swaps it later. It skips provider snapshots while the Live Update hosts the job notification.
- `TransferNotificationProvider` skips its own update while a transfer is promoted.

The Live Update reuses the `liveActivity` option and its `updateInterval` instead of adding an Android-only opt-in.

## Considered Options

- **Build the Live Update inside the provider.** The provider is being rewritten for user-visible notifications (#67) at the same time, so both changes would collide in one file. Promotion rules (API 36.1, `POST_PROMOTED_NOTIFICATIONS`, user setting, channel importance) are also a separate concern from what the standard notification shows.
- **Use `NotificationCompat.ProgressStyle` from androidx.core.** It needs androidx.core 1.17, and apps built on nitro-ui-runtime resolve 1.16. The framework `Notification.ProgressStyle` (API 36) plus the documented `android.requestPromotedOngoing` extra avoid raising the host's androidx.core or compileSdk.
- **Post the Live Update as a second notification next to the job notification.** Simpler wiring, but the user would see two notifications for one download. The Live Update replaces the job's notification through `setNotification` instead.

## Consequences

The emitters stay the only choke points, so every path that changes a download's state also updates or ends its Live Update. Renders and `attachJob` run under one lock, platform calls included, so a resume can't leave a stale notification next to the job's. When promotion isn't possible the plan says why, the downloader logs it once, and the provider's standard notification shows as before. Uploads can call the same hooks with `TransferKind.UPLOAD`. When #67 merges, `showsCompletionNotification` must report whether the provider posts its own completion notification, and the new provider paths need the same promotion guards.
