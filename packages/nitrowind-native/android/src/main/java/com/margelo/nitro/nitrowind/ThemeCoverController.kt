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
import java.lang.ref.WeakReference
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

  private val DEFAULT_REQUEST =
    CoverRequest(ThemeTransitionStyle.FADE, 400.0, null, null, ThemeTransitionDirection.LEFT)

  private val mainHandler = Handler(Looper.getMainLooper())

  @Volatile
  private var active: Boolean = false

  private var bitmap: Bitmap? = null
  private var coverView: ThemeCoverView? = null
  private var animator: ValueAnimator? = null
  private var request: CoverRequest = DEFAULT_REQUEST
  private var generation: Int = 0
  private var pendingFinish: (() -> Unit)? = null

  // System-bar icon appearances captured from the old window and kept until the animation is halfway.
  private var oldLightStatusBars: Boolean? = null
  private var oldLightNavigationBars: Boolean? = null

  // Dev diagnostics only (CoverLog): when the current cover was captured and its finish animation started.
  private var capturedAt: Long = 0L
  private var finishStartedAt: Long? = null

  private fun now(): Long = SystemClock.uptimeMillis()

  // The newest Activity seen by onActivityCreated. A recreated Activity exists from onCreate,
  // but AndroidHost only attaches it after its first layout.
  private var latestActivity: WeakReference<Activity>? = null

  // Test seam (lastCaptureOutcome): what the most recent capture did.
  private var lastOutcome: String = "none"

  private fun isAlive(activity: Activity?): Boolean =
    activity != null && !activity.isFinishing && !activity.isDestroyed

  // Dev diagnostics only (CoverLog.v): Activity lifecycle callbacks, registered once in debug builds.
  private var lifecycleLogRegistered = false

  private fun id(activity: Activity?): String =
    if (activity == null) "none" else "activity@${Integer.toHexString(System.identityHashCode(activity))}"

  private fun hostActivity(): Activity? = runCatching { AndroidHost.activity }.getOrNull()

  /** One-line identity and state of [activity], for CoverLog.v only. */
  private fun describe(activity: Activity?): String {
    if (activity == null) return "none"
    val state = (activity as? androidx.lifecycle.LifecycleOwner)?.lifecycle?.currentState
    val decor = activity.window?.decorView
    return buildString {
      append(id(activity))
      append(" state=$state changingConfigurations=${activity.isChangingConfigurations}")
      append(" finishing=${activity.isFinishing} destroyed=${activity.isDestroyed}")
      append(" night=${isDarkConfiguration(activity)}")
      if (decor != null) {
        append(" decor=${decor.width}x${decor.height} attached=${decor.isAttachedToWindow} inLayout=${decor.isInLayout}")
      }
      append(" host=${hostActivity() === activity}")
    }
  }

  private fun registerLifecycleLog(activity: Activity) {
    if (!CoverLog.enabled || lifecycleLogRegistered) return
    lifecycleLogRegistered = true
    activity.application.registerActivityLifecycleCallbacks(
      object : android.app.Application.ActivityLifecycleCallbacks {
        private fun log(event: String, a: Activity) {
          CoverLog.v { "lifecycle $event ${id(a)} changingConfigurations=${a.isChangingConfigurations} host=${hostActivity() === a}" }
        }

        override fun onActivityCreated(a: Activity, savedInstanceState: android.os.Bundle?) = log("created", a)
        override fun onActivityStarted(a: Activity) = log("started", a)
        override fun onActivityResumed(a: Activity) = log("resumed", a)
        override fun onActivityPaused(a: Activity) = log("paused", a)
        override fun onActivityStopped(a: Activity) = log("stopped", a)
        override fun onActivitySaveInstanceState(a: Activity, outState: android.os.Bundle) {}
        override fun onActivityDestroyed(a: Activity) = log("destroyed", a)
      },
    )
  }

  /** Removes [view] from its parent, logging (CoverLog.v) whether the window was mid-layout (#38). */
  private fun removeCover(view: View?, why: String) {
    val parent = view?.parent as? ViewGroup ?: return
    if (CoverLog.verbose) {
      val message =
        "cover removed ($why) from ${id(view.context as? Activity)} children=${parent.childCount} " +
          "parentInLayout=${parent.isInLayout} layoutRequested=${parent.isLayoutRequested}"
      // Removing a child mid-layout is the #38 suspect, so log who did it.
      if (parent.isInLayout) {
        android.util.Log.v(CoverLog.TAG, message, Throwable("cover removed during layout"))
      } else {
        android.util.Log.v(CoverLog.TAG, message)
      }
    }
    parent.removeView(view)
  }

  /** The Activity a cover goes on: AndroidHost's, or a recreated one AndroidHost has not attached yet. */
  private fun liveActivity(): Activity? {
    val host = runCatching { AndroidHost.activity }.getOrNull()
    if (isAlive(host)) return host
    return latestActivity?.get()?.takeIf { isAlive(it) }
  }

  val isActive: Boolean
    get() = active

  /**
   * Test-only: what the most recent capture did. `none` before the first capture, `pending` until its
   * callback runs, then `captured`, `captured on the recreated Activity`, `reused: <reason>`,
   * `failed: <reason>` or `superseded`.
   */
  val lastCaptureOutcome: String
    get() = lastOutcome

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
      removeCover(existing, "replaced by a new cover")
    }
    val view = ThemeCoverView(activity, shot)
    val decor = activity.window.decorView as ViewGroup
    CoverLog.v { "cover added to ${id(activity)} children=${decor.childCount} decorInLayout=${decor.isInLayout}" }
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
    registerLifecycleLog(activity)
    CoverLog.v {
      "onActivityCreated ${describe(activity)} previous=${id(latestActivity?.get())} " +
        "cover=${bitmap?.takeIf { !it.isRecycled } != null}"
    }
    latestActivity = WeakReference(activity)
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

  /** Clamps the duration, drops a partial or non-finite origin, and defaults the direction to left. */
  private fun normalize(request: CoverRequest): CoverRequest {
    val x = request.originX?.takeIf { it.isFinite() }
    val y = request.originY?.takeIf { it.isFinite() }
    val hasOrigin = x != null && y != null
    return request.copy(
      durationMs = request.durationMs.coerceAtLeast(0.0),
      originX = if (hasOrigin) x else null,
      originY = if (hasOrigin) y else null,
      direction = request.direction ?: ThemeTransitionDirection.LEFT,
    )
  }

  fun capture(requested: CoverRequest, callback: (Boolean) -> Unit) {
    runOnMain {
      // Supersede any in-flight capture or finish animation without removing the current cover,
      // so the new PixelCopy photographs the screen with the existing cover included.
      generation += 1
      val captureGen = generation
      lastOutcome = "pending"
      val runningAnimator = animator
      animator = null
      runningAnimator?.cancel()

      val prevFinish = pendingFinish
      pendingFinish = null
      prevFinish?.invoke()

      val target = normalize(requested)
      val style = target.style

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
          lastOutcome = "reused: $reason"
          request = target
          coverView?.resetEffects()
          callback(true)
        } else {
          lastOutcome = "failed: $reason"
          callback(false)
        }
      }

      val activity = runCatching { AndroidHost.activity }.getOrNull()
      CoverLog.v {
        "capture request gen=$captureGen style=$style on ${describe(activity)} latest=${id(latestActivity?.get())}"
      }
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
            CoverLog.v {
              "PixelCopy gen=$captureGen result=$result after ${now() - captureStart} ms (current gen=$generation); " +
                "requested on ${describe(activity)}; host now ${describe(hostActivity())}; " +
                "latest=${id(latestActivity?.get())}; cover goes on ${id(liveActivity())}"
            }
            if (captureGen != generation) {
              CoverLog.d { "capture superseded by a newer capture or cancel (style=$style)" }
              lastOutcome = "superseded"
              shot.recycle()
              callback(false)
              return@request
            }
            if (result != PixelCopy.SUCCESS) {
              shot.recycle()
              keepExistingCoverOrFail("PixelCopy result $result")
              return@request
            }

            // A relaunch (theme, rotation) can destroy the photographed Activity while PixelCopy runs (#36).
            // The pixels are still the old frame, so the cover goes on the recreated Activity.
            val currentActivity = liveActivity()
            if (currentActivity == null) {
              shot.recycle()
              keepExistingCoverOrFail("Activity gone after PixelCopy")
              return@request
            }
            lastOutcome = if (currentActivity === activity) "captured" else "captured on the recreated Activity"

            val previousBitmap = bitmap
            bitmap = shot
            active = true
            request = target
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
                append("capture style=$style duration=${target.durationMs.toLong()} ms")
                val x = target.originX
                val y = target.originY
                if (x != null && y != null) append(" origin=(${x.toInt()}, ${y.toInt()})")
                if (requested.direction != null) append(" direction=${requested.direction}")
                append(" (PixelCopy ${capturedAt - captureStart} ms")
                if (previousBitmap != null) append(", interrupts a cover still on screen")
                append(")")
              }
            }
            if (style == ThemeTransitionStyle.BLUR && Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
              CoverLog.d { "fallback: blur needs RenderEffect (API 31), fading instead on API ${Build.VERSION.SDK_INT}" }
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
      val current = request
      val currentStyle = current.style
      val currentDuration = current.durationMs.toLong()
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
          view.resetEffects()
          removeCover(view, "finish")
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
      val cx = current.originX?.let { it.toFloat() * density } ?: (w / 2f)
      val cy = current.originY?.let { it.toFloat() * density } ?: (h / 2f)
      val maxR = hypot(max(abs(cx), abs(w - cx)), max(abs(cy), abs(h - cy)))
      val slideDx = if (current.direction == ThemeTransitionDirection.RIGHT) w else -w

      var barsFlipped = false
      val revealAnimator =
        ValueAnimator.ofFloat(0f, 1f).apply {
          duration = currentDuration
          interpolator =
            if (currentStyle == ThemeTransitionStyle.SLIDE) {
              AccelerateDecelerateInterpolator()
            } else {
              DecelerateInterpolator()
            }
          addUpdateListener { anim ->
            if (gen != generation) return@addUpdateListener
            val progress = anim.animatedValue as Float
            when (currentStyle) {
              ThemeTransitionStyle.CIRCLE -> view.setHole(cx, cy, progress * maxR)
              // Moves only the drawn snapshot: the view stays full screen, so the strip it uncovers still blocks touches.
              ThemeTransitionStyle.SLIDE -> view.setSlideOffset(slideDx * progress)
              ThemeTransitionStyle.BLUR -> {
                view.setBlur(BLUR_RADIUS_DP * density * progress)
                view.alpha = 1f - progress
              }
              ThemeTransitionStyle.FADE -> view.alpha = 1f - progress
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
      view?.resetEffects()
      removeCover(view, "cancel")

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
    private var slideOffset = 0f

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

    /** Draws the snapshot shifted by [dx] px while the view itself keeps covering, and blocking, the whole window. */
    fun setSlideOffset(dx: Float) {
      slideOffset = dx
      invalidate()
    }

    /** Blurs the cover by [radius] px. RenderEffect needs API 31; older devices ignore it. */
    fun setBlur(radius: Float) {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        setRenderEffect(
          if (radius > 0.01f) RenderEffect.createBlurEffect(radius, radius, Shader.TileMode.CLAMP) else null,
        )
      }
    }

    /** Returns the cover to a fully opaque, unshifted, unblurred snapshot with no circle hole. */
    fun resetEffects() {
      alpha = 1f
      setBlur(0f)
      if (holeRadius != 0f || slideOffset != 0f) {
        holeRadius = 0f
        slideOffset = 0f
        invalidate()
      }
    }

    override fun onTouchEvent(event: MotionEvent): Boolean = true

    override fun onDraw(canvas: Canvas) {
      if (shot.isRecycled) return
      dstRect.set(0, 0, width, height)
      if (slideOffset != 0f) {
        canvas.save()
        canvas.translate(slideOffset, 0f)
        canvas.drawBitmap(shot, null, dstRect, null)
        canvas.restore()
      } else {
        canvas.drawBitmap(shot, null, dstRect, null)
      }
      if (holeRadius > 0f) {
        canvas.drawCircle(holeX, holeY, holeRadius, clearPaint)
      }
    }
  }
}
