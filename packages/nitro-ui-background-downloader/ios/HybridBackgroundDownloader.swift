internal import Foundation
internal import NitroModules

final class HybridBackgroundDownloader: HybridBackgroundDownloaderSpec {
  private let engine = BackgroundDownloaderEngine.shared

  func setConfig(config: NativeDownloaderConfig) throws {
    engine.setConfig(config)
  }

  func getDirectories() throws -> DownloadDirectories {
    engine.getDirectories()
  }

  func startDownload(request: NativeDownloadRequest) throws -> NativeDownloadTaskSnapshot {
    try engine.startDownload(request)
  }

  func pauseDownload(id: String) throws -> any Promise<Void> {
    let promise = Promise_void.pending()
    engine.pauseDownload(id: id) { result in
      switch result {
      case .success:
        promise.resolve(result: ())
      case .failure(let error):
        promise.reject(error: error)
      }
    }
    return promise
  }

  func resumeDownload(id: String) throws -> any Promise<Void> {
    let promise = Promise_void.pending()
    engine.resumeDownload(id: id) { result in
      switch result {
      case .success:
        promise.resolve(result: ())
      case .failure(let error):
        promise.reject(error: error)
      }
    }
    return promise
  }

  func stopDownload(id: String) throws -> any Promise<Void> {
    let promise = Promise_void.pending()
    engine.stopDownload(id: id) { result in
      switch result {
      case .success:
        promise.resolve(result: ())
      case .failure(let error):
        promise.reject(error: error)
      }
    }
    return promise
  }

  func getDownload(id: String) throws -> any Promise<NativeDownloadTaskSnapshot?> {
    let snapshot = engine.getDownload(id: id)
    return Promise___NitroBackgroundDownloader__SwiftContainer_swift__Optional___NitroBackgroundDownloader__NativeDownloadTaskSnapshot_.resolved(
      with: snapshot
    )
  }

  func getExistingDownloadTasks() throws -> any Promise<[NativeDownloadTaskSnapshot]> {
    let promise =
      Promise___NitroBackgroundDownloader__SwiftContainer_swift__Array___NitroBackgroundDownloader__NativeDownloadTaskSnapshot_.pending()
    engine.getExistingDownloadTasks { snapshots in
      promise.resolve(result: snapshots)
    }
    return promise
  }

  func completeHandler(jobId: String) throws {
    engine.completeHandler(jobId: jobId)
  }

  func addOnBeginListener(listener: any Callback<DownloadBeginEvent, Void>) throws -> ListenerSubscription {
    engine.addBeginListener(listener)
  }

  func addOnProgressListener(listener: any Callback<DownloadProgressEvent, Void>) throws -> ListenerSubscription {
    engine.addProgressListener(listener)
  }

  func addOnCompleteListener(listener: any Callback<DownloadCompleteEvent, Void>) throws -> ListenerSubscription {
    engine.addCompleteListener(listener)
  }

  func addOnErrorListener(listener: any Callback<DownloadErrorEvent, Void>) throws -> ListenerSubscription {
    engine.addErrorListener(listener)
  }

  func addOnStateChangeListener(listener: any Callback<DownloadStateChangeEvent, Void>) throws -> ListenerSubscription {
    engine.addStateChangeListener(listener)
  }

  func addOnLogListener(listener: any Callback<NativeLogEvent, Void>) throws -> ListenerSubscription {
    engine.addLogListener(listener)
  }

  // MARK: - Uploads (#68)

  private var uploader: BackgroundUploaderEngine { BackgroundUploaderEngine.shared }

  func startUpload(request: NativeUploadRequest) throws -> NativeUploadTaskSnapshot {
    try uploader.startUpload(request)
  }

  func pauseUpload(id: String) throws -> any Promise<Void> {
    let promise = Promise_void.pending()
    uploader.pauseUpload(id: id) { result in
      switch result {
      case .success:
        promise.resolve(result: ())
      case .failure(let error):
        promise.reject(error: error)
      }
    }
    return promise
  }

  func resumeUpload(id: String) throws -> any Promise<Void> {
    let promise = Promise_void.pending()
    uploader.resumeUpload(id: id) { result in
      switch result {
      case .success:
        promise.resolve(result: ())
      case .failure(let error):
        promise.reject(error: error)
      }
    }
    return promise
  }

  func stopUpload(id: String) throws -> any Promise<Void> {
    let promise = Promise_void.pending()
    uploader.stopUpload(id: id) { result in
      switch result {
      case .success:
        promise.resolve(result: ())
      case .failure(let error):
        promise.reject(error: error)
      }
    }
    return promise
  }

  func getUpload(id: String) throws -> any Promise<NativeUploadTaskSnapshot?> {
    Promise___NitroBackgroundDownloader__SwiftContainer_swift__Optional___NitroBackgroundDownloader__NativeUploadTaskSnapshot_.resolved(
      with: uploader.getUpload(id: id)
    )
  }

  func getExistingUploadTasks() throws -> any Promise<[NativeUploadTaskSnapshot]> {
    let promise =
      Promise___NitroBackgroundDownloader__SwiftContainer_swift__Array___NitroBackgroundDownloader__NativeUploadTaskSnapshot_.pending()
    uploader.getExistingUploadTasks { snapshots in
      promise.resolve(result: snapshots)
    }
    return promise
  }

  func completeUploadHandler(id: String) throws {
    uploader.completeUploadHandler(id: id)
  }

  func addOnUploadBeginListener(listener: any Callback<UploadBeginEvent, Void>) throws -> ListenerSubscription {
    uploader.addBeginListener(listener)
  }

  func addOnUploadProgressListener(listener: any Callback<UploadProgressEvent, Void>) throws -> ListenerSubscription {
    uploader.addProgressListener(listener)
  }

  func addOnUploadCompleteListener(listener: any Callback<UploadCompleteEvent, Void>) throws -> ListenerSubscription {
    uploader.addCompleteListener(listener)
  }

  func addOnUploadErrorListener(listener: any Callback<UploadErrorEvent, Void>) throws -> ListenerSubscription {
    uploader.addErrorListener(listener)
  }

  func addOnUploadStateChangeListener(
    listener: any Callback<UploadStateChangeEvent, Void>
  ) throws -> ListenerSubscription {
    uploader.addStateChangeListener(listener)
  }
}
