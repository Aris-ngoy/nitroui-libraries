import type {
  DownloadBeginEvent,
  DownloadCompleteEvent,
  DownloadDirectories,
  DownloadErrorEvent,
  DownloadPriority,
  DownloadProgressEvent,
  DownloadState,
  DownloadStateChangeEvent,
  IosDataProtection,
  NativeDownloadTaskSnapshot,
  NotificationGroupingMode,
} from './specs/BackgroundDownloader.nitro'

export type {
  DownloadBeginEvent,
  DownloadCompleteEvent,
  DownloadDirectories,
  DownloadErrorEvent,
  DownloadPriority,
  DownloadProgressEvent,
  DownloadState,
  DownloadStateChangeEvent,
  IosDataProtection,
  NativeDownloadTaskSnapshot,
  NotificationGroupingMode,
}

import type {
  NativeUploadTaskSnapshot,
  UploadBeginEvent,
  UploadCompleteEvent,
  UploadErrorEvent,
  UploadMethod,
  UploadPartResult,
  UploadProgressEvent,
  UploadState,
  UploadStateChangeEvent,
  UploadType,
} from './specs/BackgroundDownloader.nitro'

export type {
  NativeUploadTaskSnapshot,
  UploadBeginEvent,
  UploadCompleteEvent,
  UploadErrorEvent,
  UploadMethod,
  UploadPartResult,
  UploadProgressEvent,
  UploadState,
  UploadStateChangeEvent,
  UploadType,
}

/** HTTP headers map; set a header value to `null` in per-task options to strip a global default. */
export type Headers = Record<string, string | null>

/** Caller-owned structured JSON metadata persisted alongside a transfer across reattachment. */
export type TransferMetadata = Record<string, unknown>

/** Diagnostic logging callback receiving sanitized log tags, messages, and arguments. */
export type LogCallback = (tag: string, message: string, ...args: unknown[]) => void

/**
 * Live progress options for a transfer: an iOS Live Activity (iOS 16.1+, host Widget Extension) or an
 * Android Live Update (Android 16 QPR2, API 36.1+, `POST_PROMOTED_NOTIFICATIONS` in the host manifest).
 */
export interface LiveActivityOptions {
  /**
   * Shows the transfer on the lock screen: as a Live Activity and in the Dynamic Island on iOS, as a promoted
   * Live Update with a status-bar chip on Android. Defaults to `false`.
   */
  enabled?: boolean
  /** Heading shown on the lock screen. Defaults to the destination file name. */
  title?: string
  /**
   * Progress text template. `{transferred}`, `{total}`, `{percent}` and `{fileName}` are replaced.
   * Defaults to `'{transferred} of {total}'`, or `'{transferred}'` when the size is unknown.
   */
  progressTemplate?: string
}

/** Global live progress configuration (iOS Live Activity, Android Live Update) passed to `setConfig`. */
export interface LiveActivityConfig extends LiveActivityOptions {
  /** Minimum interval in milliseconds between progress updates of one Live Activity or Live Update. At least `250`. Defaults to `1000`. */
  updateInterval?: number
}

/** Configuration for the shared background downloader session. */
export interface BackgroundDownloaderConfig {
  /** Custom iOS background URLSession identifier. Defaults to `<bundleId>.nitro.background-downloader`. */
  sessionIdentifier?: string
  /** Whether downloads may use cellular networks. Defaults to `true`. */
  allowsCellularAccess?: boolean
  /** iOS discretionary scheduling hint for system-optimized background transfers. Defaults to `false`. */
  isDiscretionary?: boolean
  /** Minimum interval in milliseconds between progress callbacks per task. Defaults to `250`. */
  progressInterval?: number
  /** Minimum bytes written since the previous progress callback before emitting again. Defaults to `0`. */
  progressMinBytes?: number
  /** Maximum number of simultaneous active downloads. Defaults to `4`. */
  maxParallelDownloads?: number
  /** Default HTTP headers merged into every download request. */
  headers?: Headers
  /** Default iOS data protection level applied to completed downloads. Defaults to `'completeUntilFirstUserAuthentication'`. */
  iosDataProtection?: IosDataProtection
  /** Enables visible Android transfer notifications. Defaults to `false` (silent minimal UIDT/FGS notification only). */
  showNotificationsEnabled?: boolean
  /** Adds a cancel action to Android transfer notifications that stops the task and emits `error` with `errorCode = -1`. Defaults to `false`. */
  showCancelAction?: boolean
  /** Posts a tap-to-open Android notification when a download finishes. Ignored in `summaryOnly` grouping mode. Defaults to `false`. */
  showCompletionNotification?: boolean
  /** Android notification texts merged over the defaults. */
  notificationTexts?: NotificationTexts
  /** Android notification grouping. */
  notificationsGrouping?: NotificationsGroupingConfig
  /** Live progress defaults for every download: Live Activity on iOS, Live Update on Android. Off unless `enabled` is `true`. */
  liveActivity?: LiveActivityConfig
  /** Enables sanitized diagnostic logging. Defaults to `false`. */
  isLogsEnabled?: boolean
  /** Custom callback receiving sanitized diagnostic logs when `isLogsEnabled` is `true`. */
  logCallback?: LogCallback
}

/**
 * Android download notification texts. `downloadProgress` supports the `{progress}` placeholder
 * (whole percent).
 */
export interface NotificationTexts {
  /** Title used when a task has no `notificationTitle`. Defaults to the destination file name. */
  downloadTitle?: string
  /** Shown before the first byte arrives. Defaults to `'Starting download…'`. */
  downloadStarting?: string
  /** Shown while bytes arrive. Defaults to `'Downloading… {progress}%'`. */
  downloadProgress?: string
  /** Shown while the task is paused. Defaults to `'Download paused'`. */
  downloadPaused?: string
  /** Shown on the completion notification. Defaults to `'Download complete'`. */
  downloadFinished?: string
  /** Label of the cancel action. Defaults to `'Cancel'`. */
  downloadCancel?: string
}

/**
 * A group summary text: a template with an optional `{count}` placeholder, or a pluralization
 * function. Functions run in JS when `setConfig` is called, never from native code.
 */
export type NotificationGroupText = string | ((count: number) => string)

/** Texts of an Android notification group summary. */
export interface NotificationGroupingTexts {
  /** Summary title when the group has no `groupName`. Defaults to `'Transfers'`. */
  groupTitle?: NotificationGroupText
  /** Summary body. Defaults to `'{count} in progress'`. */
  groupText?: NotificationGroupText
}

/** Android notification grouping configuration. */
export interface NotificationsGroupingConfig {
  /** Groups transfer notifications under a summary per `groupId`. Defaults to `false`. */
  enabled?: boolean
  /** `'individual'` shows each transfer and the summary; `'summaryOnly'` shows only the summary. Defaults to `'individual'`. */
  mode?: NotificationGroupingMode
  /** Summary texts. */
  texts?: NotificationGroupingTexts
}

/** Options for creating a new background download task. */
export interface DownloadOptions {
  /** Caller-assigned unique identifier used to track and reattach the download task. */
  id: string
  /** HTTP or HTTPS URL to download. */
  url: string
  /** Absolute destination file path on disk (leading `file://` prefixes are stripped automatically). */
  destination: string
  /** Per-request HTTP headers merged over global defaults; set a key to `null` to strip a default header. */
  headers?: Headers
  /** Structured caller transfer metadata persisted alongside the task across app restarts. */
  metadata?: TransferMetadata
  /** Per-download override controlling whether cellular networks are permitted. */
  allowsCellularAccess?: boolean
  /** Per-download override controlling whether metered networks are permitted. Defaults from cellular policy. */
  isAllowedOverMetered?: boolean
  /** Per-download override controlling whether roaming networks are permitted. Defaults from cellular policy. */
  isAllowedOverRoaming?: boolean
  /** Relative transfer priority. Defaults to `'normal'`. */
  priority?: DownloadPriority
  /** Per-task iOS data protection level override (overrides the global `setConfig` value). */
  iosDataProtection?: IosDataProtection
  /** Maximum number of HTTP 3xx redirects to follow before failing the download task (`0` forbids redirects). */
  maxRedirects?: number
  /** Android notification title for this task. Defaults to `notificationTexts.downloadTitle`, then the destination file name. */
  notificationTitle?: string
  /** Android notification group this task belongs to when notification grouping is enabled. */
  groupId?: string
  /** Display name of the Android notification group, shown as the group summary title. */
  groupName?: string
  /**
   * Per-task live progress override (Live Activity on iOS, Live Update on Android), merged over the
   * `setConfig` defaults. `true` or `false` only turns it on or off.
   */
  liveActivity?: boolean | LiveActivityOptions
}

/** Point-in-time snapshot of a download task's persisted and live state. */
export interface DownloadTaskSnapshot {
  id: string
  url: string
  destination: string
  state: DownloadState
  bytesDownloaded: number
  bytesTotal: number
  statusCode?: number
  metadata?: TransferMetadata
  error?: string
}

/** Function that removes a previously registered event subscription. */
export type Unsubscribe = () => void

/** Discriminated union of all events emitted across background downloads. */
export type DownloadEvent =
  | ({ readonly type: 'begin' } & DownloadBeginEvent)
  | ({ readonly type: 'progress' } & DownloadProgressEvent)
  | ({ readonly type: 'done' } & DownloadCompleteEvent)
  | ({ readonly type: 'error' } & DownloadErrorEvent)
  | ({ readonly type: 'stateChange' } & DownloadStateChangeEvent)

/** Fluent handle representing a pending, active, paused, completed, failed, stopped, or reattached download task. */
export interface DownloadTask {
  readonly id: string
  readonly url: string
  readonly destination: string
  readonly metadata: TransferMetadata | undefined
  readonly state: DownloadState
  readonly bytesDownloaded: number
  readonly bytesTotal: number
  readonly statusCode: number | undefined
  readonly errorMessage: string | undefined
  /**
   * Lazily-created promise that resolves with the completion event when the download finishes,
   * or rejects if the download fails or is stopped.
   */
  readonly completion: Promise<DownloadCompleteEvent>
  /** Registers a listener invoked at most once when the server responds and data transfer starts. */
  begin(handler: (event: DownloadBeginEvent) => void): this
  /** Registers a listener invoked periodically as bytes are written to disk. */
  progress(handler: (event: DownloadProgressEvent) => void): this
  /** Registers a listener invoked once the file has been moved to its destination. */
  done(handler: (event: DownloadCompleteEvent) => void): this
  /** Registers a listener invoked if the download fails. */
  error(handler: (event: DownloadErrorEvent) => void): this
  /** Registers a listener invoked whenever the task's lifecycle state changes. */
  stateChange(handler: (event: DownloadStateChangeEvent) => void): this
  /** Starts the native background download for a `PENDING` task. */
  start(): this
  /** Pauses the download while preserving resume data on disk where supported. */
  pause(): Promise<void>
  /** Resumes a paused or interrupted download. */
  resume(): Promise<void>
  /** Stops the download and removes any partial files and persisted records. */
  stop(): Promise<void>
  /** Refreshes the task's state from native storage and returns the latest snapshot. */
  refresh(): Promise<DownloadTaskSnapshot | undefined>
}

/** Options for creating a new background upload task: raw, multipart form-data, or a part upload. */
export interface UploadOptions {
  /** Caller-assigned unique identifier used to track and reattach the upload task. */
  id: string
  /** HTTP or HTTPS URL receiving the upload. Required unless `partUrls` is set; a part upload defaults it to the first part URL. */
  url?: string
  /** Absolute path of the local file to upload (leading `file://` prefixes are stripped automatically). */
  source: string
  /** HTTP method, also used for every part of a part upload. Defaults to `'POST'`, or `'PUT'` with `partUrls`. */
  method?: UploadMethod
  /**
   * Request body encoding. Defaults to `'parts'` when `partUrls` is set, `'multipart'` when `fieldName`
   * or `parameters` is set, otherwise `'raw'` (the file bytes are the whole request body).
   */
  uploadType?: UploadType
  /**
   * Presigned part URLs (for example S3 `UploadPart` URLs), in part order. Each part sends the next
   * byte range of the file as a raw request body, one part after another. Can't be combined with
   * `fieldName` or `parameters`.
   */
  partUrls?: string[]
  /**
   * Bytes per part of a part upload; the last part sends what is left. Must be a positive integer, and
   * the parts must cover the file exactly (every part non-empty). Defaults to the file size divided by
   * the number of part URLs, rounded up.
   */
  partSize?: number
  /** Per-request HTTP headers merged over global defaults; set a key to `null` to strip a default header. */
  headers?: Headers
  /**
   * MIME type of the file. Raw uploads send it as `Content-Type` unless a `Content-Type` header is set;
   * multipart uploads send it as the file part's `Content-Type`. Defaults to `'application/octet-stream'`.
   */
  mimeType?: string
  /** Multipart form field name for the file part. Defaults to `'file'` for multipart uploads. */
  fieldName?: string
  /** Extra multipart string form fields sent before the file part. */
  parameters?: Record<string, string>
  /** Structured caller transfer metadata persisted alongside the task across app restarts. */
  metadata?: TransferMetadata
  /** Per-upload override controlling whether cellular networks are permitted. */
  allowsCellularAccess?: boolean
  /** Per-upload override controlling whether metered networks are permitted. Defaults from cellular policy. */
  isAllowedOverMetered?: boolean
  /** Per-upload override controlling whether roaming networks are permitted. Defaults from cellular policy. */
  isAllowedOverRoaming?: boolean
}

/** Point-in-time snapshot of an upload task's persisted and live state. */
export interface UploadTaskSnapshot {
  id: string
  url: string
  source: string
  method: UploadMethod
  uploadType: UploadType
  state: UploadState
  bytesUploaded: number
  bytesTotal: number
  responseCode?: number
  responseBody?: string
  responseHeaders?: Record<string, string>
  /** Accepted parts of a part upload so far, in part order. */
  parts?: UploadPartResult[]
  metadata?: TransferMetadata
  error?: string
  errorCode?: number
}

/** Discriminated union of all events emitted across background uploads. */
export type UploadEvent =
  | ({ readonly type: 'begin' } & UploadBeginEvent)
  | ({ readonly type: 'progress' } & UploadProgressEvent)
  | ({ readonly type: 'done' } & UploadCompleteEvent)
  | ({ readonly type: 'error' } & UploadErrorEvent)
  | ({ readonly type: 'stateChange' } & UploadStateChangeEvent)

/** Fluent handle representing a pending, active, paused, completed, failed, stopped, or reattached upload task. */
export interface UploadTask {
  readonly id: string
  readonly url: string
  readonly source: string
  readonly method: UploadMethod
  readonly uploadType: UploadType
  readonly metadata: TransferMetadata | undefined
  readonly state: UploadState
  readonly bytesUploaded: number
  readonly bytesTotal: number
  /** HTTP status code of the server response, once received. */
  readonly responseCode: number | undefined
  /** Response body of the server response, once received. */
  readonly responseBody: string | undefined
  /** Response headers (lowercased names) of the server response, once received. */
  readonly responseHeaders: Record<string, string> | undefined
  /** Accepted parts of a part upload, in part order (all of them once `DONE`); `undefined` for other uploads. */
  readonly parts: UploadPartResult[] | undefined
  readonly errorMessage: string | undefined
  /**
   * Lazily-created promise that resolves with the completion event when the server accepts the upload,
   * or rejects if the upload fails or is stopped.
   */
  readonly completion: Promise<UploadCompleteEvent>
  /** Registers a listener invoked at most once when the request starts sending its body. */
  begin(handler: (event: UploadBeginEvent) => void): this
  /** Registers a listener invoked periodically as request body bytes are sent. */
  progress(handler: (event: UploadProgressEvent) => void): this
  /** Registers a listener invoked once the server accepted the upload with a 2xx response. */
  done(handler: (event: UploadCompleteEvent) => void): this
  /** Registers a listener invoked if the upload fails. */
  error(handler: (event: UploadErrorEvent) => void): this
  /** Registers a listener invoked whenever the task's lifecycle state changes. */
  stateChange(handler: (event: UploadStateChangeEvent) => void): this
  /** Starts the native background upload for a `PENDING` task. */
  start(): this
  /**
   * Pauses the upload. iOS suspends the live request; Android cancels it and restarts from byte 0 on
   * resume. A part upload stops only the part in flight and keeps every accepted part.
   */
  pause(): Promise<void>
  /**
   * Resumes a paused, interrupted, or failed upload (restarting from byte 0 when the request was
   * dropped). A part upload skips its accepted parts and starts at the first part not yet accepted.
   */
  resume(): Promise<void>
  /** Stops the upload and removes staged temporary files and the persisted record (including a completed response). */
  stop(): Promise<void>
  /** Refreshes the task's state from native storage and returns the latest snapshot. */
  refresh(): Promise<UploadTaskSnapshot | undefined>
}
