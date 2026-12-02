import { Android, iOS, type HybridObject } from 'nitro-core'
import type { ListenerSubscription } from './ListenerSubscription'

export * from '#nitro/ReducedMotion'

/** Reports and observes the operating system's "reduce motion" accessibility setting. */
@iOS({ language: 'swift', implementation: { className: 'HybridReducedMotion' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridReducedMotion' } })
export declare class ReducedMotion extends HybridObject {
  public constructor()

  /** Whether the user has enabled "reduce motion" in system settings. */
  isReducedMotionEnabled(): boolean
  /**
   * Observes changes to the system "reduce motion" setting.
   * Remove the returned subscription when observation is no longer needed.
   */
  addOnReducedMotionChangedListener(listener: (reducedMotion: boolean) => void): ListenerSubscription
}
