internal import NitroModules

// PROTOTYPE, throw away (issue #8).
final class HybridThemeSnapshot: HybridThemeSnapshotSpec {
  func begin(mode: String, originX: Double, originY: Double, durationMs: Double) throws -> any Promise<Bool> {
    let ok = MainActor.assumeIsolated { PendingCover.begin(mode: mode, originX: originX, originY: originY, durationMs: durationMs) }
    return Promise_bool.resolved(with: ok)
  }
  func finish() throws { MainActor.assumeIsolated { PendingCover.finish() } }
  func mark(label: String) throws { MainActor.assumeIsolated { PendingCover.mark("js: \(label)") } }
}
