internal import Foundation
internal import NitroModules

final class HybridThemeCover: HybridThemeCoverSpec {
  var isSyncCaptureSupported: Bool {
    true
  }

  func captureCoverSync(style: String, durationMs: Double) throws -> Bool {
    MainActor.assumeIsolated {
      ThemeCoverController.capture(style: style, durationMs: durationMs)
    }
  }

  func captureCoverAsync(style: String, durationMs: Double) throws -> any Promise<Bool> {
    let ok = try captureCoverSync(style: style, durationMs: durationMs)
    return Promise_bool.resolved(with: ok)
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
}
