package com.margelo.nitro.app.touchprobe

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ApplicationInfo
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.view.InputDevice
import android.view.MotionEvent
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.Promise
import com.margelo.nitro.core.invoke
import com.margelo.nitro.renderer.AndroidHost

class HybridTouchProbe : HybridTouchProbeSpec() {
  private val mainHandler = Handler(Looper.getMainLooper())

  override fun tapWindowFraction(fractionX: Double, fractionY: Double): Promise<Boolean> {
    val promise = Promise<Boolean>()
    mainHandler.post {
      val activity = runCatching { AndroidHost.activity }.getOrNull()
      val decor = activity?.window?.decorView
      if (activity == null || activity.isFinishing || activity.isDestroyed || decor == null || decor.width <= 0) {
        promise.resolve(false)
        return@post
      }
      val x = (fractionX.coerceIn(0.0, 1.0) * (decor.width - 1)).toFloat()
      val y = (fractionY.coerceIn(0.0, 1.0) * (decor.height - 1)).toFloat()
      val downTime = SystemClock.uptimeMillis()
      dispatch(activity, downTime, downTime, MotionEvent.ACTION_DOWN, x, y)
      mainHandler.postDelayed({
        // Resolves whether the UP was delivered, not whether a view consumed it: callers check their own handlers.
        val delivered = !activity.isFinishing && !activity.isDestroyed
        if (delivered) dispatch(activity, downTime, SystemClock.uptimeMillis(), MotionEvent.ACTION_UP, x, y)
        promise.resolve(delivered)
      }, TAP_HOLD_MS)
    }
    return promise
  }

  override fun listenForDiagTheme(listener: Callback<(theme: String, style: String) -> Unit>): Boolean {
    val context = runCatching { AndroidHost.activity.applicationContext }.getOrNull() ?: return false
    if ((context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) == 0) return false
    val receiver =
      object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
          val theme = intent.getStringExtra(EXTRA_THEME) ?: return
          listener(theme, intent.getStringExtra(EXTRA_STYLE) ?: "")
        }
      }
    mainHandler.post {
      diagReceiver?.let { runCatching { context.unregisterReceiver(it) } }
      diagReceiver = receiver
      // Exported so `adb shell am broadcast` reaches it; debuggable builds only (checked above).
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        context.registerReceiver(receiver, IntentFilter(DIAG_ACTION), Context.RECEIVER_EXPORTED)
      } else {
        context.registerReceiver(receiver, IntentFilter(DIAG_ACTION))
      }
    }
    return true
  }

  override fun isVerboseTransitionLogging(): Boolean = Log.isLoggable("NitroWindCover", Log.VERBOSE)

  private fun dispatch(
    activity: android.app.Activity,
    downTime: Long,
    eventTime: Long,
    action: Int,
    x: Float,
    y: Float,
  ) {
    val event = MotionEvent.obtain(downTime, eventTime, action, x, y, 0)
    event.source = InputDevice.SOURCE_TOUCHSCREEN
    try {
      activity.dispatchTouchEvent(event)
    } finally {
      event.recycle()
    }
  }

  companion object : HybridTouchProbeSpec.Companion {
    // How long the synthetic finger stays down; well under any long-press timeout.
    private const val TAP_HOLD_MS = 40L

    private const val DIAG_ACTION = "com.example.nitrowindexample.NW_DIAG"
    private const val EXTRA_THEME = "nwDiagTheme"
    private const val EXTRA_STYLE = "nwDiagStyle"

    // One process-wide receiver, so a JS reload replaces it instead of adding another.
    private var diagReceiver: BroadcastReceiver? = null

    override fun constructor() = HybridTouchProbe()
  }
}
