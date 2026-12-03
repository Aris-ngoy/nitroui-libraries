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
}
