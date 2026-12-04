package com.margelo.nitro.backgrounddownloader

import android.content.Context
import com.margelo.nitro.renderer.AndroidHost

/**
 * Shared application-context holder so OS-restarted services ([NitroTransferJobService] and
 * [NitroTransferForegroundService]) can access [Context] even before the UI Activity / Nitro
 * runtime initializes [AndroidHost.context].
 */
internal object TransferRuntimeContext {
  @Volatile private var cachedContext: Context? = null

  fun initialize(context: Context) {
    if (cachedContext == null) {
      cachedContext = context.applicationContext
    }
  }

  fun get(): Context {
    cachedContext?.let { return it }
    val resolved = AndroidHost.context.applicationContext
    cachedContext = resolved
    return resolved
  }

  fun ensureEnginesRegistered(context: Context) {
    initialize(context)
    BackgroundDownloaderEngine.ensureRegistered()
    BackgroundUploaderEngine.ensureRegistered()
  }
}
