import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/ThemeCover'

/** Captures a native screen snapshot cover and animates it away for theme transitions. */
@iOS({ language: 'swift', implementation: { className: 'HybridThemeCover' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridThemeCover' } })
export declare class ThemeCover extends HybridObject {
  public constructor()

  /** Whether screen capture is synchronous on this platform (`true` on iOS, `false` on Android). */
  readonly isSyncCaptureSupported: boolean
  /** Synchronously captures the screen and presents the cover window (iOS). */
  captureCoverSync(
    style: string,
    durationMs: number,
    originX?: number,
    originY?: number,
    direction?: string,
  ): boolean
  /** Asynchronously captures the screen and presents the cover overlay (Android). */
  captureCoverAsync(
    style: string,
    durationMs: number,
    originX?: number,
    originY?: number,
    direction?: string,
  ): Promise<boolean>
  /** Animates the active cover away and resolves once it has been removed. */
  finishCover(): Promise<void>
  /** Immediately removes any active cover overlay. */
  cancelCover(): void
  /** Whether a cover overlay is currently shown on screen. */
  isCoverActive(): boolean
}
