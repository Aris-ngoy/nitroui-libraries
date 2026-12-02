package com.margelo.nitro.nitrowind

import com.margelo.nitroui.runtime.NitroActivity
import com.margelo.nitroui.runtime.NitroActivityInitializer

/** Re-attaches any active theme transition cover on recreated Activities before their first frame. */
object ThemeCoverActivityInitializer : NitroActivityInitializer {
  override fun onCreate(activity: NitroActivity) {
    ThemeCoverController.onActivityCreated(activity)
  }
}
