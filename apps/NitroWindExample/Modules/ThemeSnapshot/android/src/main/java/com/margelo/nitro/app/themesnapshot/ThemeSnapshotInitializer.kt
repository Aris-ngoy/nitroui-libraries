// PROTOTYPE, throw away.
package com.margelo.nitro.app.themesnapshot

import com.margelo.nitroui.runtime.NitroActivity
import com.margelo.nitroui.runtime.NitroActivityInitializer

object ThemeSnapshotInitializer : NitroActivityInitializer {
  override fun onCreate(activity: NitroActivity) = PendingCover.onActivityCreated(activity)
}
