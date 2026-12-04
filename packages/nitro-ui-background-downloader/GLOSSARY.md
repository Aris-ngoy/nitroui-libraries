# Nitro Background Downloader glossary

OS-managed background file downloads and uploads for NitroUI apps across iOS and Android.

## Language

**Download task**:
A caller-identified background file transfer from a remote URL to a local file path. Created in a pending state before starting so event handlers attach without races.
_Avoid_: download job, request handle

**Upload task**:
A caller-identified background file transfer from a local source file to one or more remote URLs, either as a single raw/multipart request or as a **part upload**.
_Avoid_: upload job

**Part upload**:
An **upload task** that slices one local file into ordered byte ranges and sends each slice as the raw body to its corresponding presigned URL, persisting accepted parts so a resume skips completed parts.
_Avoid_: chunked transfer, multipart form

**Stop**:
A caller-initiated terminal termination of a **download task** or **upload task** that removes partial or temporary data.
_Avoid_: cancel, abort

**Reattachment**:
Reconnecting JS **download task** or **upload task** handles on app launch to transfers still running, paused, or finished by the operating system while the app was suspended or terminated.
_Avoid_: restore, sync

**Completion acknowledgement**:
Signaling to the operating system (via `completeHandler` or `completeUploadHandler`) that JS has finished handling a background wakeup event so the OS may suspend the app again.
_Avoid_: finish callback, ack

**Transfer metadata**:
A caller-owned JSON object persisted alongside a **download task** or **upload task** so the app can recover business context after **reattachment**.
_Avoid_: tags, payload

**Notification grouping**:
Combining multiple Android transfer notifications under one group summary, either showing each transfer alongside the summary (`individual`) or showing only the summary (`summaryOnly`).
_Avoid_: notification batching

**Live Activity**:
The iOS lock-screen and Dynamic Island surface (ActivityKit) that mirrors a **download task**'s progress and final state. It follows progress only while the app runs, and settles when iOS wakes the app after the transfer ends.
_Avoid_: iOS notification, progress notification

**Live Update**:
The Android 16 QPR2 (API 36.1+) promoted notification that mirrors a **download task**'s progress on the lock screen, at the top of the shade and as a status-bar chip. It replaces the standard transfer notification while promoted, and falls back to it when promotion isn't allowed. Turned on by the same `liveActivity` option as a **Live Activity**.
_Avoid_: Android Live Activity, promoted notification (in user-facing text)

**Data protection level**:
The iOS file encryption policy applied to a downloaded file when written to disk, controlling whether transfers finishing while the device is locked can save successfully.
_Avoid_: file encryption mode, lock-screen flag
