#if canImport(ActivityKit) && os(iOS)
public import ActivityKit
#endif

/// The kind of background transfer a Live Activity tracks.
public enum NitroTransferKind: String, Codable, Hashable, Sendable {
  case download
  case upload
}

/// Transfer-agnostic lifecycle phase shown by a transfer Live Activity.
public enum NitroTransferPhase: String, Codable, Hashable, Sendable {
  /// Queued, waiting for a free transfer slot.
  case pending
  /// Bytes are moving.
  case active
  case paused
  case completed
  case failed
  case stopped

  /// Whether the transfer has finished and its Live Activity should end.
  public var isFinal: Bool {
    switch self {
    case .completed, .failed, .stopped:
      return true
    case .pending, .active, .paused:
      return false
    }
  }
}

/// The dynamic part of a transfer Live Activity: what changes while the transfer runs.
public struct NitroTransferActivityState: Codable, Hashable, Sendable {
  public var phase: NitroTransferPhase
  public var bytesTransferred: Double
  /// Expected total bytes, or `-1` when the server didn't send a length.
  public var bytesTotal: Double
  /// Rendered progress text, for example `"3.2 MB of 10 MB"`.
  public var progressText: String
  /// Short status label, for example `"Downloading"`, `"Paused"` or `"Downloaded"`.
  public var statusText: String

  public init(
    phase: NitroTransferPhase,
    bytesTransferred: Double,
    bytesTotal: Double,
    progressText: String,
    statusText: String
  ) {
    self.phase = phase
    self.bytesTransferred = bytesTransferred
    self.bytesTotal = bytesTotal
    self.progressText = progressText
    self.statusText = statusText
  }

  /// Fraction in `[0, 1]`, or `nil` when the total is unknown.
  public var fraction: Double? {
    if phase == .completed { return 1 }
    guard bytesTotal > 0 else { return nil }
    return min(1, max(0, bytesTransferred / bytesTotal))
  }
}

#if canImport(ActivityKit) && os(iOS)
/// ActivityKit attributes for a background download or upload.
///
/// Both the app (which starts and updates the activity) and its Widget Extension (which draws it)
/// link this type from the `NitroBackgroundDownloaderLiveActivity` product, so they agree on its shape.
@available(iOS 16.1, *)
public struct NitroTransferActivityAttributes: ActivityAttributes {
  public typealias ContentState = NitroTransferActivityState

  /// The caller-assigned transfer id. Used to find the activity again after a relaunch.
  public var transferId: String
  public var kind: NitroTransferKind
  /// Heading shown on the lock screen. Defaults to the file name.
  public var title: String
  /// Name of the file being transferred.
  public var fileName: String

  public init(transferId: String, kind: NitroTransferKind, title: String, fileName: String) {
    self.transferId = transferId
    self.kind = kind
    self.title = title
    self.fileName = fileName
  }
}
#endif
