import { createBackgroundDownloader } from './downloader'
import { BackgroundDownloader } from './specs/BackgroundDownloader.nitro'
import type {
  BackgroundDownloaderConfig,
  DownloadBeginEvent,
  DownloadCompleteEvent,
  DownloadDirectories,
  DownloadErrorEvent,
  DownloadEvent,
  DownloadOptions,
  DownloadPriority,
  DownloadProgressEvent,
  DownloadState,
  DownloadStateChangeEvent,
  DownloadTask,
  DownloadTaskSnapshot,
  Headers,
  IosDataProtection,
  LiveActivityConfig,
  LiveActivityOptions,
  LogCallback,
  NotificationGroupingMode,
  NotificationGroupingTexts,
  NotificationGroupText,
  NotificationsGroupingConfig,
  NotificationTexts,
  TransferMetadata,
  Unsubscribe,
} from './types'

let nativeInstance: BackgroundDownloader | undefined

function getNativeDownloader(): BackgroundDownloader {
  nativeInstance ??= new BackgroundDownloader()
  return nativeInstance
}

const defaultDownloader = createBackgroundDownloader(getNativeDownloader)

/** Configures global defaults for the shared background downloader session. */
export function setConfig(config: BackgroundDownloaderConfig): void {
  defaultDownloader.setConfig(config)
}

/** Lazily-resolved platform writable directories (`documents`, `caches`, `temporary`). */
export const directories: DownloadDirectories = defaultDownloader.directories

/** Returns platform-appropriate writable directories (`documents`, `caches`, `temporary`). */
export function getDirectories(): DownloadDirectories {
  return defaultDownloader.getDirectories()
}

/**
 * Creates a background download task in `PENDING` state without starting native I/O.
 * Attach event listeners and call `.start()` to begin the transfer.
 */
export function createDownloadTask(options: DownloadOptions): DownloadTask {
  return defaultDownloader.createDownloadTask(options)
}

/** Reattaches to existing in-flight, paused, or background-completed download tasks after app launch. */
export function getExistingDownloadTasks(): Promise<DownloadTask[]> {
  return defaultDownloader.getExistingDownloadTasks()
}

/** Signals to the OS (iOS background URLSession) that JS has finished handling a background wakeup. */
export function completeHandler(jobId: string): void {
  defaultDownloader.completeHandler(jobId)
}

/** Returns a tracked `DownloadTask` by its `id`, if created or reattached in this session. */
export function getDownload(id: string): DownloadTask | undefined {
  return defaultDownloader.getDownload(id)
}

/** Returns all currently active (`PENDING`, `DOWNLOADING`, or `PAUSED`) download tasks. */
export function getActiveDownloads(): DownloadTask[] {
  return defaultDownloader.getActiveDownloads()
}

/** Pauses all currently started `DOWNLOADING` or `PENDING` download tasks. */
export function pauseAllDownloads(): Promise<void> {
  return defaultDownloader.pauseAllDownloads()
}

/** Resumes all currently `PAUSED` download tasks. */
export function resumeAllDownloads(): Promise<void> {
  return defaultDownloader.resumeAllDownloads()
}

/** Stops all active (`PENDING`, `DOWNLOADING`, or `PAUSED`) download tasks and removes partial files. */
export function stopAllDownloads(): Promise<void> {
  return defaultDownloader.stopAllDownloads()
}

/** Subscribes to all events emitted by any download task. */
export function onDownloadEvent(listener: (event: DownloadEvent) => void): Unsubscribe {
  return defaultDownloader.onDownloadEvent(listener)
}

export type {
  BackgroundDownloaderConfig,
  DownloadBeginEvent,
  DownloadCompleteEvent,
  DownloadDirectories,
  DownloadErrorEvent,
  DownloadEvent,
  DownloadOptions,
  DownloadPriority,
  DownloadProgressEvent,
  DownloadState,
  DownloadStateChangeEvent,
  DownloadTask,
  DownloadTaskSnapshot,
  Headers,
  IosDataProtection,
  LiveActivityConfig,
  LiveActivityOptions,
  LogCallback,
  NotificationGroupingMode,
  NotificationGroupingTexts,
  NotificationGroupText,
  NotificationsGroupingConfig,
  NotificationTexts,
  TransferMetadata,
  Unsubscribe,
}
