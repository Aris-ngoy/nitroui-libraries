internal import Foundation
internal import NitroModules
internal import UIKit

final class HybridReducedMotion: HybridReducedMotionSpec {
  private var listeners: [UUID: (Bool) -> Void] = [:]
  private var observer: (any NSObjectProtocol)?

  override init() throws {
    try super.init()
    observer = NotificationCenter.default.addObserver(
      forName: UIAccessibility.reduceMotionStatusDidChangeNotification,
      object: nil,
      queue: .main
    ) { [weak self] _ in
      self?.emit(UIAccessibility.isReduceMotionEnabled)
    }
  }

  deinit {
    if let observer {
      NotificationCenter.default.removeObserver(observer)
    }
  }

  func isReducedMotionEnabled() throws -> Bool {
    UIAccessibility.isReduceMotionEnabled
  }

  func addOnReducedMotionChangedListener(listener: any Callback<Bool, Void>) throws -> ListenerSubscription {
    let id = UUID()
    listeners[id] = { reducedMotion in
      do {
        try listener.callSync(reducedMotion)
      } catch {
        // Ignore callback errors if the JS listener has already been torn down.
      }
    }
    return ListenerSubscription(remove: .native { [weak self] in
      self?.listeners.removeValue(forKey: id)
    })
  }

  private func emit(_ reducedMotion: Bool) {
    let currentListeners = Array(listeners.values)
    for listener in currentListeners {
      listener(reducedMotion)
    }
  }
}
