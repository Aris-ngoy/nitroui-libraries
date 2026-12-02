internal import Foundation
internal import NitroModules

final class HybridThemeCover: HybridThemeCoverSpec {
  var isSyncCaptureSupported: Bool {
    true
  }

  func captureCoverSync(request: CoverRequest) throws -> Bool {
    MainActor.assumeIsolated {
      ThemeCoverController.capture(request)
    }
  }

  func captureCoverAsync(request: CoverRequest) throws -> any Promise<Bool> {
    Promise_bool.resolved(with: try captureCoverSync(request: request))
  }

  func finishCover() throws -> any Promise<Void> {
    let promise = Promise_void.pending()
    MainActor.assumeIsolated {
      ThemeCoverController.finish {
        promise.resolve(result: ())
      }
    }
    return promise
  }

  func cancelCover() throws {
    MainActor.assumeIsolated {
      ThemeCoverController.cancel()
    }
  }

  func isCoverActive() throws -> Bool {
    MainActor.assumeIsolated {
      ThemeCoverController.isActive
    }
  }

  func lastCaptureOutcome() throws -> String {
    MainActor.assumeIsolated {
      ThemeCoverController.lastCaptureOutcome
    }
  }
}
