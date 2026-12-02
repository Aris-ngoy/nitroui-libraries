import type { CaptureCoverOptions, NitroWindNative, Unsubscribe } from 'nitrowind'
import { ReducedMotion } from './specs/ReducedMotion.nitro'
import { ThemeCover } from './specs/ThemeCover.nitro'

const VERSION = '0.1.0'

let reducedMotionInstance: ReducedMotion | undefined
let themeCoverInstance: ThemeCover | undefined

function getReducedMotionHybrid(): ReducedMotion {
  reducedMotionInstance ??= new ReducedMotion()
  return reducedMotionInstance
}

function getThemeCoverHybrid(): ThemeCover {
  themeCoverInstance ??= new ThemeCover()
  return themeCoverInstance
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
  captureCover(options: CaptureCoverOptions): boolean | Promise<boolean> {
    const cover = getThemeCoverHybrid()
    if (cover.isSyncCaptureSupported) {
      return cover.captureCoverSync(
        options.style,
        options.duration,
        options.origin?.x,
        options.origin?.y,
        options.direction,
      )
    }
    return cover.captureCoverAsync(
      options.style,
      options.duration,
      options.origin?.x,
      options.origin?.y,
      options.direction,
    )
  },
  finishCover(): Promise<void> {
    return getThemeCoverHybrid().finishCover()
  },
  cancelCover(): void {
    getThemeCoverHybrid().cancelCover()
  },
  isCoverActive(): boolean {
    return getThemeCoverHybrid().isCoverActive()
  },
}
