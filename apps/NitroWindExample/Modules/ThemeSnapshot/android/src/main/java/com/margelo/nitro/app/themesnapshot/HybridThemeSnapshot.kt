// PROTOTYPE, throw away: Android theme change across Activity recreation
// (https://github.com/Aris-ngoy/nitroui-libraries/issues/10).
package com.margelo.nitro.app.themesnapshot

import com.margelo.nitro.core.Promise

class HybridThemeSnapshot : HybridThemeSnapshotSpec() {
  override fun begin(mode: String, originX: Double, originY: Double, durationMs: Double): Promise<Boolean> {
    val promise = Promise<Boolean>()
    PendingCover.begin(mode, originX.toFloat(), originY.toFloat(), durationMs.toLong()) { promise.resolve(it) }
    return promise
  }

  override fun finish() = PendingCover.finish()

  override fun mark(label: String) = PendingCover.mark("js: $label")

  companion object : HybridThemeSnapshotSpec.Companion {
    override fun constructor() = HybridThemeSnapshot()
  }
}
