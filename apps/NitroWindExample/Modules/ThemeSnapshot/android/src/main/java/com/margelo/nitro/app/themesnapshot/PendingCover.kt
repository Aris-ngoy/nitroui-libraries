// PROTOTYPE, throw away. A process-wide cover: a bitmap of the old window that is put back on
// every new Activity until JS calls finish().
package com.margelo.nitro.app.themesnapshot

import android.animation.ValueAnimator
import android.app.Activity
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.view.PixelCopy
import android.view.View
import android.view.ViewGroup
import android.view.animation.DecelerateInterpolator
import android.graphics.RenderEffect
import android.graphics.Shader
import android.os.Build
import android.content.res.Configuration
import androidx.core.view.WindowCompat
import com.margelo.nitro.renderer.AndroidHost
import kotlin.math.hypot
import kotlin.math.max

object PendingCover {
  private const val TAG = "ThemeSnap"
  private val t0 = SystemClock.uptimeMillis()
  private var bitmap: Bitmap? = null
  private var mode = "fade"
  private var originX = 0.5f
  private var originY = 0.5f
  private var duration = 400L
  private var cover: CoverView? = null
  private var animator: ValueAnimator? = null
  // System bar icon colours of the window the snapshot came from, kept until the animation is halfway.
  private var oldLightBars: Boolean? = null

  private fun bars(activity: Activity) = WindowCompat.getInsetsController(activity.window, activity.window.decorView)
  private fun setLightBars(activity: Activity, light: Boolean) { val c = bars(activity); c.isAppearanceLightStatusBars = light; c.isAppearanceLightNavigationBars = light }

  fun mark(label: String) { Log.i(TAG, "+${SystemClock.uptimeMillis() - t0}ms $label") }

  fun begin(mode: String, originX: Float, originY: Float, duration: Long, done: (Boolean) -> Unit) {
    val activity = runCatching { AndroidHost.activity }.getOrNull()
    if (activity == null) { mark("begin: no activity"); done(false); return }
    // An interrupting begin keeps the frame that is on screen now, which may include the old cover.
    animator?.cancel()
    this.mode = mode; this.originX = originX; this.originY = originY; this.duration = duration
    if (oldLightBars == null) oldLightBars = bars(activity).isAppearanceLightStatusBars
    val decor = activity.window.decorView
    val shot = Bitmap.createBitmap(decor.width, decor.height, Bitmap.Config.ARGB_8888)
    mark("begin: PixelCopy ${decor.width}x${decor.height}")
    PixelCopy.request(activity.window, shot, { result ->
      mark("begin: PixelCopy result=$result")
      if (result != PixelCopy.SUCCESS) { done(false); return@request }
      bitmap = shot
      attach(activity, "begin")
      done(true)
    }, Handler(Looper.getMainLooper()))
  }

  /** Called from the Activity initializer, before setContentView. */
  fun onActivityCreated(activity: Activity) {
    mark("initializer: onCreate ${activity.hashCode()} pending=${bitmap != null}")
    val decor = activity.window.decorView as ViewGroup
    var firstDraw = true
    decor.viewTreeObserver.addOnDrawListener {
      if (firstDraw) { firstDraw = false; mark("new activity: first draw (cover=${cover?.isAttachedToWindow})") }
    }
    if (bitmap != null) {
      attach(activity, "initializer")
      oldLightBars?.let { setLightBars(activity, it); mark("initializer: kept light bars=$it") }
    }
  }

  private fun attach(activity: Activity, from: String) {
    val shot = bitmap ?: return
    cover?.let { (it.parent as? ViewGroup)?.removeView(it) }
    val view = CoverView(activity, shot)
    (activity.window.decorView as ViewGroup).addView(view, ViewGroup.LayoutParams(-1, -1))
    cover = view
    mark("cover attached from $from")
  }

  fun finish() {
    val view = cover ?: run { mark("finish: no cover"); return }
    mark("finish: animating $mode ${duration}ms")
    val w = view.width.toFloat(); val h = view.height.toFloat()
    val cx = originX * w; val cy = originY * h
    val maxR = hypot(max(cx, w - cx), max(cy, h - cy))
    val activity = view.context as Activity
    val newLight = (activity.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) != Configuration.UI_MODE_NIGHT_YES
    var flipped = false
    animator = ValueAnimator.ofFloat(0f, 1f).apply {
      this.duration = this@PendingCover.duration
      interpolator = DecelerateInterpolator()
      addUpdateListener {
        val p = it.animatedValue as Float
        when (mode) {
          "reveal" -> view.hole(cx, cy, p * maxR)
          "slide" -> view.translationX = (if (originX > 0.5f) -w else w) * p
          "blur" -> {
            if (Build.VERSION.SDK_INT >= 31 && p > 0f) view.setRenderEffect(RenderEffect.createBlurEffect(40f * p, 40f * p, Shader.TileMode.CLAMP))
            view.alpha = 1f - p
          }
          else -> view.alpha = 1f - p
        }
        if (!flipped && p >= 0.5f) { flipped = true; setLightBars(activity, newLight); mark("finish: bars -> light=$newLight") }
      }
      addListener(object : android.animation.AnimatorListenerAdapter() {
        override fun onAnimationEnd(animation: android.animation.Animator) {
          if (animator !== animation) return
          (view.parent as? ViewGroup)?.removeView(view)
          cover = null; bitmap = null; animator = null; oldLightBars = null
          mark("finish: cover removed")
        }
      })
      start()
    }
  }

  private class CoverView(context: Context, private val shot: Bitmap) : View(context) {
    private val clear = Paint(Paint.ANTI_ALIAS_FLAG).apply { xfermode = PorterDuffXfermode(PorterDuff.Mode.CLEAR) }
    private var hx = 0f; private var hy = 0f; private var hr = 0f
    private var drawn = false
    init { setLayerType(LAYER_TYPE_HARDWARE, null); isClickable = true }
    fun hole(x: Float, y: Float, r: Float) { hx = x; hy = y; hr = r; invalidate() }
    override fun onDraw(canvas: Canvas) {
      if (!drawn) { drawn = true; mark("cover: first draw") }
      canvas.drawBitmap(shot, 0f, 0f, null)
      if (hr > 0f) canvas.drawCircle(hx, hy, hr, clear)
    }
  }
}
