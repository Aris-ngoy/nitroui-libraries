// PROTOTYPE, throw away: Android theme change across Activity recreation
// (https://github.com/Aris-ngoy/nitroui-libraries/issues/10).
import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/ThemeSnapshot'

@iOS({ language: 'swift', implementation: { className: 'HybridThemeSnapshot' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridThemeSnapshot' } })
export declare class ThemeSnapshot extends HybridObject {
  public constructor()
  /** Copies the window into a bitmap and covers the window with it. Survives Activity recreation. */
  begin(mode: string, originX: number, originY: number, durationMs: number): Promise<boolean>
  /** Animates the cover away (fade or reveal), then removes it. */
  finish(): void
  /** Writes a timestamped line to logcat under the ThemeSnap tag. */
  mark(label: string): void
}
