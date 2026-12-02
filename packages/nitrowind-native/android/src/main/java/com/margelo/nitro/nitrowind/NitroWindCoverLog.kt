package com.margelo.nitro.nitrowind

import android.util.Log
import com.margelo.nitroui.runtime.BuildConfig

/**
 * Dev-only diagnostics for the theme-transition cover: one line per capture, finish, fallback and
 * instant switch. Module sources compile into the NitroUI runtime library, so its `BuildConfig.DEBUG`
 * gates the logs; release builds skip them and never build the message.
 *
 * Read with: `adb logcat -s NitroWindCover`
 */
internal object CoverLog {
  const val TAG = "NitroWindCover"

  inline fun d(message: () -> String) {
    if (BuildConfig.DEBUG) {
      Log.d(TAG, message())
    }
  }
}
