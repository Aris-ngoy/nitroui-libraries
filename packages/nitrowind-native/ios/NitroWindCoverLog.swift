internal import Foundation
#if DEBUG
internal import os
#endif

/// Dev-only diagnostics for the theme-transition cover. Debug builds log one line per capture, finish,
/// fallback and instant switch; release builds compile every call to nothing.
///
/// Read with: `xcrun simctl spawn booted log stream --predicate 'category == "NitroWindCover"'`
enum CoverLog {
  #if DEBUG
  private static let logger = Logger(
    subsystem: Bundle.main.bundleIdentifier ?? "nitrowind",
    category: "NitroWindCover"
  )
  #endif

  @inline(__always)
  static func log(_ message: @autoclosure () -> String) {
    #if DEBUG
    let text = message()
    // `notice` is the default level, so `log stream` shows it without `--level`.
    logger.notice("\(text, privacy: .public)")
    #endif
  }

  /// Step detail (scene and window state at capture, cover windows shown and hidden), at debug level,
  /// so `log stream` shows it only with `--level debug`.
  @inline(__always)
  static func debug(_ message: @autoclosure () -> String) {
    #if DEBUG
    let text = message()
    logger.debug("\(text, privacy: .public)")
    #endif
  }

  static func ms(_ seconds: TimeInterval) -> String {
    "\(Int((seconds * 1000).rounded())) ms"
  }
}
