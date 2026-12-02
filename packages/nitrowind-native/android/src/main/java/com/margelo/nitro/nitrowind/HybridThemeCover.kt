package com.margelo.nitro.nitrowind

import com.margelo.nitro.core.Promise

/** Android implementation of ThemeCover backed by [ThemeCoverController]. */
class HybridThemeCover : HybridThemeCoverSpec() {
  override val isSyncCaptureSupported: Boolean = false

  override fun captureCoverSync(
    style: String,
    durationMs: Double,
    originX: Double?,
    originY: Double?,
    direction: String?,
  ): Boolean = false

  override fun captureCoverAsync(
    style: String,
    durationMs: Double,
    originX: Double?,
    originY: Double?,
    direction: String?,
  ): Promise<Boolean> {
    val promise = Promise<Boolean>()
    ThemeCoverController.capture(style, durationMs, originX, originY, direction) { captured ->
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

  companion object : HybridThemeCoverSpec.Companion {
    override fun constructor() = HybridThemeCover()
  }
}
