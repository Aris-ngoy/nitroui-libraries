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
}

/** HTTP headers map; set a header value to `null` in per-task options to strip a global default. */
export type Headers = Record<string, string | null>

/** Caller-owned structured JSON metadata persisted alongside a transfer across reattachment. */
export type TransferMetadata = Record<string, unknown>

/** Diagnostic logging callback receiving sanitized log tags, messages, and arguments. */
export type LogCallback = (tag: string, message: string, ...args: unknown[]) => void

/** iOS Live Activity options for a transfer. Live Activities need iOS 16.1+ and a host Widget Extension. */
export interface LiveActivityOptions {
  /** Shows the transfer as a Live Activity on the lock screen and in the Dynamic Island. Defaults to `false`. */
  enabled?: boolean
  /** Heading shown on the lock screen. Defaults to the destination file name. */
  title?: string
  /**
   * Progress text template. `{transferred}`, `{total}`, `{percent}` and `{fileName}` are replaced.
   * Defaults to `'{transferred} of {total}'`, or `'{transferred}'` when the size is unknown.
   */
  progressTemplate?: string
}

/** Global iOS Live Activity configuration passed to `setConfig`. */
export interface LiveActivityConfig extends LiveActivityOptions {
  /** Minimum interval in milliseconds between progress updates of one activity. At least `250`. Defaults to `1000`. */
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
  /** iOS Live Activity defaults for every download. Off unless `enabled` is `true`. Ignored on Android. */
  liveActivity?: LiveActivityConfig
  /** Enables sanitized diagnostic logging. Defaults to `false`. */
  isLogsEnabled?: boolean
  /** Custom callback receiving sanitized diagnostic logs when `isLogsEnabled` is `true`. */
  logCallback?: LogCallback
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
  /**
   * Per-task iOS Live Activity override, merged over the `setConfig` defaults.
   * `true` or `false` only turns it on or off. Ignored on Android.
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
