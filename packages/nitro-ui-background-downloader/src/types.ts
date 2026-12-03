import type {
  DownloadBeginEvent,
  DownloadCompleteEvent,
  DownloadDirectories,
  DownloadErrorEvent,
  DownloadPriority,
  DownloadProgressEvent,
  DownloadState,
  DownloadStateChangeEvent,
  DownloadTaskSnapshot,
  NativeDownloaderConfig,
  NativeDownloadRequest,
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
  DownloadTaskSnapshot,
}

/** Configuration for the shared background downloader session. */
export type BackgroundDownloaderConfig = NativeDownloaderConfig

/** Options for starting a new background file download. */
export type DownloadOptions = NativeDownloadRequest

/** Function that removes a previously registered event subscription. */
export type Unsubscribe = () => void

/** Discriminated union of all events emitted across background downloads. */
export type DownloadEvent =
  | ({ readonly type: 'begin' } & DownloadBeginEvent)
  | ({ readonly type: 'progress' } & DownloadProgressEvent)
  | ({ readonly type: 'done' } & DownloadCompleteEvent)
  | ({ readonly type: 'error' } & DownloadErrorEvent)
  | ({ readonly type: 'stateChange' } & DownloadStateChangeEvent)

/** Fluent handle representing an active, paused, or reattached background download. */
export interface DownloadTask {
  readonly id: string
  readonly url: string
  readonly destination: string
  readonly metadata: string | undefined
  readonly state: DownloadState
  readonly bytesDownloaded: number
  readonly bytesTotal: number
  readonly statusCode: number | undefined
  readonly errorMessage: string | undefined
  /**
   * Lazily-created promise that resolves with the completion event when the download finishes,
   * or rejects if the download fails or is cancelled.
   */
  readonly completion: Promise<DownloadCompleteEvent>
  /** Registers a listener invoked when the server responds and data transfer starts. */
  begin(handler: (event: DownloadBeginEvent) => void): this
  /** Registers a listener invoked periodically as bytes are written to disk. */
  progress(handler: (event: DownloadProgressEvent) => void): this
  /** Registers a listener invoked once the file has been moved to its destination. */
  done(handler: (event: DownloadCompleteEvent) => void): this
  /** Registers a listener invoked if the download fails. */
  error(handler: (event: DownloadErrorEvent) => void): this
  /** Registers a listener invoked whenever the task's lifecycle state changes. */
  stateChange(handler: (event: DownloadStateChangeEvent) => void): this
  /** Pauses the download while preserving resume data on disk where supported. */
  pause(): Promise<void>
  /** Resumes a paused or interrupted download. */
  resume(): Promise<void>
  /** Cancels the download and removes any temporary or partial files. */
  cancel(): Promise<void>
  /** Refreshes the task's state from native storage and returns the latest snapshot. */
  refresh(): Promise<DownloadTaskSnapshot | undefined>
}
