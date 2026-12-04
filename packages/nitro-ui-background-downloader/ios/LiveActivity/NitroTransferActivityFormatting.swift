public import Foundation

/// Builds the text a transfer Live Activity shows. Pure, so the app and a custom widget agree.
public enum NitroTransferActivityFormatting {
  /// Default progress template: `"3.2 MB of 10 MB"`.
  public static let defaultProgressTemplate = "{transferred} of {total}"

  /// Renders `template`, replacing `{transferred}`, `{total}`, `{percent}` and `{fileName}`.
  ///
  /// An unknown total (`bytesTotal <= 0`) renders `{total}` and `{percent}` as `"…"`, and the
  /// default template drops to the transferred bytes alone.
  public static func progressText(
    template: String?,
    bytesTransferred: Double,
    bytesTotal: Double,
    fileName: String
  ) -> String {
    let knownTotal = bytesTotal > 0
    let resolvedTemplate: String
    if let template, !template.isEmpty {
      resolvedTemplate = template
    } else {
      resolvedTemplate = knownTotal ? defaultProgressTemplate : "{transferred}"
    }
    let percent: String
    if knownTotal {
      let fraction = min(1, max(0, bytesTransferred / bytesTotal))
      percent = "\(Int((fraction * 100).rounded(.down)))%"
    } else {
      percent = "…"
    }
    return resolvedTemplate
      .replacingOccurrences(of: "{transferred}", with: formatBytes(bytesTransferred))
      .replacingOccurrences(of: "{total}", with: knownTotal ? formatBytes(bytesTotal) : "…")
      .replacingOccurrences(of: "{percent}", with: percent)
      .replacingOccurrences(of: "{fileName}", with: fileName)
  }

  /// Default status label for a phase, for example `"Downloading"` or `"Uploaded"`.
  public static func statusText(phase: NitroTransferPhase, kind: NitroTransferKind) -> String {
    switch (phase, kind) {
    case (.pending, _):
      return "Waiting"
    case (.active, .download):
      return "Downloading"
    case (.active, .upload):
      return "Uploading"
    case (.paused, _):
      return "Paused"
    case (.completed, .download):
      return "Downloaded"
    case (.completed, .upload):
      return "Uploaded"
    case (.failed, _):
      return "Failed"
    case (.stopped, _):
      return "Stopped"
    }
  }

  /// Formats a byte count the way Files does, for example `"3.2 MB"`.
  public static func formatBytes(_ bytes: Double) -> String {
    let formatter = ByteCountFormatter()
    formatter.countStyle = .file
    formatter.allowedUnits = [.useBytes, .useKB, .useMB, .useGB]
    return formatter.string(fromByteCount: Int64(max(0, bytes)))
  }
}

/// Decides when a progress update may reach ActivityKit.
///
/// ActivityKit rate-limits Live Activity updates, so progress is sent at most once per
/// `minInterval`. A throttled update is not dropped: the caller schedules it for `deadline`, so
/// the bar settles on the latest value. Phase changes bypass the throttle.
public struct NitroTransferActivityThrottle: Sendable {
  public enum Decision: Equatable, Sendable {
    /// Send now.
    case send
    /// Send at this time, unless another update supersedes it.
    case wait(until: TimeInterval)
  }

  public var minInterval: TimeInterval
  public private(set) var lastSentAt: TimeInterval?

  public init(minInterval: TimeInterval) {
    self.minInterval = minInterval
  }

  /// Returns whether a progress update at `now` may be sent.
  public func decide(now: TimeInterval) -> Decision {
    guard let lastSentAt else { return .send }
    let deadline = lastSentAt + minInterval
    return now >= deadline ? .send : .wait(until: deadline)
  }

  /// Records that an update was sent at `now`.
  public mutating func markSent(now: TimeInterval) {
    lastSentAt = now
  }
}
