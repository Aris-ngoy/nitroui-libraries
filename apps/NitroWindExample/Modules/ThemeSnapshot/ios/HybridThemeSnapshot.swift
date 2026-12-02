internal import NitroModules

// PROTOTYPE: Android only. iOS stubs keep the module compiling.
final class HybridThemeSnapshot: HybridThemeSnapshotSpec {
  func begin(mode: String, originX: Double, originY: Double, durationMs: Double) throws -> Promise<Bool> {
    return Promise.resolved(withResult: false)
  }
  func finish() throws {}
  func mark(label: String) throws {}
}
