import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/TouchProbe'

/** Test support for harness files: synthesizes touches the way the OS delivers them to the app's window. */
@iOS({ language: 'swift', implementation: { className: 'HybridTouchProbe' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridTouchProbe' } })
export declare class TouchProbe extends HybridObject {
  public constructor()

  /**
   * Taps the point at `fractionX`/`fractionY` of the current window's size (0 to 1). On Android the
   * DOWN and UP events go through `Activity.dispatchTouchEvent`, so they reach whichever view the window's
   * normal hit testing picks, overlays included. Resolves `true` once both events are delivered, whether or
   * not a view handled them; `false` when no window can take the tap, and always on iOS, which has no public
   * API for synthesizing touches.
   */
  tapWindowFraction(fractionX: number, fractionY: number): Promise<boolean>

  /**
   * Dev-only trigger for `scripts/transition-loop.sh`. On Android debuggable builds, calls `listener` with the
   * `nwDiagTheme` and `nwDiagStyle` extras of each `com.example.nitrowindexample.NW_DIAG` broadcast, for example
   * `adb shell am broadcast -a com.example.nitrowindexample.NW_DIAG -p com.example.nitrowindexample --es nwDiagTheme dark`.
   * `nwDiagStyle` is empty when the broadcast omits it. A broadcast doesn't pause the Activity, unlike `am start`.
   * Replaces any earlier listener. Returns `false`, and never calls `listener`, on iOS and in release builds.
   */
  listenForDiagTheme(listener: (theme: string, style: string) => void): boolean

  /** Whether `adb shell setprop log.tag.NitroWindCover VERBOSE` is set. Always `false` on iOS. */
  isVerboseTransitionLogging(): boolean
}
