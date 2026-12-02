package com.margelo.nitro.nitrowind

import android.content.Context
import android.database.ContentObserver
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callAndForget
import com.margelo.nitro.renderer.AndroidHost

class HybridReducedMotion : HybridReducedMotionSpec() {
  private val listeners = mutableSetOf<Callback<(Boolean) -> Unit>>()
  private var observer: ContentObserver? = null
  private var lastValue: Boolean = false

  override fun isReducedMotionEnabled(): Boolean = readReducedMotion(AndroidHost.context)

  override fun addOnReducedMotionChangedListener(
    listener: Callback<(Boolean) -> Unit>
  ): ListenerSubscription {
    if (listeners.isEmpty()) {
      startObserving()
    }
    listeners.add(listener)
    val remove: Callback<() -> Unit> =
      Callback.native {
        listeners.remove(listener)
        if (listeners.isEmpty()) {
          stopObserving()
        }
        Unit
      }
    return ListenerSubscription(remove)
  }

  private fun startObserving() {
    val context = AndroidHost.context
    lastValue = readReducedMotion(context)
    val contentObserver =
      object : ContentObserver(Handler(Looper.getMainLooper())) {
        override fun onChange(selfChange: Boolean) {
          val next = readReducedMotion(AndroidHost.context)
          if (next == lastValue) return
          lastValue = next
          val current = listeners.toList()
          for (listener in current) listener.callAndForget(next)
        }
      }
    context.contentResolver.registerContentObserver(
      Settings.Global.getUriFor(Settings.Global.ANIMATOR_DURATION_SCALE),
      false,
      contentObserver,
    )
    observer = contentObserver
  }

  private fun stopObserving() {
    val contentObserver = observer ?: return
    observer = null
    runCatching {
      AndroidHost.context.contentResolver.unregisterContentObserver(contentObserver)
    }
  }

  companion object : HybridReducedMotionSpec.Companion {
    override fun constructor() = HybridReducedMotion()
  }
}

private fun readReducedMotion(context: Context): Boolean {
  val scale =
    Settings.Global.getFloat(
      context.contentResolver,
      Settings.Global.ANIMATOR_DURATION_SCALE,
      1f,
    )
  return scale == 0f
}
