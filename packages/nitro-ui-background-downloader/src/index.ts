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
  Unsubscribe,
} from './types'

let nativeInstance: BackgroundDownloader | undefined

function getNativeDownloader(): BackgroundDownloader {
  nativeInstance ??= new BackgroundDownloader()
  return nativeInstance
}

const defaultDownloader = createBackgroundDownloader(getNativeDownloader)

/** Configures the shared background downloader session before starting transfers. */
export function configureBackgroundDownloader(config: BackgroundDownloaderConfig): void {
  defaultDownloader.configure(config)
}

/** Returns platform-appropriate writable directories (`documents`, `caches`, `temporary`). */
export function getDirectories(): DownloadDirectories {
  return defaultDownloader.getDirectories()
}

/** Starts a new background download and returns a fluent `DownloadTask` handle. */
export function download(options: DownloadOptions): DownloadTask {
  return defaultDownloader.download(options)
}

/** Reattaches to existing in-flight or paused background downloads after an app restart. */
export function checkForExistingDownloads(): Promise<DownloadTask[]> {
  return defaultDownloader.checkForExistingDownloads()
}

/** Signals to the OS (iOS background URLSession) that JS has finished handling a background wakeup. */
export function completeHandler(jobId: string): void {
  defaultDownloader.completeHandler(jobId)
}

/** Returns a previously started or reattached `DownloadTask` by its `id`, if tracked. */
export function getDownload(id: string): DownloadTask | undefined {
  return defaultDownloader.getDownload(id)
}

/** Returns all currently active (`pending`, `running`, or `paused`) download tasks. */
export function getActiveDownloads(): DownloadTask[] {
  return defaultDownloader.getActiveDownloads()
}

/** Pauses all currently running or pending downloads. */
export function pauseAll(): Promise<void> {
  return defaultDownloader.pauseAll()
}

/** Resumes all currently paused downloads. */
export function resumeAll(): Promise<void> {
  return defaultDownloader.resumeAll()
}

/** Cancels all active downloads and removes partial files. */
export function cancelAll(): Promise<void> {
  return defaultDownloader.cancelAll()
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
  Unsubscribe,
}
