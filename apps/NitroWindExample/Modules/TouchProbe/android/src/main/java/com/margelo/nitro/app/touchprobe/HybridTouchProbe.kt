package com.margelo.nitro.app.touchprobe

import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.InputDevice
import android.view.MotionEvent
import com.margelo.nitro.core.Promise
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

    override fun constructor() = HybridTouchProbe()
  }
}
