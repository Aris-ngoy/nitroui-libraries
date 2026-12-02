# NitroUI platform APIs: window size, orientation, reduced motion, font scale, snapshots

Research for issue #2. Sources are the installed packages `nitro-ui-core`, `nitro-ui-renderer`, `nitro-ui-glass`, `nitro-ui-navigation` and `nitro-ui-runtime` at **0.2.1** (`node_modules/<pkg>/...`), and upstream [margelo/nitro-ui `main`](https://github.com/margelo/nitro-ui) (0.3.0 as of 2026-12-02). Every spec and implementation file cited below is byte-identical on upstream `main`, so the answers hold for 0.3.0 too. Paths are relative to `node_modules/`.

## Summary

| Need | NitroUI API | Change event | iOS | Android |
|---|---|---|---|---|
| Root view size | `ViewController.view.getFrame()` | `ViewController.addOnSizeChangedListener` | yes | yes |
| Screen size | `Window.screen.size` (`Screen`) | none | `UIScreen.bounds` | content view size, not the physical screen |
| Orientation | none | none | derive from size | derive from size |
| Reduce motion | none | none | no | no |
| Font / content-size scale | none | none | Dynamic Type ignored | system `fontScale` applied to `Text` implicitly |
| Color scheme | `Appearance.getColorScheme` | `addOnColorSchemeChangedListener` | yes | yes (after Activity recreation) |
| View/window snapshot (bitmap) | none | n/a | no | no |
| Animate overlay views | `View.animate` / `animateSpring` → `Animator`; `AnimationFrameScheduler` | n/a | yes | yes |
| Masking | `MaskedView` (first child is the alpha mask) | n/a | yes | yes |

## 1. Window and screen size

- **`Screen`** has `size`, `displayScale`, `brightness`, all read-only, with no listener (`nitro-ui-renderer/src/specs/Screen.nitro.ts`). You reach it through `Window.screen` (`src/specs/Window.nitro.ts`).
  - iOS: `size` is `UIScreen.bounds`, in points. It follows the interface orientation, but it is the whole screen, not the window, so it is wrong in iPad split view and Slide Over (`Sources/NitroUIRenderer/HybridScreen.swift`).
  - Android: `size` is the size of the Activity's `android.R.id.content` view, in dp, not the physical display (`android/src/main/java/com/margelo/nitro/renderer/HybridScreen.kt`).
  - `HybridWindow.screen` returns a new `HybridScreen` on each access, on both platforms (`Sources/NitroUIRenderer/HybridWindow.swift`, `android/.../HybridWindow.kt`).
- **Root view size, with a change event: `ViewController.addOnSizeChangedListener(listener: (Size) => void): ListenerSubscription`** (`src/specs/ViewController.nitro.ts`). The initial value comes from `ViewController.view.getFrame()`.
  - iOS: emitted from `viewDidLayoutSubviews`, only when `view.bounds.size` changes (`Sources/NitroUIRenderer/CustomViewController.swift`, `SizeListeners.swift`). This covers rotation, split view and window resizing.
  - Android: emitted from an `addOnLayoutChangeListener` on the root `NitroViewGroup` when width or height changes (`android/.../HybridViewController.kt`, lines 34-55).
  - JS reaches the controller through `useRootContext()` (`src/hooks/useRootContext.ts`). Navigation screens also expose `readonly viewController: ViewController` (`nitro-ui-navigation/src/specs/NavigationScreen.nitro.ts`).
  - Unlike `useSafeAreaInsets` (`src/hooks/useSafeAreaInsets.ts`), there is **no `useWindowDimensions`-style hook**.
- Safe-area insets have `ViewController.addOnSafeAreaInsetsChangedListener` and `useSafeAreaInsets()`.

## 2. Orientation

There is **no orientation API on either platform**. The only orientation code in these packages is EXIF image orientation and list scroll direction. Grepping `nitro-ui-core`, `-renderer`, `-glass`, `-navigation`, `-runtime` and `-layout`, and upstream's file tree, finds nothing else. Derive portrait or landscape from the root view size (`height >= width`), which is what Tailwind's `portrait:` and `landscape:` media queries measure anyway (viewport aspect).

On Android, rotation recreates the Activity: the example app's `AndroidManifest.xml` declares no `configChanges`. The JS runtime survives in a `ViewModel` (`nitro-ui-runtime/android/.../NitroActivity.kt`, "runtime survives Activity recreation"), and the root view re-lays out, which fires the size listener.

## 3. Reduce motion

**There is no API.** Nothing reads `UIAccessibility.isReduceMotionEnabled`, `reduceMotionStatusDidChangeNotification`, `Settings.Global.ANIMATOR_DURATION_SCALE` or `ValueAnimator.areAnimatorsEnabled()`, on 0.2.1 or upstream `main`. `motion-reduce:` and `motion-safe:` need a small native module, for example in a new nitrowind native package:

- iOS: `UIAccessibility.isReduceMotionEnabled` plus `UIAccessibility.reduceMotionStatusDidChangeNotification`.
- Android: `Settings.Global.getFloat(resolver, ANIMATOR_DURATION_SCALE, 1f) == 0f` plus a `ContentObserver` on that URI. API 33+ also offers `ValueAnimator.areAnimatorsEnabled()`.

Side note: on Android, NitroUI's own `Animator` uses `ValueAnimator`, so it already respects the system animator scale. iOS's `UIViewPropertyAnimator` ignores the Reduce Motion setting.

## 4. Font / content-size scale

**There is no API to read the scale and no change event.**

- iOS: `Label` builds `UIFont.systemFont(ofSize:weight:)` with no `UIFontMetrics` scaling (`Sources/NitroUIRenderer/Components/HybridLabel.swift`, line 103). Text ignores Dynamic Type.
- Android: `Label` converts `fontSize` with `TypedValue.COMPLEX_UNIT_SP`, so the system font scale applies implicitly. It re-applies the scale in `onActivityAttached`, which runs after the Activity recreation that a font-scale change causes (`android/.../HybridLabel.kt`, lines 24-31).
- Consequence: platforms already disagree. A nitrowind `text-*` size behaves differently on each platform unless nitrowind compensates, and reading the scale needs native code: `UIApplication.preferredContentSizeCategory` / `UIFontMetrics` on iOS, `Configuration.fontScale` on Android.

## 5. Color scheme: `Appearance.setColorScheme`

Spec: `src/specs/Appearance.nitro.ts`. JS wrapper: `src/Appearance.ts`. Hook: `src/hooks/useColorScheme.ts`, which uses `useSyncExternalStore` over one shared native listener.

- **The call itself is synchronous**, a plain void method on both platforms. **It does not re-render anything by itself.** The JS wrapper only clears its per-task cache (`taskColorScheme = undefined`) and does not notify subscribers. Components re-render only when the **native listener fires**, through `subscribeToColorScheme` in `src/Appearance.ts`.
- **iOS** (`Sources/NitroUIRenderer/HybridAppearance.swift`, `SplashScreenWindow.swift`):
  - It sets `overrideUserInterfaceStyle` on **every** window of every connected scene, and stores the value in `SplashScreenWindow.userInterfaceStyle` so windows created later inherit it.
  - The listener is driven by `SplashScreenWindow`'s trait-change hook: `registerForTraitChanges` on iOS 17+, `traitCollectionDidChange` on iOS 16. That hook posts `NitroUIColorSchemeDidChange`. So **the listener fires only if the effective style actually changes**. For example, `'auto'` while the system is already in the target style does not fire it.
  - It fires from UIKit's trait update, not from inside `setColorScheme`, so callers should treat it as asynchronous. Not verified on device: whether UIKit delivers it before `setColorScheme` returns.
  - Only windows NitroUI created (`SplashScreenWindow`) post the notification. A plain `UIWindow` added by another module does not, although `setColorScheme` still overrides its style.
  - `getColorScheme()` reads `scene.windows.first.traitCollection` and throws before the first window exists.
- **Android** (`android/.../HybridAppearance.kt`, `nitro-ui-runtime/android/.../NitroActivity.kt`, `AndroidHost.kt`):
  - It calls `AppCompatDelegate.setDefaultNightMode(...)`, which **recreates the Activity**. The JS runtime and the view tree survive.
  - The listener fires from `onActivityAttached` of the new Activity, only if the scheme differs from the last one seen. It is **asynchronous**, at least one Activity recreation later.
  - Until then, `getColorScheme()` returns the **old** value, because it reads `AndroidHost.context.resources.configuration.uiMode`.
- Both platforms: the override is not persisted; it lasts until the process ends (JSDoc in `src/Appearance.ts`).

## 6. Snapshots

**NitroUI has no view or window snapshot API**, on 0.2.1 or upstream `main`. The names that look relevant are not image snapshots:

- `NativeListSnapshot.swift` is a diffable-data-source snapshot.
- `AnimationSnapshot.kt` captures property values for `Animator` on Android.
- `Image` / `ImageFactory` (`src/specs/Image/*.nitro.ts`) can build images from files, resources, symbols, raw pixels or encoded data, but cannot capture a view.

## 7. Animating an overlay with NitroUI alone

- **`View.animate(duration, curve, animations)` and `View.animateSpring(duration, dampingRatio, animations)`** return an `Animator` with `startAnimation(afterDelay?)`, `pauseAnimation()` and `stopAnimation(withoutFinishing?)` (`src/specs/View.nitro.ts`, `src/specs/Animations/Animator.nitro.ts`, `AnimationCurve.ts`: Linear, EaseIn, EaseOut, EaseInOut).
  - iOS wraps `UIViewPropertyAnimator`. The JS `animations` callback runs synchronously inside the animation block, so any UIKit-animatable property set there animates (`Sources/NitroUIRenderer/Animations/View+Animations.swift`, `HybridAnimator.swift`).
  - Android runs the callback, diffs before and after property snapshots, and interpolates them with a `ValueAnimator` or `SpringAnimation`. It animates alpha, translation, scale, rotation, frame, background color, border and corner radius (`android/.../HybridAnimator.kt`, `AnimationSnapshot.kt`). Nested captures throw on Android.
  - There is no completion callback on `Animator`. Use a timer or `AnimationFrameScheduler` to know when it ends.
- **`AnimationFrameScheduler`** (`nitro-ui-core/src/specs/AnimationFrameScheduler.nitro.ts`) provides `requestAnimationFrame` and `cancelAnimationFrame`, backed by `CADisplayLink` on iOS (`Sources/NitroUICore/AnimationFrameDisplayLink.swift`, `HybridAnimationFrameScheduler.swift`) and `Choreographer.postFrameCallback` on Android (`android/.../HybridAnimationFrameScheduler.kt`). It is enough to drive per-frame JS animation of `opacity`, `setTranslation`, `setScale` and similar.
- **`MaskedView`**: the first child is an alpha mask for the other children (`src/specs/MaskedView.nitro.ts`). iOS sets `view.mask = firstChild` (`Components/HybridMaskedView.swift`). Android composites the mask with `PorterDuff DST_IN` (`android/.../MaskedViewGroup.kt`).
  - A circular reveal **of NitroUI content** is therefore possible without native code: a round mask child (`cornerRadius`) animated with `setScale`.
  - Not verified on device: that a mask child's transform animates on Android without forcing an invalidate.
- **The limit**: these tools animate views that NitroUI renders. They cannot show the *old* frame after the theme has changed, because there is no snapshot (section 6). Animating a NitroUI overlay alone gives fades and wipes of new content, not a reveal of new-over-old.

## 8. What a separate native Nitro module needs (as in reference `HybridNativeThemeTransition.swift`)

The reference ([Aris-ngoy/NitroWind `packages/nitro-wind/ios/HybridNativeThemeTransition.swift`](https://github.com/Aris-ngoy/NitroWind/blob/main/packages/nitro-wind/ios/HybridNativeThemeTransition.swift)) is iOS-only. It works in four steps:

1. It finds the key window and takes `snapshotView(afterScreenUpdates: false)`.
2. It puts the snapshot in a new `UIWindow` at `.statusBar + 1` with user interaction off.
3. It calls the JS `preAnimationCallback` and sets `overrideUserInterfaceStyle` on the key window.
4. On the next run-loop tick, it animates the overlay: an alpha fade, a translate, a `CAShapeLayer` even-odd mask whose `path` animates for the circle reveal, or a `UIVisualEffectView` for blur. Then it removes the overlay. A 2-second safety timeout cleans up orphans.

For a NitroUI port, a separate package (precedent: `nitro-ui-glass` and `nitro-ui-navigation` depend on `nitro-ui-renderer`) needs:

- **Package wiring**:
  - Specs written with `nitro-core` decorators: `@iOS({ language: 'swift', implementation: { className } })` and `@Android({ language: 'kotlin', ... })`. They can import `View`, `Window`, `ViewController` and `Image` types from `'nitro-ui-renderer/hybrids'`, as `nitro-ui-glass/src/specs/NativeLiquidGlassView.nitro.ts` and `nitro-ui-navigation/src/specs/NavigationScreen.nitro.ts` do.
  - A `nitro.json`, nitrogen-generated bindings, and a `Package.swift` depending on `nitro-core`. Add `nitro-ui-renderer` too if it touches NitroUI types (see `nitro-ui-glass/Package.swift`).
  - Callbacks are `any Callback<...>` with `callSync`, not React Native Nitro closures.
- **Threading**: JS and UIKit share the main thread (`Sources/NitroUIRenderer/SizeListeners.swift`: "UIKit layout and JavaScript access this registry on the main thread"). The Android `Animator` also calls JS synchronously on the UI thread. So a native method can snapshot **synchronously** in the JS call, with no `DispatchQueue.main.async` hop and no race with a React commit.
- **Finding the window, iOS**:
  - Either find it as the reference does (`UIApplication.shared.connectedScenes` → key window),
  - or accept a NitroUI `Window` / `View` from JS and cast it to the renderer's **public** protocols: `Window { var window: UIWindow }` (`Sources/NitroUIRenderer/Window.swift`) and `View { var view: ViewType }` (`Components/View.swift`).
- **Finding the window, Android**: `AndroidHost.activity` is public (`android/.../AndroidHost.kt`); use `activity.window.decorView`, or a NitroUI view's `NativeView.nativeState.view` (`android/.../ViewState.kt`, line 428). `HybridWindow` does not expose its Android window.
- **Snapshot**:
  - iOS: `snapshotView(afterScreenUpdates: false)` or `UIGraphicsImageRenderer` + `drawHierarchy`.
  - Android: `PixelCopy.request(window, bitmap, ...)` (API 26+, asynchronous, and captures `SurfaceView` and hardware layers), or `View.drawToBitmap()`, which is synchronous but misses hardware-only content.
  - Optionally return it as a NitroUI `Image`: `HybridImage` is public on iOS (`public init(uiImage:)`, `Components/Image/HybridImage.swift`) and Android (`constructor(bitmap: Bitmap)`, `android/.../HybridImage.kt`). JS could then also show it in a NitroUI `ImageView`.
- **Overlay**:
  - iOS: a new `UIWindow` above the NitroUI window, as in the reference, or a subview of the key window.
  - Android: an `ImageView` added to `decorView` (a `FrameLayout`) above content, or a `WindowManager` overlay.
- **Mask animation**:
  - iOS: `CAShapeLayer` path animation, as in the reference.
  - Android: a custom `View` that draws the bitmap with a `Path` clip or `PorterDuff.CLEAR` circle, driven by `ValueAnimator`. Alternatively, `ViewAnimationUtils.createCircularReveal`, but it reveals rather than hides, so it would have to run on an inverted layer.
- **Android caveat**: an `Appearance.setColorScheme` scheme change **recreates the Activity**, which destroys any overlay attached to the old Activity's window. The Android module must do one of the following, otherwise the circle reveal cannot span the change:
  - Re-attach the bitmap overlay to the new Activity (for example in an `ActivityAttachment.onActivityAttached`; the interface and `AndroidHost.register` are public in `AndroidHost.kt`).
  - Have nitrowind theme without changing the system night mode.
  - Declare `configChanges="uiMode"`, but NitroUI would then not re-apply the scheme at all, since its listener relies on recreation.
- **iOS caveat**: the reference sets `overrideUserInterfaceStyle` only on the key window. NitroUI's `setColorScheme` sets it on all windows, including the overlay. That is harmless for a snapshot view, but the overlay window should not be a `SplashScreenWindow`.

## Open points not verified here

- Whether the iOS color-scheme listener can fire synchronously during `setColorScheme`.
- Whether `traitCollection` reflects the override immediately on iOS 17+ (`updateTraitsIfNeeded`).
- How an Android `MaskedView` mask-child transform behaves under animation.

A device prototype (ticket #8) should settle these.
