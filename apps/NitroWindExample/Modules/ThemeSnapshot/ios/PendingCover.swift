// PROTOTYPE, throw away: How the animated theme change works
// (https://github.com/Aris-ngoy/nitroui-libraries/issues/8).
internal import UIKit
internal import QuartzCore

/// Holds an explicit status bar style for as long as the cover is on screen.
final class CoverController: UIViewController {
  var barStyle: UIStatusBarStyle = .default { didSet { setNeedsStatusBarAppearanceUpdate() } }
  override var preferredStatusBarStyle: UIStatusBarStyle { barStyle }
}

/// A snapshot of the whole screen, shown in its own window above the status bar until finish().
@MainActor
enum PendingCover {
  private static let t0 = CACurrentMediaTime()
  private static var window: UIWindow?
  private static var mode = "fade"
  private static var origin = CGPoint(x: 0.5, y: 0.5)
  private static var duration: TimeInterval = 0.4
  private static var generation = 0

  static func mark(_ label: String) {
    NSLog("ThemeSnap +%dms %@", Int((CACurrentMediaTime() - t0) * 1000), label)
  }

  static func begin(mode: String, originX: Double, originY: Double, durationMs: Double) -> Bool {
    let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
    guard let scene, let key = scene.keyWindow ?? scene.windows.first else { mark("begin: no window"); return false }
    // The screen snapshot includes the status bar and any cover already showing, so an interruption
    // keeps exactly what is on screen now.
    let shot = key.screen.snapshotView(afterScreenUpdates: false)
    mark("begin: snapshot \(Int(key.bounds.width))x\(Int(key.bounds.height))")
    self.mode = mode; origin = CGPoint(x: originX, y: originY); duration = durationMs / 1000
    generation += 1
    window?.isHidden = true
    let cover = UIWindow(windowScene: scene)
    cover.windowLevel = .statusBar + 1
    cover.isUserInteractionEnabled = true // swallow taps during the transition
    let root = CoverController()
    // Keep the status bar the colour it has in the snapshot until the animation is halfway.
    root.barStyle = key.traitCollection.userInterfaceStyle == .dark ? .lightContent : .darkContent
    root.view.backgroundColor = .clear
    shot.frame = root.view.bounds
    shot.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    root.view.addSubview(shot)
    cover.rootViewController = root
    cover.isHidden = false
    window = cover
    mark("cover window shown")
    return true
  }

  static func finish() {
    guard let cover = window, let view = cover.rootViewController?.view else { mark("finish: no cover"); return }
    let gen = generation
    if let root = cover.rootViewController as? CoverController {
      let newStyle: UIStatusBarStyle = cover.traitCollection.userInterfaceStyle == .dark ? .lightContent : .darkContent
      DispatchQueue.main.asyncAfter(deadline: .now() + duration / 2) {
        guard gen == generation else { return }
        root.barStyle = newStyle
        mark("finish: status bar -> \(newStyle == .lightContent ? "light" : "dark") content")
      }
    }
    mark("finish: animating \(mode) \(Int(duration * 1000))ms")
    let done = {
      guard gen == generation else { return }
      cover.isHidden = true
      window = nil
      mark("finish: cover removed")
    }
    let bounds = view.bounds
    let center = CGPoint(x: origin.x * bounds.width, y: origin.y * bounds.height)
    switch mode {
    case "reveal":
      let maxR = hypot(max(center.x, bounds.width - center.x), max(center.y, bounds.height - center.y))
      let mask = CAShapeLayer()
      mask.frame = bounds
      mask.fillRule = .evenOdd
      func path(_ r: CGFloat) -> CGPath {
        let p = UIBezierPath(rect: bounds)
        p.append(UIBezierPath(arcCenter: center, radius: r, startAngle: 0, endAngle: .pi * 2, clockwise: true))
        return p.cgPath
      }
      mask.path = path(maxR)
      view.layer.mask = mask
      CATransaction.begin()
      CATransaction.setCompletionBlock { MainActor.assumeIsolated { done() } }
      let anim = CABasicAnimation(keyPath: "path")
      anim.fromValue = path(0.1)
      anim.toValue = path(maxR)
      anim.duration = duration
      anim.timingFunction = CAMediaTimingFunction(name: .easeOut)
      mask.add(anim, forKey: "reveal")
      CATransaction.commit()
    case "slide":
      let dx = origin.x > 0.5 ? -bounds.width : bounds.width
      UIView.animate(withDuration: duration, delay: 0, options: .curveEaseInOut) {
        view.transform = CGAffineTransform(translationX: dx, y: 0)
      } completion: { _ in done() }
    case "blur":
      let blur = UIVisualEffectView(effect: nil)
      blur.frame = bounds
      view.addSubview(blur)
      UIView.animate(withDuration: duration, delay: 0, options: .curveEaseOut) {
        blur.effect = UIBlurEffect(style: .regular)
        view.alpha = 0
      } completion: { _ in done() }
    default:
      UIView.animate(withDuration: duration, delay: 0, options: .curveEaseOut) {
        view.alpha = 0
      } completion: { _ in done() }
    }
  }
}
