import type { NitroWindNative, Unsubscribe } from 'nitrowind'
import { ReducedMotion } from './specs/ReducedMotion.nitro'

const VERSION = '0.1.0'

let reducedMotionInstance: ReducedMotion | undefined

function getReducedMotionHybrid(): ReducedMotion {
  reducedMotionInstance ??= new ReducedMotion()
  return reducedMotionInstance
}

/**
 * Native capabilities for NitroWind. Pass this to `configure({ native: nitroWindNative })`
 * in your app's entry file before the first render.
 */
export const nitroWindNative: NitroWindNative = {
  version: VERSION,
  getReducedMotion(): boolean {
    return getReducedMotionHybrid().isReducedMotionEnabled()
  },
  subscribeReducedMotion(listener: (reducedMotion: boolean) => void): Unsubscribe {
    const subscription = getReducedMotionHybrid().addOnReducedMotionChangedListener(listener)
    return () => subscription.remove()
  },
}
