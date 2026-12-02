internal import NitroModules

final class HybridTouchProbe: HybridTouchProbeSpec {
  // UIKit has no public API for synthesizing touches, so harness files skip tap tests on iOS.
  func tapWindowFraction(fractionX _: Double, fractionY _: Double) throws -> any Promise<Bool> {
    Promise_bool.resolved(with: false)
  }
}
