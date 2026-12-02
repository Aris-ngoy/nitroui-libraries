package com.margelo.nitro.nitrowind

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.app.Activity
import android.content.Context
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.Rect
import android.graphics.RenderEffect
import android.graphics.Shader
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.MotionEvent
import android.view.PixelCopy
import android.view.View
import android.view.ViewGroup
import android.view.animation.AccelerateDecelerateInterpolator
import android.view.animation.DecelerateInterpolator
import androidx.core.view.WindowCompat
import com.margelo.nitro.renderer.AndroidHost
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.max

/**
 * Process-level snapshot cover for Android theme transitions across Activity recreation.
 * Held strictly in memory: if the process dies mid-switch, the app starts cold in the new scheme.
 */
internal object ThemeCoverController {
  // Peak blur radius of the 'blur' style. RenderEffect needs API 31; older devices fade instead.
  private const val BLUR_RADIUS_DP = 24f

  private val mainHandler = Handler(Looper.getMainLooper())

  @Volatile
  private var active: Boolean = false

  private var bitmap: Bitmap? = null
  private var coverView: ThemeCoverView? = null
  private var animator: ValueAnimator? = null
  private var style: String = "fade"
  private var originX: Double? = null
  private var originY: Double? = null
  private var direction: String = "left"
  private var durationMs: Long = 400L
  private var generation: Int = 0
  private var pendingFinish: (() -> Unit)? = null

  // System-bar icon appearances captured from the old window and kept until the animation is halfway.
  private var oldLightStatusBars: Boolean? = null
  private var oldLightNavigationBars: Boolean? = null

  // Dev diagnostics only (CoverLog): when the current cover was captured and its finish animation started.
  private var capturedAt: Long = 0L
  private var finishStartedAt: Long? = null

  private fun now(): Long = SystemClock.uptimeMillis()

  val isActive: Boolean
    get() = active

  private fun runOnMain(block: () -> Unit) {
    if (Looper.myLooper() == Looper.getMainLooper()) {
      block()
    } else {
      mainHandler.post(block)
    }
  }

  private fun applySystemBars(activity: Activity, lightStatusBars: Boolean, lightNavigationBars: Boolean) {
    val controller = WindowCompat.getInsetsController(activity.window, activity.window.decorView)
    controller.isAppearanceLightStatusBars = lightStatusBars
    controller.isAppearanceLightNavigationBars = lightNavigationBars
  }

  private fun isDarkConfiguration(activity: Activity): Boolean =
    (activity.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
      Configuration.UI_MODE_NIGHT_YES

  private fun attachCover(activity: Activity, shot: Bitmap) {
    coverView?.let { existing ->
      (existing.parent as? ViewGroup)?.removeView(existing)
    }
    val view = ThemeCoverView(activity, shot)
    val decor = activity.window.decorView as ViewGroup
    decor.addView(
      view,
      ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT),
    )
    view.bringToFront()
    coverView = view
  }

  /**
   * Called from [ThemeCoverActivityInitializer.onCreate] on the main thread, right after
   * `enableEdgeToEdge()` and before `setContentView` / first frame.
   */
  fun onActivityCreated(activity: Activity) {
    val shot = bitmap
    if (shot == null || shot.isRecycled) {
      bitmap = null
      active = false
      return
    }

    // Stop any animator tied to the previous Activity without clearing the cover state;
    // JS will invoke finish() once the recreated Activity has rendered its first frame.
    val runningAnimator = animator
    animator = null
    runningAnimator?.cancel()

    attachCover(activity, shot)
    CoverLog.d { "cover re-attached to the recreated Activity (${now() - capturedAt} ms after capture)" }

    val lightStatus = oldLightStatusBars
    val lightNav = oldLightNavigationBars
    if (lightStatus != null || lightNav != null) {
      val controller = WindowCompat.getInsetsController(activity.window, activity.window.decorView)
      if (lightStatus != null) controller.isAppearanceLightStatusBars = lightStatus
      if (lightNav != null) controller.isAppearanceLightNavigationBars = lightNav
    }
  }

  fun capture(
    style: String,
    durationMs: Double,
    originX: Double?,
    originY: Double?,
    direction: String?,
    callback: (Boolean) -> Unit,
  ) {
    runOnMain {
      // Supersede any in-flight capture or finish animation without removing the current cover,
      // so the new PixelCopy photographs the screen with the existing cover included.
      generation += 1
      val captureGen = generation
      val runningAnimator = animator
      animator = null
      runningAnimator?.cancel()

      val prevFinish = pendingFinish
      pendingFinish = null
      prevFinish?.invoke()

      val targetDuration = durationMs.coerceAtLeast(0.0).toLong()
      val validOriginX = originX?.takeIf { it.isFinite() }
      val validOriginY = originY?.takeIf { it.isFinite() }
      val targetOriginX = if (validOriginX != null && validOriginY != null) validOriginX else null
      val targetOriginY = if (validOriginX != null && validOriginY != null) validOriginY else null
      val targetDirection = direction ?: "left"

      val keepExistingCoverOrFail: (reason: String) -> Unit = { reason ->
        val fallbackShot = bitmap?.takeIf { !it.isRecycled }
        CoverLog.d {
          if (fallbackShot != null) {
            "capture failed ($reason); reusing the cover already on screen (style=$style)"
          } else {
            "instant: capture failed ($reason), theme switches without animating (style=$style)"
          }
        }
        if (fallbackShot != null) {
          this.style = style
          this.originX = targetOriginX
          this.originY = targetOriginY
          this.direction = targetDirection
          this.durationMs = targetDuration
          coverView?.let { view ->
            view.alpha = 1f
            view.translationX = 0f
            view.clearHole()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
              view.setRenderEffect(null)
            }
          }
          callback(true)
        } else {
          callback(false)
        }
      }

      val activity = runCatching { AndroidHost.activity }.getOrNull()
      if (activity == null || activity.isFinishing || activity.isDestroyed) {
        keepExistingCoverOrFail(if (activity == null) "no Activity" else "Activity finishing or destroyed")
        return@runOnMain
      }

      val window = activity.window
      val decor = window.decorView as? ViewGroup
      if (decor == null || decor.width <= 0 || decor.height <= 0) {
        keepExistingCoverOrFail("window not laid out yet")
        return@runOnMain
      }
      val captureStart = now()

      val insetsController = WindowCompat.getInsetsController(window, decor)
      val capturedLightStatus = oldLightStatusBars ?: insetsController.isAppearanceLightStatusBars
      val capturedLightNav = oldLightNavigationBars ?: insetsController.isAppearanceLightNavigationBars

      val shot =
        try {
          Bitmap.createBitmap(decor.width, decor.height, Bitmap.Config.ARGB_8888)
        } catch (_: Throwable) {
          keepExistingCoverOrFail("bitmap allocation failed")
          return@runOnMain
        }

      try {
        PixelCopy.request(
          window,
          shot,
          { result ->
            if (captureGen != generation) {
              CoverLog.d { "capture superseded by a newer capture or cancel (style=$style)" }
              shot.recycle()
              callback(false)
              return@request
            }
            if (result != PixelCopy.SUCCESS) {
              shot.recycle()
              keepExistingCoverOrFail("PixelCopy result $result")
              return@request
            }

            val currentActivity = runCatching { AndroidHost.activity }.getOrNull()
            if (currentActivity == null || currentActivity.isFinishing || currentActivity.isDestroyed) {
              shot.recycle()
              keepExistingCoverOrFail("Activity gone after PixelCopy")
              return@request
            }

            val previousBitmap = bitmap
            bitmap = shot
            active = true
            this.style = style
            this.originX = targetOriginX
            this.originY = targetOriginY
            this.direction = targetDirection
            this.durationMs = targetDuration
            oldLightStatusBars = capturedLightStatus
            oldLightNavigationBars = capturedLightNav
            attachCover(currentActivity, shot)
            if (previousBitmap != null && previousBitmap !== shot && !previousBitmap.isRecycled) {
              previousBitmap.recycle()
            }
            capturedAt = now()
            finishStartedAt = null
            CoverLog.d {
              buildString {
                append("capture style=$style duration=$targetDuration ms")
                if (targetOriginX != null && targetOriginY != null) {
                  append(" origin=(${targetOriginX.toInt()}, ${targetOriginY.toInt()})")
                }
                if (direction != null) append(" direction=$direction")
                append(" (PixelCopy ${capturedAt - captureStart} ms")
                if (previousBitmap != null) append(", interrupts a cover still on screen")
                append(")")
              }
            }
            if (style == "blur" && Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
              CoverLog.d { "fallback: blur needs RenderEffect (API 31), fading instead on API ${Build.VERSION.SDK_INT}" }
            } else if (style !in setOf("fade", "circle", "slide", "blur")) {
              CoverLog.d { "fallback: unknown style \"$style\", fading instead" }
            }
            callback(true)
          },
          mainHandler,
        )
      } catch (_: Throwable) {
        shot.recycle()
        keepExistingCoverOrFail("PixelCopy request threw")
      }
    }
  }

  fun finish(completion: () -> Unit) {
    runOnMain {
      val view = coverView
      if (view == null) {
        CoverLog.d { "finish: no cover on screen, nothing to animate" }
        val shot = bitmap
        bitmap = null
        active = false
        oldLightStatusBars = null
        oldLightNavigationBars = null
        if (shot != null && !shot.isRecycled) {
          shot.recycle()
        }
        completion()
        return@runOnMain
      }

      val prevFinish = pendingFinish
      pendingFinish = completion
      prevFinish?.invoke()

      val gen = generation
      val currentStyle = style
      val currentOriginX = originX
      val currentOriginY = originY
      val currentDirection = direction
      val currentDuration = durationMs
      val activity = (view.context as? Activity) ?: runCatching { AndroidHost.activity }.getOrNull()
      val targetLightBars = activity?.let { !isDarkConfiguration(it) }
      val finishStart = now()
      finishStartedAt = finishStart
      CoverLog.d {
        "finish start style=$currentStyle duration=$currentDuration ms (${finishStart - capturedAt} ms after capture)"
      }

      val complete: () -> Unit = {
        if (gen == generation) {
          CoverLog.d {
            val end = now()
            "finish style=$currentStyle elapsed=${end - finishStart} ms (${end - capturedAt} ms since capture)"
          }
          finishStartedAt = null
          if (activity != null && !activity.isFinishing && !activity.isDestroyed && targetLightBars != null) {
            if (oldLightStatusBars != null || oldLightNavigationBars != null) {
              oldLightStatusBars = null
              oldLightNavigationBars = null
              applySystemBars(activity, targetLightBars, targetLightBars)
            }
          }
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            view.setRenderEffect(null)
          }
          (view.parent as? ViewGroup)?.removeView(view)
          if (coverView === view) {
            coverView = null
          }
          val shot = bitmap
          bitmap = null
          active = false
          animator = null
          oldLightStatusBars = null
          oldLightNavigationBars = null
          if (shot != null && !shot.isRecycled) {
            shot.recycle()
          }
          val callback = pendingFinish
          pendingFinish = null
          callback?.invoke()
        }
      }

      if (currentDuration <= 0L) {
        CoverLog.d { "instant: duration is 0 ms, cover removed without animating" }
        complete()
        return@runOnMain
      }

      val existingAnimator = animator
      animator = null
      existingAnimator?.cancel()

      val w = view.width.toFloat()
      val h = view.height.toFloat()
      val density = view.resources.displayMetrics.density
      val cx = currentOriginX?.let { it.toFloat() * density } ?: (w / 2f)
      val cy = currentOriginY?.let { it.toFloat() * density } ?: (h / 2f)
      val maxR = hypot(max(abs(cx), abs(w - cx)), max(abs(cy), abs(h - cy)))
      val slideDx = if (currentDirection == "right") w else -w

      var barsFlipped = false
      val revealAnimator =
        ValueAnimator.ofFloat(0f, 1f).apply {
          duration = currentDuration
          interpolator =
            if (currentStyle == "slide") {
              AccelerateDecelerateInterpolator()
            } else {
              DecelerateInterpolator()
            }
          addUpdateListener { anim ->
            if (gen != generation) return@addUpdateListener
            val progress = anim.animatedValue as Float
            when (currentStyle) {
              "circle" -> view.setHole(cx, cy, progress * maxR)
              "slide" -> view.translationX = slideDx * progress
              "blur" -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                  val radius = BLUR_RADIUS_DP * density * progress
                  if (radius > 0.01f) {
                    view.setRenderEffect(RenderEffect.createBlurEffect(radius, radius, Shader.TileMode.CLAMP))
                  } else {
                    view.setRenderEffect(null)
                  }
                }
                view.alpha = 1f - progress
              }
              else -> view.alpha = 1f - progress
            }
            if (!barsFlipped && anim.animatedFraction >= 0.5f) {
              barsFlipped = true
              oldLightStatusBars = null
              oldLightNavigationBars = null
              if (activity != null && !activity.isFinishing && !activity.isDestroyed && targetLightBars != null) {
                applySystemBars(activity, targetLightBars, targetLightBars)
              }
            }
          }
          addListener(
            object : AnimatorListenerAdapter() {
              override fun onAnimationEnd(animation: Animator) {
                if (gen != generation || animator !== animation) return
                complete()
              }
            },
          )
        }
      animator = revealAnimator
      revealAnimator.start()
    }
  }

  fun cancel() {
    runOnMain {
      if (coverView != null || bitmap != null) {
        CoverLog.d {
          val end = now()
          val phase = finishStartedAt?.let { "finish animation running for ${end - it} ms" } ?: "finish not started"
          "instant: cover cancelled from JS ${end - capturedAt} ms after capture ($phase); see the JS log for the reason"
        }
      }
      finishStartedAt = null
      generation += 1
      val runningAnimator = animator
      animator = null
      runningAnimator?.cancel()

      val view = coverView
      coverView = null
      val activity = (view?.context as? Activity) ?: runCatching { AndroidHost.activity }.getOrNull()
      if (view != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        view.setRenderEffect(null)
      }
      (view?.parent as? ViewGroup)?.removeView(view)

      val shot = bitmap
      bitmap = null
      active = false
      if (shot != null && !shot.isRecycled) {
        shot.recycle()
      }

      if (oldLightStatusBars != null || oldLightNavigationBars != null) {
        oldLightStatusBars = null
        oldLightNavigationBars = null
        if (activity != null && !activity.isFinishing && !activity.isDestroyed) {
          val targetLight = !isDarkConfiguration(activity)
          applySystemBars(activity, targetLight, targetLight)
        }
      }

      val callback = pendingFinish
      pendingFinish = null
      callback?.invoke()
    }
  }

  private class ThemeCoverView(context: Context, private val shot: Bitmap) : View(context) {
    private val dstRect = Rect()
    private val clearPaint =
      Paint(Paint.ANTI_ALIAS_FLAG).apply {
        xfermode = PorterDuffXfermode(PorterDuff.Mode.CLEAR)
      }
    private var holeX = 0f
    private var holeY = 0f
    private var holeRadius = 0f

    init {
      setLayerType(LAYER_TYPE_HARDWARE, null)
      isClickable = true
      isFocusable = true
    }

    fun setHole(x: Float, y: Float, radius: Float) {
      holeX = x
      holeY = y
      holeRadius = radius
      invalidate()
    }

    fun clearHole() {
      if (holeRadius != 0f) {
        holeRadius = 0f
        invalidate()
      }
    }

    override fun onTouchEvent(event: MotionEvent): Boolean = true

    override fun onDraw(canvas: Canvas) {
      if (shot.isRecycled) return
      dstRect.set(0, 0, width, height)
      canvas.drawBitmap(shot, null, dstRect, null)
      if (holeRadius > 0f) {
        canvas.drawCircle(holeX, holeY, holeRadius, clearPaint)
      }
    }
  }
}
