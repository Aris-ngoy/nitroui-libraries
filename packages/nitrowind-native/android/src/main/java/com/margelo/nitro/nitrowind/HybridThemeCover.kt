package com.margelo.nitro.nitrowind

import com.margelo.nitro.core.Promise

/**
 * Placeholder Android implementation for ThemeCover.
 * Full Android PixelCopy + Activity recreation cover lands in issue #27.
 */
class HybridThemeCover : HybridThemeCoverSpec() {
  override val isSyncCaptureSupported: Boolean = false

  override fun captureCoverSync(style: String, durationMs: Double): Boolean = false

  override fun captureCoverAsync(style: String, durationMs: Double): Promise<Boolean> =
    Promise<Boolean>().apply { resolve(false) }

  override fun finishCover(): Promise<Unit> =
    Promise<Unit>().apply { resolve(Unit) }

  override fun cancelCover() = Unit

  override fun isCoverActive(): Boolean = false

  companion object : HybridThemeCoverSpec.Companion {
    override fun constructor() = HybridThemeCover()
  }
}
