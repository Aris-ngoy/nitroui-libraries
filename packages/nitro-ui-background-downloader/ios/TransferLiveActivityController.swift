internal import Foundation
internal import NitroBackgroundDownloaderLiveActivity

#if canImport(ActivityKit) && os(iOS)
internal import ActivityKit
#endif

/// Per-transfer Live Activity options, resolved by JS and persisted so a relaunch keeps them.
struct TransferLiveActivityRequest: Codable, Equatable {
  var title: String?
  var progressTemplate: String?
  var fileName: String
}

/// A transfer's state as the engine knows it, used to reattach after a relaunch.
struct TransferLiveActivitySnapshot {
  let id: String
  let phase: NitroTransferPhase
  let bytesTransferred: Double
  let bytesTotal: Double
}

extension DownloadState {
  /// The transfer-agnostic phase a Live Activity shows for this download state.
  var liveActivityPhase: NitroTransferPhase {
    switch self {
    case .pending:
      return .pending
    case .downloading:
      return .active
    case .paused:
      return .paused
    case .done:
      return .completed
    case .failed:
      return .failed
    case .stopped:
      return .stopped
    }
  }
}

/// Mirrors background transfers onto iOS Live Activities.
///
/// The engine calls five hooks: `register` (a transfer starts, with or without a Live Activity),
/// `progress`, `stateChanged`, `reattach` (after `getExisting…Tasks`) and `setUpdateInterval`.
/// Every hook hops onto a private serial queue and returns at once, so ActivityKit never blocks
/// or fails a transfer. Without iOS 16.1, without `NSSupportsLiveActivities`, or with Live
/// Activities turned off by the user, the hooks only keep bookkeeping and request nothing.
final class TransferLiveActivityController {
  static let shared = TransferLiveActivityController()

  private struct Key: Hashable {
    let kind: NitroTransferKind
    let id: String
  }

  private struct StoredEntry: Codable {
    let kind: NitroTransferKind
    let id: String
    let request: TransferLiveActivityRequest
  }

  private struct Tracked {
    var request: TransferLiveActivityRequest
    var phase: NitroTransferPhase = .pending
    var bytesTransferred: Double = 0
    var bytesTotal: Double = -1
    var throttle: NitroTransferActivityThrottle
    var pendingFlush: DispatchWorkItem?
    var lastSentState: NitroTransferActivityState?
    var lastStartAttempt: TimeInterval?
  }

  /// How long to wait before asking ActivityKit to start an activity again after it refused.
  private static let startRetryInterval: TimeInterval = 5

  private let queue = DispatchQueue(label: "com.margelo.nitro.backgrounddownloader.liveactivity")
  private var minInterval: TimeInterval = 1.0
  private var tracked: [Key: Tracked] = [:]
  /// Serializes ActivityKit's async calls per transfer, so an update never lands after its `end`.
  private var chains: [Key: Task<Void, Never>] = [:]

  private init() {
    queue.async { self.loadStore() }
  }

  // MARK: - Hooks

  /// Sets the minimum time between progress updates of one activity.
  func setUpdateInterval(milliseconds: Double) {
    guard milliseconds.isFinite, milliseconds >= 0 else { return }
    queue.async {
      self.minInterval = milliseconds / 1000
      for key in self.tracked.keys {
        self.tracked[key]?.throttle.minInterval = self.minInterval
      }
    }
  }

  /// A transfer was (re)created. `request == nil` means it has no Live Activity.
  func register(id: String, kind: NitroTransferKind, request: TransferLiveActivityRequest?) {
    queue.async {
      let key = Key(kind: kind, id: id)
      let previous = self.tracked.removeValue(forKey: key)
      previous?.pendingFlush?.cancel()
      guard let request else {
        if previous != nil {
          self.saveStore()
        }
        self.endActivities(for: key, finalState: nil, keepIfMatching: nil)
        return
      }
      self.tracked[key] = Tracked(request: request, throttle: NitroTransferActivityThrottle(minInterval: self.minInterval))
      self.saveStore()
      // Reuse a still-running activity for the same transfer and attributes; end any other.
      self.endActivities(for: key, finalState: nil, keepIfMatching: self.attributesValues(key: key, request: request))
    }
  }

  /// Bytes moved. Throttled to `minInterval`; the latest value is always delivered.
  func progress(id: String, kind: NitroTransferKind, bytesTransferred: Double, bytesTotal: Double) {
    queue.async {
      let key = Key(kind: kind, id: id)
      guard var entry = self.tracked[key], !entry.phase.isFinal else { return }
      entry.bytesTransferred = bytesTransferred
      entry.bytesTotal = bytesTotal
      self.tracked[key] = entry
      self.sendThrottled(key)
    }
  }

  /// The transfer changed state. Phase changes skip the throttle; final phases end the activity.
  func stateChanged(id: String, kind: NitroTransferKind, phase: NitroTransferPhase) {
    queue.async {
      let key = Key(kind: kind, id: id)
      guard var entry = self.tracked[key] else {
        if phase.isFinal {
          // An activity left over from a run whose options were lost still settles.
          self.endActivities(for: key, finalState: nil, keepIfMatching: nil)
        }
        return
      }
      entry.pendingFlush?.cancel()
      entry.pendingFlush = nil
      entry.phase = phase
      if phase == .completed, entry.bytesTotal > 0 {
        entry.bytesTransferred = entry.bytesTotal
      }
      self.tracked[key] = entry

      if phase.isFinal {
        let finalState = self.makeState(key: key, entry: entry)
        self.tracked.removeValue(forKey: key)
        self.saveStore()
        self.endActivities(for: key, finalState: finalState, keepIfMatching: nil)
      } else {
        self.send(key)
      }
    }
  }

  /// Rebinds transfers found after a relaunch to their activities, ends duplicates and orphans.
  func reattach(kind: NitroTransferKind, transfers: [TransferLiveActivitySnapshot]) {
    queue.async {
      let liveIds = Set(transfers.map(\.id))
      var storeChanged = false
      for key in self.tracked.keys where key.kind == kind && !liveIds.contains(key.id) {
        self.tracked.removeValue(forKey: key)?.pendingFlush?.cancel()
        storeChanged = true
      }

      self.reattachActivities(kind: kind, liveIds: liveIds)

      for transfer in transfers {
        let key = Key(kind: kind, id: transfer.id)
        guard var entry = self.tracked[key] ?? self.recoverEntry(key: key) else { continue }
        entry.pendingFlush?.cancel()
        entry.pendingFlush = nil
        entry.phase = transfer.phase
        entry.bytesTransferred = transfer.bytesTransferred
        entry.bytesTotal = transfer.bytesTotal
        entry.lastSentState = nil
        if transfer.phase.isFinal {
          let finalState = self.makeState(key: key, entry: entry)
          if self.tracked.removeValue(forKey: key) != nil { storeChanged = true }
          self.endActivities(for: key, finalState: finalState, keepIfMatching: nil)
        } else {
          if self.tracked[key] == nil { storeChanged = true }
          self.tracked[key] = entry
          self.send(key)
        }
      }
      if storeChanged {
        self.saveStore()
      }
    }
  }

  // MARK: - Sending

  private func sendThrottled(_ key: Key) {
    guard var entry = tracked[key] else { return }
    let now = ProcessInfo.processInfo.systemUptime
    switch entry.throttle.decide(now: now) {
    case .send:
      entry.pendingFlush?.cancel()
      entry.pendingFlush = nil
      tracked[key] = entry
      send(key)
    case .wait(let deadline):
      guard entry.pendingFlush == nil else { return }
      let work = DispatchWorkItem { [weak self] in
        guard let self else { return }
        self.tracked[key]?.pendingFlush = nil
        self.send(key)
      }
      entry.pendingFlush = work
      tracked[key] = entry
      queue.asyncAfter(deadline: .now() + max(0, deadline - now), execute: work)
    }
  }

  private func send(_ key: Key) {
    guard var entry = tracked[key] else { return }
    let state = makeState(key: key, entry: entry)
    let now = ProcessInfo.processInfo.systemUptime
    if state == entry.lastSentState { return }

    #if canImport(ActivityKit) && os(iOS)
    if #available(iOS 16.1, *) {
      if let activity = findActivity(for: key) {
        enqueue(key) {
          await Self.update(activity, state: state)
        }
        entry.lastSentState = state
        entry.throttle.markSent(now: now)
      } else if entry.phase == .active, canRetryStart(entry, now: now) {
        entry.lastStartAttempt = now
        if startActivity(key: key, request: entry.request, state: state) {
          entry.lastSentState = state
          entry.throttle.markSent(now: now)
        }
      }
    }
    #endif
    tracked[key] = entry
  }

  private func canRetryStart(_ entry: Tracked, now: TimeInterval) -> Bool {
    guard let last = entry.lastStartAttempt else { return true }
    return now - last >= Self.startRetryInterval
  }

  private func makeState(key: Key, entry: Tracked) -> NitroTransferActivityState {
    NitroTransferActivityState(
      phase: entry.phase,
      bytesTransferred: entry.bytesTransferred,
      bytesTotal: entry.bytesTotal,
      progressText: NitroTransferActivityFormatting.progressText(
        template: entry.request.progressTemplate,
        bytesTransferred: entry.bytesTransferred,
        bytesTotal: entry.bytesTotal,
        fileName: entry.request.fileName
      ),
      statusText: NitroTransferActivityFormatting.statusText(phase: entry.phase, kind: key.kind)
    )
  }

  private func attributesValues(key: Key, request: TransferLiveActivityRequest) -> (title: String, fileName: String) {
    let title = request.title.flatMap { $0.isEmpty ? nil : $0 } ?? request.fileName
    return (title, request.fileName)
  }

  private func enqueue(_ key: Key, _ operation: @escaping () async -> Void) {
    let previous = chains[key]
    chains[key] = Task {
      await previous?.value
      await operation()
    }
  }

  // MARK: - ActivityKit

  private func endActivities(
    for key: Key,
    finalState: NitroTransferActivityState?,
    keepIfMatching: (title: String, fileName: String)?
  ) {
    #if canImport(ActivityKit) && os(iOS)
    guard #available(iOS 16.1, *) else { return }
    for activity in runningActivities(for: key) {
      if let keep = keepIfMatching,
        activity.attributes.title == keep.title,
        activity.attributes.fileName == keep.fileName
      {
        continue
      }
      enqueue(key) {
        await Self.end(activity, state: finalState)
      }
    }
    #endif
  }

  private func recoverEntry(key: Key) -> Tracked? {
    #if canImport(ActivityKit) && os(iOS)
    guard #available(iOS 16.1, *), let activity = findActivity(for: key) else { return nil }
    let request = TransferLiveActivityRequest(
      title: activity.attributes.title,
      progressTemplate: nil,
      fileName: activity.attributes.fileName
    )
    return Tracked(request: request, throttle: NitroTransferActivityThrottle(minInterval: minInterval))
    #else
    return nil
    #endif
  }

  private func reattachActivities(kind: NitroTransferKind, liveIds: Set<String>) {
    #if canImport(ActivityKit) && os(iOS)
    guard #available(iOS 16.1, *) else { return }
    var seen = Set<String>()
    for activity in Activity<NitroTransferActivityAttributes>.activities
    where activity.attributes.kind == kind && Self.isRunning(activity) {
      let key = Key(kind: kind, id: activity.attributes.transferId)
      // The first activity per transfer is kept; later ones are duplicates.
      if !liveIds.contains(key.id) || !seen.insert(key.id).inserted {
        enqueue(key) {
          await Self.end(activity, state: nil, immediately: true)
        }
      }
    }
    #endif
  }

  #if canImport(ActivityKit) && os(iOS)
  @available(iOS 16.1, *)
  private func runningActivities(for key: Key) -> [Activity<NitroTransferActivityAttributes>] {
    Activity<NitroTransferActivityAttributes>.activities.filter {
      $0.attributes.kind == key.kind && $0.attributes.transferId == key.id && Self.isRunning($0)
    }
  }

  @available(iOS 16.1, *)
  private func findActivity(for key: Key) -> Activity<NitroTransferActivityAttributes>? {
    runningActivities(for: key).first
  }

  @available(iOS 16.1, *)
  private static func isRunning(_ activity: Activity<NitroTransferActivityAttributes>) -> Bool {
    switch activity.activityState {
    case .ended, .dismissed:
      return false
    default:
      return true
    }
  }

  @available(iOS 16.1, *)
  private func startActivity(key: Key, request: TransferLiveActivityRequest, state: NitroTransferActivityState) -> Bool {
    guard ActivityAuthorizationInfo().areActivitiesEnabled else { return false }
    let values = attributesValues(key: key, request: request)
    let attributes = NitroTransferActivityAttributes(
      transferId: key.id,
      kind: key.kind,
      title: values.title,
      fileName: values.fileName
    )
    do {
      if #available(iOS 16.2, *) {
        _ = try Activity.request(attributes: attributes, content: ActivityContent(state: state, staleDate: nil), pushType: nil)
      } else {
        _ = try Activity.request(attributes: attributes, contentState: state, pushType: nil)
      }
      return true
    } catch {
      // Backgrounded, over the system's activity limit, or not allowed: the transfer carries on.
      return false
    }
  }

  @available(iOS 16.1, *)
  private static func update(_ activity: Activity<NitroTransferActivityAttributes>, state: NitroTransferActivityState) async {
    if #available(iOS 16.2, *) {
      await activity.update(ActivityContent(state: state, staleDate: nil))
    } else {
      await activity.update(using: state)
    }
  }

  @available(iOS 16.1, *)
  private static func end(
    _ activity: Activity<NitroTransferActivityAttributes>,
    state: NitroTransferActivityState?,
    immediately: Bool = false
  ) async {
    let policy: ActivityUIDismissalPolicy = immediately || state == nil ? .immediate : .default
    if #available(iOS 16.2, *) {
      let content = state.map { ActivityContent(state: $0, staleDate: nil) }
      await activity.end(content, dismissalPolicy: policy)
    } else {
      await activity.end(using: state, dismissalPolicy: policy)
    }
  }
  #endif

  // MARK: - Persistence

  private func storeURL() -> URL {
    let fm = FileManager.default
    let base = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask).first ?? fm.temporaryDirectory
    let dir = base.appendingPathComponent("NitroBackgroundDownloader", isDirectory: true)
    if !fm.fileExists(atPath: dir.path) {
      try? fm.createDirectory(at: dir, withIntermediateDirectories: true)
    }
    return dir.appendingPathComponent("live-activities.json")
  }

  private func loadStore() {
    guard let data = try? Data(contentsOf: storeURL()),
      let entries = try? JSONDecoder().decode([StoredEntry].self, from: data)
    else { return }
    for entry in entries {
      let key = Key(kind: entry.kind, id: entry.id)
      if tracked[key] == nil {
        tracked[key] = Tracked(request: entry.request, throttle: NitroTransferActivityThrottle(minInterval: minInterval))
      }
    }
  }

  private func saveStore() {
    let entries = tracked.map { StoredEntry(kind: $0.key.kind, id: $0.key.id, request: $0.value.request) }
    guard let data = try? JSONEncoder().encode(entries) else { return }
    #if os(iOS)
    try? data.write(to: storeURL(), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    #else
    try? data.write(to: storeURL(), options: .atomic)
    #endif
  }
}

extension TransferLiveActivityRequest {
  /// The request for a download, or `nil` when the download has no Live Activity.
  init?(_ options: NativeLiveActivityOptions?, destination: String) {
    guard let options else { return nil }
    self.init(
      title: options.title,
      progressTemplate: options.progressTemplate,
      fileName: URL(fileURLWithPath: destination).lastPathComponent
    )
  }
}
