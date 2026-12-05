# Changelog

## 0.1.1

### Changed

- README: a theme transition recording, shown on the npm package page.

## 0.1.0

### Added

- `nitroWindNative` optional native companion for `nitrowind` (`configure({ native: nitroWindNative })`), version-matched to `nitrowind` `0.1.0` and `nitro-ui-renderer` `0.2.1`.
- Native reduced-motion detection and live change subscriptions (`UIAccessibility.isReduceMotionEnabled` on iOS, `ANIMATOR_DURATION_SCALE` on Android) for `motion-reduce:` and `motion-safe:` variants.
- Native theme cover transitions (`fade`, `circle`, `slide`, `blur`) on iOS and Android, with `blur` falling back to `fade` before Android API 31, status-bar style hold mid-animation, and `ThemeCoverActivityInitializer` for Android Activity recreation.
- Test-only `nitrowind-native/testing` entry point exporting `lastCaptureOutcome()` for device harness assertions (#36).

### Fixed

- Android `slide` transitions now offset the snapshot inside a full-screen cover view so touches remain blocked over the uncovered strip, and native transition options use typed Nitro enums (`CoverRequest`, `ThemeTransitionStyle`, `ThemeTransitionDirection`) (#33).
- Android PixelCopy capture now survives back-to-back Activity relaunches by tracking the newest created Activity and dropping superseded captures when cancelled (#36).
- Coordinated with `nitrowind` per-step transition safety timeouts to avoid dropping the cover early on slow cold launches (#31).
