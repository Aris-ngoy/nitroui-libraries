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
  private static var request = CoverRequest(
    style: .fade,
    durationMs: 400,
    originX: nil,
    originY: nil,
    direction: .left
  )
  private static var generation = 0
  private static var pendingFinish: (() -> Void)?
  // Dev diagnostics only: when the current cover was captured and when its finish animation started.
  private static var capturedAt: CFTimeInterval = 0
  private static var finishStartedAt: CFTimeInterval?

  /// Test-only: what the most recent capture did. `none` before the first capture, then `captured` or
  /// `failed: <reason>`.
  private(set) static var lastCaptureOutcome = "none"

  static var isActive: Bool {
    window != nil
  }

  /// Clamps the duration, drops a partial or non-finite origin, and defaults the direction to left.
  private static func normalize(_ request: CoverRequest) -> CoverRequest {
    let x = request.originX.flatMap { $0.isFinite ? $0 : nil }
    let y = request.originY.flatMap { $0.isFinite ? $0 : nil }
    let hasOrigin = x != nil && y != nil
    return CoverRequest(
      style: request.style,
      durationMs: max(0, request.durationMs),
      originX: hasOrigin ? x : nil,
      originY: hasOrigin ? y : nil,
      direction: request.direction ?? .left
    )
  }

  static func capture(_ requested: CoverRequest) -> Bool {
    let style = requested.style
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    let scene = scenes.first(where: { $0.activationState == .foregroundActive }) ?? scenes.first
    CoverLog.debug(
      "capture request gen=\(generation + 1) style=\(style) scenes=\(scenes.count) "
        + "scene=\(scene.map { "\($0.activationState.rawValue)" } ?? "none") "
        + "keyWindow=\(scene?.keyWindow != nil) windows=\(scene?.windows.count ?? 0) "
        + "dark=\(scene?.traitCollection.userInterfaceStyle == .dark) coverOnScreen=\(window != nil)"
    )
    guard let scene, let key = scene.keyWindow ?? scene.windows.first else {
      CoverLog.log("instant: no window scene or key window to snapshot, capture skipped (style=\(style))")
      lastCaptureOutcome = "failed: no window scene or key window"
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
    request = normalize(requested)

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
    lastCaptureOutcome = "captured"
    CoverLog.debug(
      "cover window shown gen=\(generation) level=\(cover.windowLevel.rawValue) "
        + "replaced a cover=\(previousWindow != nil)"
    )

    #if DEBUG
    capturedAt = CACurrentMediaTime()
    finishStartedAt = nil
    var details = "capture style=\(style) duration=\(CoverLog.ms(request.durationMs / 1000.0))"
    if let x = request.originX, let y = request.originY {
      details += " origin=(\(Int(x.rounded())), \(Int(y.rounded())))"
    }
    if let direction = requested.direction {
      details += " direction=\(direction)"
    }
    if previousWindow != nil {
      details += " (interrupts a cover still on screen)"
    }
    CoverLog.log(details)
    #endif
    return true
  }

  static func finish(completion: @escaping () -> Void) {
    CoverLog.debug(
      "finish request gen=\(generation) coverOnScreen=\(window != nil) "
        + "dark=\(window?.traitCollection.userInterfaceStyle == .dark)"
    )
    guard let cover = window, let view = cover.rootViewController?.view else {
      CoverLog.log("finish: no cover on screen, nothing to animate")
      completion()
      return
    }

    let previousFinish = pendingFinish
    pendingFinish = completion
    previousFinish?()

    let gen = generation
    let current = request
    let currentStyle = current.style
    let currentDuration = current.durationMs / 1000.0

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

    #if DEBUG
    let finishStart = CACurrentMediaTime()
    finishStartedAt = finishStart
    CoverLog.log(
      "finish start style=\(currentStyle) duration=\(CoverLog.ms(currentDuration)) "
        + "(\(CoverLog.ms(finishStart - capturedAt)) after capture)"
    )
    #endif

    let complete = {
      guard gen == generation else { return }
      #if DEBUG
      let now = CACurrentMediaTime()
      CoverLog.log(
        "finish style=\(currentStyle) elapsed=\(CoverLog.ms(now - finishStart)) "
          + "(\(CoverLog.ms(now - capturedAt)) since capture)"
      )
      finishStartedAt = nil
      #endif
      cover.isHidden = true
      window = nil
      CoverLog.debug("cover window hidden (finish) gen=\(gen)")
      let callback = pendingFinish
      pendingFinish = nil
      callback?()
    }

    if currentDuration <= 0 {
      CoverLog.log("instant: duration is 0 ms, cover removed without animating")
      complete()
      return
    }

    let bounds = view.bounds
    switch currentStyle {
    case .circle:
      let center =
        if let x = current.originX, let y = current.originY {
          CGPoint(x: x, y: y)
        } else {
          CGPoint(x: bounds.midX, y: bounds.midY)
        }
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

    case .slide:
      let dx = current.direction == .right ? bounds.width : -bounds.width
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

    case .blur:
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

    case .fade:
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
    #if DEBUG
    if window != nil {
      let now = CACurrentMediaTime()
      let phase =
        finishStartedAt.map { "finish animation running for \(CoverLog.ms(now - $0))" }
        ?? "finish not started"
      CoverLog.log(
        "instant: cover cancelled from JS \(CoverLog.ms(now - capturedAt)) after capture (\(phase)); "
          + "see the JS log for the reason"
      )
    }
    finishStartedAt = nil
    #endif
    generation += 1
    CoverLog.debug("cover window hidden (cancel) gen=\(generation) coverOnScreen=\(window != nil)")
    window?.isHidden = true
    window = nil
    let callback = pendingFinish
    pendingFinish = nil
    callback?()
  }
}
