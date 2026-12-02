internal import NitroModules

final class HybridTouchProbe: HybridTouchProbeSpec {
  // UIKit has no public API for synthesizing touches, so harness files skip tap tests on iOS.
  func tapWindowFraction(fractionX _: Double, fractionY _: Double) throws -> any Promise<Bool> {
    Promise_bool.resolved(with: false)
  }

  // The transition-loop script drives Android only.
  func listenForDiagTheme(listener _: any Callback<(String, String), Void>) throws -> Bool {
    false
  }

  func isVerboseTransitionLogging() throws -> Bool {
    false
  }
}
