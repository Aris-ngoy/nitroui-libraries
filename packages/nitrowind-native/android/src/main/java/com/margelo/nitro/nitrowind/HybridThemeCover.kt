package com.margelo.nitro.nitrowind

import com.margelo.nitro.core.Promise

/** Android implementation of ThemeCover backed by [ThemeCoverController]. */
class HybridThemeCover : HybridThemeCoverSpec() {
  override val isSyncCaptureSupported: Boolean = false

  override fun captureCoverSync(request: CoverRequest): Boolean = false

  override fun captureCoverAsync(request: CoverRequest): Promise<Boolean> {
    val promise = Promise<Boolean>()
    ThemeCoverController.capture(request) { captured ->
      promise.resolve(captured)
    }
    return promise
  }

  override fun finishCover(): Promise<Unit> {
    val promise = Promise<Unit>()
    ThemeCoverController.finish {
      promise.resolve(Unit)
    }
    return promise
  }

  override fun cancelCover() {
    ThemeCoverController.cancel()
  }

  override fun isCoverActive(): Boolean = ThemeCoverController.isActive

  override fun lastCaptureOutcome(): String = ThemeCoverController.lastCaptureOutcome

  companion object : HybridThemeCoverSpec.Companion {
    override fun constructor() = HybridThemeCover()
  }
}
