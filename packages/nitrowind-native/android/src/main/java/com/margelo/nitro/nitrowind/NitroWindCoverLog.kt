package com.margelo.nitro.nitrowind

import android.util.Log
import com.margelo.nitroui.runtime.BuildConfig

/**
 * Dev-only diagnostics for the theme-transition cover: one line per capture, finish, fallback and
 * instant switch. Module sources compile into the NitroUI runtime library, so its `BuildConfig.DEBUG`
 * gates the logs; release builds skip them and never build the message.
 *
 * Read with: `adb logcat -s NitroWindCover`
 *
 * [v] adds step detail (Activity lifecycle, capture requests, PixelCopy results, cover add/remove).
 * It is off until `adb shell setprop log.tag.NitroWindCover VERBOSE`, which needs no rebuild.
 */
internal object CoverLog {
  const val TAG = "NitroWindCover"

  val enabled: Boolean
    get() = BuildConfig.DEBUG

  inline fun d(message: () -> String) {
    if (BuildConfig.DEBUG) {
      Log.d(TAG, message())
    }
  }

  val verbose: Boolean
    get() = BuildConfig.DEBUG && Log.isLoggable(TAG, Log.VERBOSE)

  inline fun v(message: () -> String) {
    if (verbose) {
      Log.v(TAG, message())
    }
  }
}
