package com.margelo.nitro.backgrounddownloader

import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.Promise

/** Android Nitro HybridObject implementation backed by [BackgroundDownloaderEngine]. */
class HybridBackgroundDownloader : HybridBackgroundDownloaderSpec() {
  override fun configure(config: NativeDownloaderConfig) {
    BackgroundDownloaderEngine.configure(config)
  }

  override fun getDirectories(): DownloadDirectories = BackgroundDownloaderEngine.getDirectories()

  override fun startDownload(request: NativeDownloadRequest): DownloadTaskSnapshot =
    BackgroundDownloaderEngine.startDownload(request)

  override fun pauseDownload(id: String): Promise<Unit> =
    Promise.async {
      BackgroundDownloaderEngine.pauseDownload(id)
    }

  override fun resumeDownload(id: String): Promise<Unit> =
    Promise.async {
      BackgroundDownloaderEngine.resumeDownload(id)
    }

  override fun cancelDownload(id: String): Promise<Unit> =
    Promise.async {
      BackgroundDownloaderEngine.cancelDownload(id)
    }

  override fun getDownload(id: String): Promise<DownloadTaskSnapshot?> =
    Promise.async {
      BackgroundDownloaderEngine.getDownload(id)
    }

  override fun checkForExistingDownloads(): Promise<Array<DownloadTaskSnapshot>> =
    Promise.async {
      BackgroundDownloaderEngine.checkForExistingDownloads()
    }

  override fun completeHandler(jobId: String) {
    BackgroundDownloaderEngine.completeHandler(jobId)
  }

  override fun addOnBeginListener(
    listener: Callback<(event: DownloadBeginEvent) -> Unit>
  ): ListenerSubscription = BackgroundDownloaderEngine.addBeginListener(listener)

  override fun addOnProgressListener(
    listener: Callback<(event: DownloadProgressEvent) -> Unit>
  ): ListenerSubscription = BackgroundDownloaderEngine.addProgressListener(listener)

  override fun addOnCompleteListener(
    listener: Callback<(event: DownloadCompleteEvent) -> Unit>
  ): ListenerSubscription = BackgroundDownloaderEngine.addCompleteListener(listener)

  override fun addOnErrorListener(
    listener: Callback<(event: DownloadErrorEvent) -> Unit>
  ): ListenerSubscription = BackgroundDownloaderEngine.addErrorListener(listener)

  override fun addOnStateChangeListener(
    listener: Callback<(event: DownloadStateChangeEvent) -> Unit>
  ): ListenerSubscription = BackgroundDownloaderEngine.addStateChangeListener(listener)

  companion object : HybridBackgroundDownloaderSpec.Companion {
    override fun constructor() = HybridBackgroundDownloader()
  }
}
