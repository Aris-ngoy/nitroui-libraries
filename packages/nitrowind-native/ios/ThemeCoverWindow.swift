internal import Foundation
internal import QuartzCore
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
  private static var style: String = "fade"
  private static var origin: CGPoint?
  private static var direction: String = "left"
  private static var duration: TimeInterval = 0.4
  private static var generation = 0
  private static var pendingFinish: (() -> Void)?

  static var isActive: Bool {
    window != nil
  }

  static func capture(
    style: String,
    durationMs: Double,
    originX: Double?,
    originY: Double?,
    direction: String?
  ) -> Bool {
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
    self.style = style
    if let x = originX, let y = originY, x.isFinite, y.isFinite {
      self.origin = CGPoint(x: x, y: y)
    } else {
      self.origin = nil
    }
    self.direction = direction ?? "left"
    self.duration = max(0, durationMs) / 1000.0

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
    let currentStyle = style
    let currentOrigin = origin
    let currentDirection = direction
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

    let bounds = view.bounds
    switch currentStyle {
    case "circle":
      let center = currentOrigin ?? CGPoint(x: bounds.midX, y: bounds.midY)
      let maxR = hypot(
        max(abs(center.x), abs(bounds.width - center.x)),
        max(abs(center.y), abs(bounds.height - center.y))
      )
      let mask = CAShapeLayer()
      mask.frame = bounds
      mask.fillRule = .evenOdd

      func makeHolePath(radius: CGFloat) -> CGPath {
        let path = UIBezierPath(rect: bounds)
        path.append(
          UIBezierPath(
            arcCenter: center,
            radius: radius,
            startAngle: 0,
            endAngle: .pi * 2,
            clockwise: true
          )
        )
        return path.cgPath
      }

      mask.path = makeHolePath(radius: maxR)
      view.layer.mask = mask

      CATransaction.begin()
      CATransaction.setCompletionBlock {
        MainActor.assumeIsolated {
          complete()
        }
      }
      let anim = CABasicAnimation(keyPath: "path")
      anim.fromValue = makeHolePath(radius: 0.1)
      anim.toValue = makeHolePath(radius: maxR)
      anim.duration = currentDuration
      anim.timingFunction = CAMediaTimingFunction(name: .easeOut)
      mask.add(anim, forKey: "circleReveal")
      CATransaction.commit()

    case "slide":
      let dx = currentDirection == "right" ? bounds.width : -bounds.width
      UIView.animate(
        withDuration: currentDuration,
        delay: 0,
        options: [.curveEaseInOut]
      ) {
        view.transform = CGAffineTransform(translationX: dx, y: 0)
      } completion: { _ in
        MainActor.assumeIsolated {
          complete()
        }
      }

    case "blur":
      // Blur the old frame, then cross-fade to the new one while the blur clears, so the cover never
      // leaves a blurred frame behind. The effect view blurs everything below it, including the app window.
      let blur = UIVisualEffectView(effect: nil)
      blur.frame = bounds
      blur.autoresizingMask = [.flexibleWidth, .flexibleHeight]
      let snapshot = view.subviews.first
      view.addSubview(blur)
      let half = currentDuration / 2.0
      UIView.animate(withDuration: half, delay: 0, options: [.curveEaseIn]) {
        blur.effect = UIBlurEffect(style: .systemUltraThinMaterial)
      } completion: { _ in
        MainActor.assumeIsolated {
          guard gen == generation else { return }
          UIView.animate(withDuration: half, delay: 0, options: [.curveEaseOut]) {
            blur.effect = nil
            snapshot?.alpha = 0
          } completion: { _ in
            MainActor.assumeIsolated {
              complete()
            }
          }
        }
      }

    default:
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
