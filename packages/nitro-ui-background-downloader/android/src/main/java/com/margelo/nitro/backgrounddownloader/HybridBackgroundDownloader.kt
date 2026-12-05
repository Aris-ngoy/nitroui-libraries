package com.margelo.nitro.backgrounddownloader

import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.Promise

/** Android Nitro HybridObject implementation backed by [BackgroundDownloaderEngine]. */
class HybridBackgroundDownloader : HybridBackgroundDownloaderSpec() {
  override fun setConfig(config: NativeDownloaderConfig) {
    BackgroundDownloaderEngine.setConfig(config)
  }

  override fun getDirectories(): DownloadDirectories = BackgroundDownloaderEngine.getDirectories()

  override fun startDownload(request: NativeDownloadRequest): NativeDownloadTaskSnapshot =
    BackgroundDownloaderEngine.startDownload(request)

  override fun pauseDownload(id: String): Promise<Unit> =
    Promise.async {
      BackgroundDownloaderEngine.pauseDownload(id)
    }

  override fun resumeDownload(id: String): Promise<Unit> =
    Promise.async {
      BackgroundDownloaderEngine.resumeDownload(id)
    }

  override fun stopDownload(id: String): Promise<Unit> =
    Promise.async {
      BackgroundDownloaderEngine.stopDownload(id)
    }

  override fun getDownload(id: String): Promise<NativeDownloadTaskSnapshot?> =
    Promise.async {
      BackgroundDownloaderEngine.getDownload(id)
    }

  override fun getExistingDownloadTasks(): Promise<Array<NativeDownloadTaskSnapshot>> =
    Promise.async {
      BackgroundDownloaderEngine.getExistingDownloadTasks()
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

  override fun addOnLogListener(
    listener: Callback<(event: NativeLogEvent) -> Unit>
  ): ListenerSubscription = BackgroundDownloaderEngine.addLogListener(listener)

  // MARK: - Uploads (#68)

  override fun startUpload(request: NativeUploadRequest): NativeUploadTaskSnapshot =
    BackgroundUploaderEngine.startUpload(request)

  override fun pauseUpload(id: String): Promise<Unit> =
    Promise.async {
      BackgroundUploaderEngine.pauseUpload(id)
    }

  override fun resumeUpload(id: String): Promise<Unit> =
    Promise.async {
      BackgroundUploaderEngine.resumeUpload(id)
    }

  override fun stopUpload(id: String): Promise<Unit> =
    Promise.async {
      BackgroundUploaderEngine.stopUpload(id)
    }

  override fun getUpload(id: String): Promise<NativeUploadTaskSnapshot?> =
    Promise.async {
      BackgroundUploaderEngine.getUpload(id)
    }

  override fun getExistingUploadTasks(): Promise<Array<NativeUploadTaskSnapshot>> =
    Promise.async {
      BackgroundUploaderEngine.getExistingUploadTasks()
    }

  override fun completeUploadHandler(id: String) {
    BackgroundUploaderEngine.completeUploadHandler(id)
  }

  override fun addOnUploadBeginListener(
    listener: Callback<(event: UploadBeginEvent) -> Unit>
  ): ListenerSubscription = BackgroundUploaderEngine.addBeginListener(listener)

  override fun addOnUploadProgressListener(
    listener: Callback<(event: UploadProgressEvent) -> Unit>
  ): ListenerSubscription = BackgroundUploaderEngine.addProgressListener(listener)

  override fun addOnUploadCompleteListener(
    listener: Callback<(event: UploadCompleteEvent) -> Unit>
  ): ListenerSubscription = BackgroundUploaderEngine.addCompleteListener(listener)

  override fun addOnUploadErrorListener(
    listener: Callback<(event: UploadErrorEvent) -> Unit>
  ): ListenerSubscription = BackgroundUploaderEngine.addErrorListener(listener)

  override fun addOnUploadStateChangeListener(
    listener: Callback<(event: UploadStateChangeEvent) -> Unit>
  ): ListenerSubscription = BackgroundUploaderEngine.addStateChangeListener(listener)

  companion object : HybridBackgroundDownloaderSpec.Companion {
    override fun constructor() = HybridBackgroundDownloader()
  }
}
