package com.margelo.nitro.nitrowind

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.app.Activity
import android.content.Context
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Rect
import android.os.Handler
import android.os.Looper
import android.view.MotionEvent
import android.view.PixelCopy
import android.view.View
import android.view.ViewGroup
import android.view.animation.DecelerateInterpolator
import androidx.core.view.WindowCompat
import com.margelo.nitro.renderer.AndroidHost

/**
 * Process-level snapshot cover for Android theme transitions across Activity recreation.
 * Held strictly in memory: if the process dies mid-switch, the app starts cold in the new scheme.
 */
internal object ThemeCoverController {
  private val mainHandler = Handler(Looper.getMainLooper())

  @Volatile
  private var active: Boolean = false

  private var bitmap: Bitmap? = null
  private var coverView: ThemeCoverView? = null
  private var animator: ValueAnimator? = null
  private var durationMs: Long = 400L
  private var generation: Int = 0
  private var pendingFinish: (() -> Unit)? = null

  // System-bar icon appearances captured from the old window and kept until the animation is halfway.
  private var oldLightStatusBars: Boolean? = null
  private var oldLightNavigationBars: Boolean? = null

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

    val lightStatus = oldLightStatusBars
    val lightNav = oldLightNavigationBars
    if (lightStatus != null || lightNav != null) {
      val controller = WindowCompat.getInsetsController(activity.window, activity.window.decorView)
      if (lightStatus != null) controller.isAppearanceLightStatusBars = lightStatus
      if (lightNav != null) controller.isAppearanceLightNavigationBars = lightNav
    }
  }

  fun capture(style: String, durationMs: Double, callback: (Boolean) -> Unit) {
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
      val keepExistingCoverOrFail: () -> Unit = {
        val fallbackShot = bitmap?.takeIf { !it.isRecycled }
        if (fallbackShot != null) {
          this.durationMs = targetDuration
          coverView?.alpha = 1f
          callback(true)
        } else {
          callback(false)
        }
      }

      val activity = runCatching { AndroidHost.activity }.getOrNull()
      if (activity == null || activity.isFinishing || activity.isDestroyed) {
        keepExistingCoverOrFail()
        return@runOnMain
      }

      val window = activity.window
      val decor = window.decorView as? ViewGroup
      if (decor == null || decor.width <= 0 || decor.height <= 0) {
        keepExistingCoverOrFail()
        return@runOnMain
      }

      val insetsController = WindowCompat.getInsetsController(window, decor)
      val capturedLightStatus = oldLightStatusBars ?: insetsController.isAppearanceLightStatusBars
      val capturedLightNav = oldLightNavigationBars ?: insetsController.isAppearanceLightNavigationBars

      val shot =
        try {
          Bitmap.createBitmap(decor.width, decor.height, Bitmap.Config.ARGB_8888)
        } catch (_: Throwable) {
          keepExistingCoverOrFail()
          return@runOnMain
        }

      try {
        PixelCopy.request(
          window,
          shot,
          { result ->
            if (captureGen != generation) {
              shot.recycle()
              callback(false)
              return@request
            }
            if (result != PixelCopy.SUCCESS) {
              shot.recycle()
              keepExistingCoverOrFail()
              return@request
            }

            val currentActivity = runCatching { AndroidHost.activity }.getOrNull()
            if (currentActivity == null || currentActivity.isFinishing || currentActivity.isDestroyed) {
              shot.recycle()
              keepExistingCoverOrFail()
              return@request
            }

            val previousBitmap = bitmap
            bitmap = shot
            active = true
            this.durationMs = targetDuration
            oldLightStatusBars = capturedLightStatus
            oldLightNavigationBars = capturedLightNav
            attachCover(currentActivity, shot)
            if (previousBitmap != null && previousBitmap !== shot && !previousBitmap.isRecycled) {
              previousBitmap.recycle()
            }
            callback(true)
          },
          mainHandler,
        )
      } catch (_: Throwable) {
        shot.recycle()
        keepExistingCoverOrFail()
      }
    }
  }

  fun finish(completion: () -> Unit) {
    runOnMain {
      val view = coverView
      if (view == null) {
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
      val currentDuration = durationMs
      val activity = (view.context as? Activity) ?: runCatching { AndroidHost.activity }.getOrNull()
      val targetLightBars = activity?.let { !isDarkConfiguration(it) }

      val complete: () -> Unit = {
        if (gen == generation) {
          if (activity != null && !activity.isFinishing && !activity.isDestroyed && targetLightBars != null) {
            if (oldLightStatusBars != null || oldLightNavigationBars != null) {
              oldLightStatusBars = null
              oldLightNavigationBars = null
              applySystemBars(activity, targetLightBars, targetLightBars)
            }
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
        complete()
        return@runOnMain
      }

      val existingAnimator = animator
      animator = null
      existingAnimator?.cancel()

      var barsFlipped = false
      val fadeAnimator =
        ValueAnimator.ofFloat(0f, 1f).apply {
          duration = currentDuration
          interpolator = DecelerateInterpolator()
          addUpdateListener { anim ->
            if (gen != generation) return@addUpdateListener
            val progress = anim.animatedValue as Float
            view.alpha = 1f - progress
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
      animator = fadeAnimator
      fadeAnimator.start()
    }
  }

  fun cancel() {
    runOnMain {
      generation += 1
      val runningAnimator = animator
      animator = null
      runningAnimator?.cancel()

      val view = coverView
      coverView = null
      val activity = (view?.context as? Activity) ?: runCatching { AndroidHost.activity }.getOrNull()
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

    init {
      isClickable = true
      isFocusable = true
    }

    override fun onTouchEvent(event: MotionEvent): Boolean = true

    override fun onDraw(canvas: Canvas) {
      if (shot.isRecycled) return
      dstRect.set(0, 0, width, height)
      canvas.drawBitmap(shot, null, dstRect, null)
    }
  }
}
