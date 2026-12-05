import type { CaptureCoverOptions, NitroWindNative, Unsubscribe } from 'nitrowind'
import { ReducedMotion } from './specs/ReducedMotion.nitro'
import { type CoverRequest, ThemeCover } from './specs/ThemeCover.nitro'

const VERSION = '0.1.1'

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

// Typing the fields as the spec's unions makes this fail to typecheck if `nitrowind` gains a
// transition style or direction that the generated native enums don't have.
function toCoverRequest(options: CaptureCoverOptions): CoverRequest {
  return {
    style: options.style,
    durationMs: options.duration,
    originX: options.origin?.x,
    originY: options.origin?.y,
    direction: options.direction,
  }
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
    const request = toCoverRequest(options)
    return cover.isSyncCaptureSupported ? cover.captureCoverSync(request) : cover.captureCoverAsync(request)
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
