import { Android, iOS, type HybridObject } from 'nitro-core'
import type { ListenerSubscription } from './ListenerSubscription'

export * from '#nitro/BackgroundDownloader'

/** Lifecycle state of a background download task. */
export type DownloadState = 'PENDING' | 'DOWNLOADING' | 'PAUSED' | 'DONE' | 'FAILED' | 'STOPPED'

/** Relative scheduling priority for a background download task. */
export type DownloadPriority = 'low' | 'normal' | 'high'

/** iOS file encryption policy (data protection level) applied when saving downloaded files. */
export type IosDataProtection =
  | 'complete'
  | 'completeUnlessOpen'
  | 'completeUntilFirstUserAuthentication'
  | 'none'

/** Native configuration applied to the shared background downloader session. */
export interface NativeDownloaderConfig {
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
  headers?: Record<string, string>
  /** Default iOS data protection level applied to completed downloads. Defaults to `'completeUntilFirstUserAuthentication'`. */
  iosDataProtection?: IosDataProtection
  /** Enables visible Android transfer notifications. Defaults to `false` (silent minimal UIDT/FGS notification only). */
  showNotificationsEnabled?: boolean
  /** Adds a Stop action to Android transfer notifications. Defaults to `false`. */
  showCancelAction?: boolean
  /** Posts a tap-to-open Android notification when a download finishes. Defaults to `false`. */
  showCompletionNotification?: boolean
  /** Android notification texts, already merged with defaults by JS. */
  notificationTexts?: NativeNotificationTexts
  /** Android notification grouping, already resolved by JS (pluralization callbacks pre-evaluated). */
  notificationsGrouping?: NativeNotificationsGrouping
  /** Minimum interval in milliseconds between Live Activity (iOS) or Live Update (Android) progress updates. Defaults to `1000`. */
  liveActivityUpdateInterval?: number
}

/** Android download notification texts. `downloadProgress` supports the `{progress}` placeholder. */
export interface NativeNotificationTexts {
  downloadTitle?: string
  downloadStarting?: string
  downloadProgress?: string
  downloadPaused?: string
  downloadFinished?: string
  downloadCancel?: string
}

/** Android notification grouping mode. */
export type NotificationGroupingMode = 'individual' | 'summaryOnly'

/**
 * Group summary text resolved ahead of time by JS so native never calls back into JS.
 * Native uses `values[count]` when present, otherwise formats `pattern` with `{count}`.
 */
export interface NativeNotificationGroupText {
  /** Template containing an optional `{count}` placeholder. */
  pattern?: string
  /** Strings pre-computed by a JS pluralization callback, indexed by count. */
  values?: string[]
}

/** Resolved Android notification grouping texts. */
export interface NativeNotificationGroupingTexts {
  groupTitle?: NativeNotificationGroupText
  groupText?: NativeNotificationGroupText
}

/** Resolved Android notification grouping configuration. */
export interface NativeNotificationsGrouping {
  enabled: boolean
  mode: NotificationGroupingMode
  texts?: NativeNotificationGroupingTexts
}

/** Resolved live progress options for one transfer. Its presence on a request turns the Live Activity (iOS) or Live Update (Android) on. */
export interface NativeLiveActivityOptions {
  /** Heading shown on the lock screen. Defaults to the destination file name. */
  title?: string
  /** Progress text template with `{transferred}`, `{total}`, `{percent}` and `{fileName}` placeholders. */
  progressTemplate?: string
}

/** Native request describing a single file download. */
export interface NativeDownloadRequest {
  /** Caller-assigned unique identifier used to track and reattach the task. */
  id: string
  /** HTTP or HTTPS URL to download. */
  url: string
  /** Absolute destination file path on disk. Parent directories are created automatically. */
  destination: string
  /** Per-request HTTP headers already merged and normalized by JS. */
  headers?: Record<string, string>
  /** Serialized JSON transfer metadata persisted alongside the task across app restarts. */
  metadata?: string
  /** Per-download override controlling whether cellular networks are permitted. */
  allowsCellularAccess?: boolean
  /** Per-download override controlling whether metered networks are permitted. Defaults from cellular policy. */
  isAllowedOverMetered?: boolean
  /** Per-download override controlling whether roaming networks are permitted. Defaults from cellular policy. */
  isAllowedOverRoaming?: boolean
  /** Relative transfer priority. Defaults to `'normal'`. */
  priority?: DownloadPriority
  /** Per-task iOS data protection level override. */
  iosDataProtection?: IosDataProtection
  /** Maximum number of HTTP 3xx redirects to follow before failing the download task. */
  maxRedirects?: number
  /** Android notification title for this task. Defaults to `downloadTitle`, then the destination file name. */
  notificationTitle?: string
  /** Android notification group identifier used by notification grouping. */
  groupId?: string
  /** Android notification group display name shown as the group summary title. */
  groupName?: string
  /** Shows this download as an iOS Live Activity or an Android Live Update when set. */
  liveActivity?: NativeLiveActivityOptions
}

/** Platform-appropriate writable directories for storing downloaded files. */
export interface DownloadDirectories {
  /** Persistent user-visible/app documents directory. */
  documents: string
  /** System-managed caches directory. */
  caches: string
  /** Temporary directory for short-lived downloads. */
  temporary: string
}

/** Point-in-time native snapshot of a download task's persisted and live state. */
export interface NativeDownloadTaskSnapshot {
  id: string
  url: string
  destination: string
  state: DownloadState
  bytesDownloaded: number
  bytesTotal: number
  statusCode?: number
  metadata?: string
  error?: string
}

/** Emitted when the server responds and transfer begins. */
export interface DownloadBeginEvent {
  id: string
  expectedBytes: number
  statusCode: number
  headers: Record<string, string>
}

/** Emitted periodically as bytes are written to disk. */
export interface DownloadProgressEvent {
  id: string
  bytesDownloaded: number
  bytesTotal: number
  /** Fraction in `[0, 1]`, or `-1` when `bytesTotal` is unknown. */
  percent: number
}

/** Emitted once the downloaded file has been atomically moved to `location`. */
export interface DownloadCompleteEvent {
  id: string
  location: string
  bytesDownloaded: number
  bytesTotal: number
}

/** Emitted when a download fails with a network, HTTP, or filesystem error. */
export interface DownloadErrorEvent {
  id: string
  error: string
  errorCode?: number
}

/** Emitted whenever a task transitions to a new lifecycle state. */
export interface DownloadStateChangeEvent {
  id: string
  state: DownloadState
}

/** Native diagnostic, such as a failed task-records save; JS forwards it to `logCallback`. */
export interface NativeLogEvent {
  message: string
  /** Error domain and code only, never a file path. */
  error?: string
}

/** Lifecycle state of a background upload task. */
export type UploadState = 'PENDING' | 'UPLOADING' | 'PAUSED' | 'DONE' | 'FAILED' | 'STOPPED'

/** HTTP method used by a single-request upload task. */
export type UploadMethod = 'POST' | 'PUT' | 'PATCH'

/**
 * Request body encoding of an upload task: the raw file bytes, a multipart form-data body, or
 * `'parts'`, where ordered byte ranges of the file go to presigned part URLs one after another.
 */
export type UploadType = 'raw' | 'multipart' | 'parts'

/** Server response to one accepted part of a part upload. */
export interface UploadPartResult {
  /** 1-based part number, matching the part's position in `partUrls` (and the S3 part number). */
  partNumber: number
  /** HTTP status code of the part response (always 2xx for an accepted part). */
  responseCode: number
  /** Response body of the part response. */
  responseBody: string
  /** Response headers with lowercased names, such as `etag`. */
  responseHeaders: Record<string, string>
  /** Number of file bytes sent in this part. */
  bytes: number
}

/** Native request describing a background upload: raw, multipart form-data, or a part upload. */
export interface NativeUploadRequest {
  /** Caller-assigned unique identifier used to track and reattach the upload task. */
  id: string
  /** HTTP or HTTPS URL receiving the upload. For a part upload, the first part URL. */
  url: string
  /** Absolute path of the local file to upload (leading `file://` already stripped by JS). */
  source: string
  /** HTTP method. */
  method: UploadMethod
  /** Request body encoding. */
  uploadType: UploadType
  /** Per-request HTTP headers already merged and normalized by JS. */
  headers?: Record<string, string>
  /** MIME type of the file (raw `Content-Type` or the multipart file part `Content-Type`). */
  mimeType?: string
  /** Multipart form field name for the file part. */
  fieldName?: string
  /** Extra multipart string form fields sent before the file part. */
  parameters?: Record<string, string>
  /** Presigned part URLs of a part upload, in part order (`uploadType` `'parts'`). */
  partUrls?: string[]
  /** Bytes per part of a part upload. Defaults to the file size divided by the part count, rounded up. */
  partSize?: number
  /** Serialized JSON transfer metadata persisted alongside the task across app restarts. */
  metadata?: string
  /** Per-upload override controlling whether cellular networks are permitted. */
  allowsCellularAccess?: boolean
  /** Per-upload override controlling whether metered networks are permitted. Defaults from cellular policy. */
  isAllowedOverMetered?: boolean
  /** Per-upload override controlling whether roaming networks are permitted. Defaults from cellular policy. */
  isAllowedOverRoaming?: boolean
}

/** Point-in-time native snapshot of an upload task's persisted and live state. */
export interface NativeUploadTaskSnapshot {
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
  metadata?: string
  error?: string
  errorCode?: number
}

/** Emitted once when the upload request starts sending its body. */
export interface UploadBeginEvent {
  id: string
  expectedBytes: number
}

/** Emitted periodically as request body bytes are sent. */
export interface UploadProgressEvent {
  id: string
  bytesUploaded: number
  bytesTotal: number
  /** Fraction in `[0, 1]`, or `-1` when `bytesTotal` is unknown. */
  percent: number
}

/** Emitted once the server accepted the upload (every part, for a part upload) with a 2xx response. */
export interface UploadCompleteEvent {
  id: string
  /** Response status code (the last part's, for a part upload). */
  responseCode: number
  /** Response body (the last part's, for a part upload). */
  responseBody: string
  /** Response headers with lowercased names (the last part's, for a part upload). */
  responseHeaders: Record<string, string>
  bytesUploaded: number
  bytesTotal: number
  /** Every part's response, in part order, for a part upload. */
  parts?: UploadPartResult[]
}

/** Emitted when an upload fails with a network, HTTP, or filesystem error. */
export interface UploadErrorEvent {
  id: string
  error: string
  errorCode?: number
  /** HTTP status code when the server responded with a non-2xx status. */
  responseCode?: number
  /** Response body when the server responded with a non-2xx status. */
  responseBody?: string
}

/** Emitted whenever an upload task transitions to a new lifecycle state. */
export interface UploadStateChangeEvent {
  id: string
  state: UploadState
}

/** Native Nitro HybridObject driving OS background downloads on iOS and Android. */
@iOS({ language: 'swift', implementation: { className: 'HybridBackgroundDownloader' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridBackgroundDownloader' } })
export declare class BackgroundDownloader extends HybridObject {
  public constructor()

  setConfig(config: NativeDownloaderConfig): void
  getDirectories(): DownloadDirectories
  startDownload(request: NativeDownloadRequest): NativeDownloadTaskSnapshot
  pauseDownload(id: string): Promise<void>
  resumeDownload(id: string): Promise<void>
  stopDownload(id: string): Promise<void>
  getDownload(id: string): Promise<NativeDownloadTaskSnapshot | undefined>
  getExistingDownloadTasks(): Promise<NativeDownloadTaskSnapshot[]>
  completeHandler(jobId: string): void

  addOnBeginListener(listener: (event: DownloadBeginEvent) => void): ListenerSubscription
  addOnProgressListener(listener: (event: DownloadProgressEvent) => void): ListenerSubscription
  addOnCompleteListener(listener: (event: DownloadCompleteEvent) => void): ListenerSubscription
  addOnErrorListener(listener: (event: DownloadErrorEvent) => void): ListenerSubscription
  addOnStateChangeListener(listener: (event: DownloadStateChangeEvent) => void): ListenerSubscription
  addOnLogListener(listener: (event: NativeLogEvent) => void): ListenerSubscription

  startUpload(request: NativeUploadRequest): NativeUploadTaskSnapshot
  pauseUpload(id: string): Promise<void>
  resumeUpload(id: string): Promise<void>
  stopUpload(id: string): Promise<void>
  getUpload(id: string): Promise<NativeUploadTaskSnapshot | undefined>
  getExistingUploadTasks(): Promise<NativeUploadTaskSnapshot[]>
  completeUploadHandler(id: string): void

  addOnUploadBeginListener(listener: (event: UploadBeginEvent) => void): ListenerSubscription
  addOnUploadProgressListener(listener: (event: UploadProgressEvent) => void): ListenerSubscription
  addOnUploadCompleteListener(listener: (event: UploadCompleteEvent) => void): ListenerSubscription
  addOnUploadErrorListener(listener: (event: UploadErrorEvent) => void): ListenerSubscription
  addOnUploadStateChangeListener(listener: (event: UploadStateChangeEvent) => void): ListenerSubscription
}
