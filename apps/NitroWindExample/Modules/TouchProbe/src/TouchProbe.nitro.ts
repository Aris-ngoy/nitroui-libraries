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
}
