import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/ThemeCover'

// Nitrogen cannot resolve the `nitrowind` package, so these mirror its unions of the same name;
// `toCoverRequest` in `src/index.ts` fails to typecheck if `nitrowind` adds a member these lack.
/** Mirrors `ThemeTransitionStyle` from `nitrowind`. Generated as a native enum. */
export type ThemeTransitionStyle = 'fade' | 'circle' | 'slide' | 'blur'
/** Mirrors `ThemeTransitionDirection` from `nitrowind`. Generated as a native enum. */
export type ThemeTransitionDirection = 'left' | 'right'

/** One theme-transition cover: how to animate it away, captured together with the screen. */
export interface CoverRequest {
  /** Animation that reveals the new theme. */
  style: ThemeTransitionStyle
  /** Duration of the reveal in milliseconds. */
  durationMs: number
  /** Root-view x (points/dp) where a `'circle'` reveal starts. Ignored unless `originY` is set too. */
  originX?: number
  /** Root-view y (points/dp) where a `'circle'` reveal starts. Ignored unless `originX` is set too. */
  originY?: number
  /** Which way a `'slide'` reveal moves the old screen. Defaults to `'left'`. */
  direction?: ThemeTransitionDirection
}

/** Captures a native screen snapshot cover and animates it away for theme transitions. */
@iOS({ language: 'swift', implementation: { className: 'HybridThemeCover' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridThemeCover' } })
export declare class ThemeCover extends HybridObject {
  public constructor()

  /** Whether screen capture is synchronous on this platform (`true` on iOS, `false` on Android). */
  readonly isSyncCaptureSupported: boolean
  /** Synchronously captures the screen and presents the cover window (iOS). */
  captureCoverSync(request: CoverRequest): boolean
  /** Asynchronously captures the screen and presents the cover overlay (Android). */
  captureCoverAsync(request: CoverRequest): Promise<boolean>
  /** Animates the active cover away and resolves once it has been removed. */
  finishCover(): Promise<void>
  /** Immediately removes any active cover overlay. */
  cancelCover(): void
  /** Whether a cover overlay is currently shown on screen. */
  isCoverActive(): boolean
  /**
   * Test-only, not part of the public API: what the most recent capture did, such as `'captured'` or
   * `'failed: <reason>'`. Read it through `nitrowind-native/testing`.
   */
  lastCaptureOutcome(): string
}
