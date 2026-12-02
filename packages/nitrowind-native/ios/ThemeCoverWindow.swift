internal import Foundation
internal import UIKit

/// Holds an explicit status-bar style for as long as the snapshot cover is on screen.
final class ThemeCoverViewController: UIViewController {
  var barStyle: UIStatusBarStyle = .default {
    didSet {
      setNeedsStatusBarAppearanceUpdate()
    }
  }

  override var preferredStatusBarStyle: UIStatusBarStyle {
    barStyle
  }
}

/// Manages a full-screen snapshot cover window shown above the status bar during theme switches.
@MainActor
enum ThemeCoverController {
  private static var window: UIWindow?
  private static var duration: TimeInterval = 0.4
  private static var generation = 0
  private static var pendingFinish: (() -> Void)?

  static var isActive: Bool {
    window != nil
  }

  static func capture(style _: String, durationMs: Double) -> Bool {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    let scene = scenes.first(where: { $0.activationState == .foregroundActive }) ?? scenes.first
    guard let scene, let key = scene.keyWindow ?? scene.windows.first else {
      return false
    }

    // Snapshot the screen without waiting for screen updates so it captures the status bar
    // and any cover window already on screen (smooth interruption).
    let snapshot = key.screen.snapshotView(afterScreenUpdates: false)

    // Preserve the status-bar style currently visible in the snapshot until halfway through finish().
    let initialBarStyle: UIStatusBarStyle
    if let existingRoot = window?.rootViewController as? ThemeCoverViewController {
      initialBarStyle = existingRoot.barStyle
    } else {
      initialBarStyle = key.traitCollection.userInterfaceStyle == .dark ? .lightContent : .darkContent
    }

    // Supersede any in-flight finish animation without removing the old cover before the snapshot.
    generation += 1
    let previousFinish = pendingFinish
    pendingFinish = nil
    previousFinish?()

    let previousWindow = window
    duration = max(0, durationMs) / 1000.0

    let cover = UIWindow(windowScene: scene)
    cover.windowLevel = .statusBar + 1
    cover.isUserInteractionEnabled = true

    let root = ThemeCoverViewController()
    root.barStyle = initialBarStyle
    root.view.backgroundColor = .clear
    snapshot.frame = root.view.bounds
    snapshot.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    root.view.addSubview(snapshot)

    cover.rootViewController = root
    cover.isHidden = false

    previousWindow?.isHidden = true
    window = cover
    return true
  }

  static func finish(completion: @escaping () -> Void) {
    guard let cover = window, let view = cover.rootViewController?.view else {
      completion()
      return
    }

    let previousFinish = pendingFinish
    pendingFinish = completion
    previousFinish?()

    let gen = generation
    let currentDuration = duration

    if let root = cover.rootViewController as? ThemeCoverViewController {
      let targetStyle: UIStatusBarStyle =
        cover.traitCollection.userInterfaceStyle == .dark ? .lightContent : .darkContent
      if currentDuration <= 0 {
        root.barStyle = targetStyle
      } else {
        DispatchQueue.main.asyncAfter(deadline: .now() + currentDuration / 2.0) {
          guard gen == generation else { return }
          root.barStyle = targetStyle
        }
      }
    }

    let complete = {
      guard gen == generation else { return }
      cover.isHidden = true
      window = nil
      let callback = pendingFinish
      pendingFinish = nil
      callback?()
    }

    if currentDuration <= 0 {
      complete()
      return
    }

    UIView.animate(
      withDuration: currentDuration,
      delay: 0,
      options: [.curveEaseOut]
    ) {
      view.alpha = 0
    } completion: { _ in
      MainActor.assumeIsolated {
        complete()
      }
    }
  }

  static func cancel() {
    generation += 1
    window?.isHidden = true
    window = nil
    let callback = pendingFinish
    pendingFinish = nil
    callback?()
  }
}
