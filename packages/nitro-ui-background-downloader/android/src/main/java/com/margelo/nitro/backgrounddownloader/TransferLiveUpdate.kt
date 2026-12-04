package com.margelo.nitro.backgrounddownloader

import android.Manifest
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.text.format.Formatter
import android.util.Log
import java.io.File
import org.json.JSONArray
import org.json.JSONObject

/** Transfer-agnostic phase an Android Live Update shows. Mirrors the iOS Live Activity phases. */
internal enum class LiveUpdatePhase {
  PENDING,
  ACTIVE,
  PAUSED,
  WAITING_FOR_NETWORK,
  COMPLETED,
  FAILED,
  STOPPED;

  val isRunning: Boolean
    get() = this == PENDING || this == ACTIVE

  val isFinal: Boolean
    get() = this == COMPLETED || this == FAILED || this == STOPPED
}

/** Per-transfer Live Update options, resolved by JS (`liveActivity`) and persisted across relaunches. */
internal data class LiveUpdateOptions(
  val title: String?,
  val progressTemplate: String?,
  val fileName: String,
)

/** What the Live Update knows about one transfer. */
internal data class LiveUpdateState(
  val kind: TransferKind,
  val options: LiveUpdateOptions,
  val phase: LiveUpdatePhase,
  val bytesTransferred: Long,
  val bytesTotal: Long,
)

/** Device and app facts that decide whether a notification may be promoted. */
internal data class LiveUpdateCapabilities(
  /** `Build.VERSION.SDK_INT_FULL`, for example `3600001` for Android 16 QPR2 (36.1). */
  val sdkIntFull: Int,
  /** `POST_NOTIFICATIONS` is granted (Android 13+) and notifications are on for the app. */
  val notificationsAllowed: Boolean,
  /** `POST_PROMOTED_NOTIFICATIONS` is granted. It is a normal permission, granted when declared. */
  val promotedPermissionGranted: Boolean,
  /** `NotificationManager.canPostPromotedNotifications()`: the user hasn't turned Live Updates off. */
  val promotionAllowedByUser: Boolean,
  /** The Live Update channel is above `IMPORTANCE_MIN`; the user can lower it. */
  val channelAllowsPromotion: Boolean,
) {
  val canPromote: Boolean
    get() =
      sdkIntFull >= MIN_SDK_INT_FULL &&
        notificationsAllowed &&
        promotedPermissionGranted &&
        promotionAllowedByUser &&
        channelAllowsPromotion

  /** First unmet requirement, for logs. `null` when [canPromote]. */
  val blocker: String?
    get() =
      when {
        sdkIntFull < MIN_SDK_INT_FULL -> "requires Android 16 QPR2 (API 36.1), device is $sdkIntFull"
        !notificationsAllowed -> "notifications are not allowed (POST_NOTIFICATIONS)"
        !promotedPermissionGranted -> "POST_PROMOTED_NOTIFICATIONS is not declared in the manifest"
        !promotionAllowedByUser -> "Live Updates are turned off for this app"
        !channelAllowsPromotion -> "the Live Update channel was lowered to IMPORTANCE_MIN"
        else -> null
      }

  companion object {
    /**
     * `Build.VERSION_CODES_FULL.BAKLAVA_1`: `setRequestPromotedOngoing`, its extra and
     * `POST_PROMOTED_NOTIFICATIONS` were added in API 36.1. The constant isn't in the API 36 SDK.
     */
    const val MIN_SDK_INT_FULL = 3_600_001
  }
}

/** Text and progress a Live Update shows, independent of the Android notification API. */
internal data class LiveUpdateContent(
  val kind: TransferKind,
  val phase: LiveUpdatePhase,
  val title: String,
  val text: String,
  /** Status-bar chip text. The system suggests at most 7 characters; `null` shows the icon only. */
  val shortCriticalText: String?,
  /** Whole percent in `0..100`, or `null` for an indeterminate bar or no bar. */
  val progress: Int?,
  val indeterminate: Boolean,
)

/** Outcome of [LiveUpdateBuilder.plan]. */
internal sealed interface LiveUpdatePlan {
  /** Show [content] as a promoted, ongoing `ProgressStyle` notification. */
  data class Promote(val content: LiveUpdateContent) : LiveUpdatePlan

  /** The transfer ended: stop promoting and show [content] as an ordinary notification. */
  data class Settle(val content: LiveUpdateContent) : LiveUpdatePlan

  /** The transfer was stopped: remove the Live Update. */
  data object Dismiss : LiveUpdatePlan

  /** Promotion isn't possible; the caller shows the standard transfer notification instead. */
  data class NotPromotable(val reason: String) : LiveUpdatePlan
}

/**
 * Pure part of the Live Update: decides what to show for a transfer, then builds the notification.
 *
 * [plan] has no Android dependency. [build] turns promotable content into a framework
 * `Notification` with `Notification.ProgressStyle` (API 36) and the promotion request extra.
 */
internal object LiveUpdateBuilder {
  /** Value of `Notification.EXTRA_REQUEST_PROMOTED_ONGOING` (API 36.1), set by `setRequestPromotedOngoing`. */
  const val EXTRA_REQUEST_PROMOTED_ONGOING = "android.requestPromotedOngoing"

  const val DEFAULT_PROGRESS_TEMPLATE = "{transferred} of {total}"

  fun plan(
    state: LiveUpdateState,
    capabilities: LiveUpdateCapabilities,
    formatBytes: (Long) -> String,
  ): LiveUpdatePlan {
    if (state.phase == LiveUpdatePhase.STOPPED) return LiveUpdatePlan.Dismiss
    capabilities.blocker?.let { return LiveUpdatePlan.NotPromotable(it) }
    val content = content(state, formatBytes)
    return if (state.phase.isFinal) LiveUpdatePlan.Settle(content) else LiveUpdatePlan.Promote(content)
  }

  fun content(state: LiveUpdateState, formatBytes: (Long) -> String): LiveUpdateContent {
    val options = state.options
    val title = options.title?.takeIf { it.isNotBlank() } ?: options.fileName
    val percent = percentOf(state.bytesTransferred, state.bytesTotal)
    val progressText =
      progressText(options.progressTemplate, state.bytesTransferred, state.bytesTotal, options.fileName, formatBytes)
    val upload = state.kind == TransferKind.UPLOAD
    return when (state.phase) {
      LiveUpdatePhase.PENDING ->
        LiveUpdateContent(state.kind, state.phase, title, if (state.bytesTransferred > 0L) "Resuming · $progressText" else "Starting…", null, percent, percent == null)
      LiveUpdatePhase.ACTIVE ->
        LiveUpdateContent(state.kind, state.phase, title, progressText, percent?.let { "$it%" }, percent, percent == null)
      LiveUpdatePhase.PAUSED ->
        LiveUpdateContent(state.kind, state.phase, title, "Paused · $progressText", "Paused", percent ?: 0, false)
      LiveUpdatePhase.WAITING_FOR_NETWORK ->
        LiveUpdateContent(state.kind, state.phase, title, "Waiting for network · $progressText", "Offline", percent ?: 0, false)
      LiveUpdatePhase.COMPLETED -> {
        val size = formatBytes(if (state.bytesTotal > 0L) state.bytesTotal else state.bytesTransferred)
        LiveUpdateContent(state.kind, state.phase, title, "${if (upload) "Uploaded" else "Downloaded"} · $size", "Done", 100, false)
      }
      LiveUpdatePhase.FAILED ->
        LiveUpdateContent(state.kind, state.phase, title, if (upload) "Upload failed" else "Download failed", "Failed", null, false)
      LiveUpdatePhase.STOPPED ->
        LiveUpdateContent(state.kind, state.phase, title, "Stopped", null, null, false)
    }
  }

  /** Whole percent in `0..100`, or `null` when the total size is unknown. */
  fun percentOf(transferred: Long, total: Long): Int? =
    if (total > 0L) ((transferred.coerceAtLeast(0L) * 100L) / total).toInt().coerceIn(0, 100) else null

  /**
   * Renders `{transferred}`, `{total}`, `{percent}` and `{fileName}` like the iOS Live Activity. An
   * unknown total renders `{total}` and `{percent}` as `…`, and the default template drops to the
   * transferred bytes alone.
   */
  fun progressText(
    template: String?,
    transferred: Long,
    total: Long,
    fileName: String,
    formatBytes: (Long) -> String,
  ): String {
    val knownTotal = total > 0L
    val resolved = template?.takeIf { it.isNotEmpty() } ?: if (knownTotal) DEFAULT_PROGRESS_TEMPLATE else "{transferred}"
    val percent = percentOf(transferred, total)?.let { "$it%" } ?: "…"
    return resolved
      .replace("{transferred}", formatBytes(transferred.coerceAtLeast(0L)))
      .replace("{total}", if (knownTotal) formatBytes(total) else "…")
      .replace("{percent}", percent)
      .replace("{fileName}", fileName)
  }

  /**
   * Builds the notification for [content]. A [LiveUpdatePlan.Promote] content is ongoing, has a
   * title, no custom views and no colorization, and requests promotion; a settled one is an
   * ordinary dismissible notification. Returns `null` when the system says a promotable
   * notification lacks promotable characteristics, so the caller falls back.
   */
  fun build(
    context: Context,
    channelId: String,
    content: LiveUpdateContent,
    promote: Boolean,
    contentIntent: PendingIntent?,
  ): Notification? {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.BAKLAVA) return null
    val upload = content.kind == TransferKind.UPLOAD
    val icon =
      when {
        content.phase == LiveUpdatePhase.COMPLETED ->
          if (upload) android.R.drawable.stat_sys_upload_done else android.R.drawable.stat_sys_download_done
        content.phase == LiveUpdatePhase.FAILED -> android.R.drawable.stat_notify_error
        upload -> android.R.drawable.stat_sys_upload
        else -> android.R.drawable.stat_sys_download
      }
    val builder =
      Notification.Builder(context, channelId)
        .setSmallIcon(icon)
        .setContentTitle(content.title)
        .setContentText(content.text)
        .setCategory(if (promote) Notification.CATEGORY_PROGRESS else Notification.CATEGORY_STATUS)
        .setVisibility(Notification.VISIBILITY_PUBLIC)
        .setOnlyAlertOnce(true)
        .setShowWhen(false)
        .setOngoing(promote)
        .setAutoCancel(!promote)
    contentIntent?.let(builder::setContentIntent)
    if (promote) {
      content.shortCriticalText?.let(builder::setShortCriticalText)
      val style = Notification.ProgressStyle().setStyledByProgress(true)
      if (content.indeterminate) {
        style.setProgressIndeterminate(true)
      } else {
        style.setProgressSegments(listOf(Notification.ProgressStyle.Segment(100)))
        style.setProgress(content.progress ?: 0)
      }
      builder.setStyle(style)
      builder.extras.putBoolean(EXTRA_REQUEST_PROMOTED_ONGOING, true)
    }
    val notification = builder.build()
    if (promote && !notification.hasPromotableCharacteristics()) return null
    return notification
  }
}

/** Decides when a progress update may reach the notification. Phase changes skip it. */
internal object LiveUpdateThrottle {
  /** Returns `0` to render now, or the milliseconds to wait before the trailing render. */
  fun delayBeforeRender(lastRenderAtMs: Long?, nowMs: Long, intervalMs: Long): Long {
    if (lastRenderAtMs == null) return 0L
    val due = lastRenderAtMs + intervalMs
    return if (nowMs >= due) 0L else due - nowMs
  }
}

/**
 * Mirrors background transfers onto Android 16 Live Updates: a promoted `ProgressStyle`
 * notification shown as a status-bar chip, at the top of the shade and on the lock screen. It is the
 * Android side of the `liveActivity` option (ADR 0005).
 *
 * The engine calls `register`, `progress`, `stateChanged` and `setUpdateInterval`. The UIDT job
 * calls `attachJob` / `detachJob`, so while a job runs the Live Update *is* the job's notification.
 * Paused, waiting and final states, and transfers without a UIDT job, are posted under
 * [liveNotificationIdFor].
 *
 * When promotion isn't possible (below API 36.1, permission not declared, Live Updates turned off for
 * the app, notifications denied), every hook only keeps bookkeeping, and the standard transfer
 * notification from [TransferNotificationProvider] is shown instead. Every platform call is wrapped,
 * so a Live Update never interrupts a transfer.
 */
internal object TransferLiveUpdate {
  private const val TAG = "NitroLiveUpdate"

  /** Default importance with no sound or vibration: visible on the lock screen, never "silent". */
  const val CHANNEL_ID = "nitro_bg_transfer_live"
  private const val CHANNEL_NAME = "Live transfer progress"
  private const val LIVE_ID_BASE = 0x4E7A0000
  private const val STORE_FILE = "live-updates.json"
  const val DEFAULT_UPDATE_INTERVAL_MS = 1000L
  private const val MIN_UPDATE_INTERVAL_MS = 250L

  private class Entry(
    val key: TransferKey,
    var options: LiveUpdateOptions,
    var phase: LiveUpdatePhase = LiveUpdatePhase.PENDING,
    var bytesTransferred: Long = 0L,
    var bytesTotal: Long = -1L,
    var lastRenderAtMs: Long? = null,
    /** Phase shown by the last promoted or settled render; `null` while the standard notification shows. */
    var renderedPhase: LiveUpdatePhase? = null,
    /** Phase of the last render, promoted or not, so a phase change skips the throttle exactly once. */
    var plannedPhase: LiveUpdatePhase? = null,
    var trailing: Runnable? = null,
    var postedOwn: Boolean = false,
  ) {
    fun state() = LiveUpdateState(key.kind, options, phase, bytesTransferred, bytesTotal)
  }

  private val lock = Any()
  private val entries = LinkedHashMap<TransferKey, Entry>()
  private val jobSinks = HashMap<TransferKey, (Notification?) -> Unit>()
  private val main by lazy { Handler(Looper.getMainLooper()) }
  @Volatile private var loaded = false
  @Volatile private var updateIntervalMs = DEFAULT_UPDATE_INTERVAL_MS
  @Volatile private var lastBlocker: String? = null

  fun liveNotificationIdFor(key: TransferKey): Int {
    val positiveHash = key.storageKey().hashCode() and 0x0FFFFFFF
    return LIVE_ID_BASE + (positiveHash % 1_000_000)
  }

  // MARK: - Engine hooks

  /** `setConfig({ liveActivity: { updateInterval } })`. */
  fun setUpdateInterval(intervalMs: Double) {
    if (intervalMs.isFinite()) updateIntervalMs = intervalMs.toLong().coerceAtLeast(MIN_UPDATE_INTERVAL_MS)
  }

  /** A transfer starts. `options == null` means no Live Update for it, and clears an earlier opt-in. */
  fun register(context: Context, key: TransferKey, options: LiveUpdateOptions?) {
    val ctx = context.applicationContext
    ensureLoaded(ctx)
    synchronized(lock) {
      entries.remove(key)?.trailing?.let(main::removeCallbacks)
      if (options != null) entries[key] = Entry(key, options)
      persistLocked(ctx)
    }
    // A new run replaces any paused or final notification left by an earlier run of this id.
    cancel(ctx, liveNotificationIdFor(key))
  }

  /** A progress event. Throttled to the update interval; a throttled update renders later, not never. */
  fun progress(context: Context, key: TransferKey, bytesTransferred: Long, bytesTotal: Long) {
    val ctx = context.applicationContext
    ensureLoaded(ctx)
    val delay: Long
    synchronized(lock) {
      val entry = entries[key] ?: return
      if (!entry.phase.isRunning) return
      entry.bytesTransferred = bytesTransferred
      entry.bytesTotal = bytesTotal
      if (entry.phase == LiveUpdatePhase.PENDING) entry.phase = LiveUpdatePhase.ACTIVE
      if (entry.trailing != null) return
      val now = SystemClock.elapsedRealtime()
      val reachedEnd = bytesTotal > 0L && bytesTransferred >= bytesTotal
      delay =
        if (reachedEnd || entry.plannedPhase != entry.phase) 0L
        else LiveUpdateThrottle.delayBeforeRender(entry.lastRenderAtMs, now, updateIntervalMs)
      if (delay > 0L) {
        val trailing = Runnable {
          synchronized(lock) { entries[key]?.trailing = null }
          render(ctx, key)
        }
        entry.trailing = trailing
        main.postDelayed(trailing, delay)
      }
    }
    if (delay == 0L) render(ctx, key)
  }

  /** A state change. Renders at once; final phases end the promotion and forget the transfer. */
  fun stateChanged(context: Context, key: TransferKey, phase: LiveUpdatePhase) {
    val ctx = context.applicationContext
    ensureLoaded(ctx)
    synchronized(lock) {
      val entry = entries[key] ?: return
      entry.trailing?.let(main::removeCallbacks)
      entry.trailing = null
      entry.phase = phase
      if (phase == LiveUpdatePhase.COMPLETED && entry.bytesTotal <= 0L) entry.bytesTotal = entry.bytesTransferred
    }
    render(ctx, key)
    if (phase.isFinal) {
      synchronized(lock) {
        entries.remove(key)
        persistLocked(ctx)
      }
    }
  }

  // MARK: - UIDT job hooks

  /**
   * Called from `onStartJob`. While attached, running phases update the job's notification through
   * [sink] (`JobService.setNotification`). `sink(null)` asks the job to show its standard notification.
   * Returns the promoted notification the job starts with, or `null` to use the standard one.
   */
  fun attachJob(context: Context, key: TransferKey, sink: (Notification?) -> Unit): Notification? {
    val ctx = context.applicationContext
    ensureLoaded(ctx)
    val notification: Notification?
    synchronized(lock) {
      val entry = entries[key] ?: return null
      jobSinks[key] = sink
      if (entry.phase.isFinal) return null
      if (!entry.phase.isRunning) entry.phase = LiveUpdatePhase.PENDING
      val plan = plan(ctx, entry)
      notification = (plan as? LiveUpdatePlan.Promote)?.let { buildPromoted(ctx, it.content) }
      entry.lastRenderAtMs = SystemClock.elapsedRealtime()
      entry.plannedPhase = entry.phase
      if (notification != null) entry.renderedPhase = entry.phase
      if (entry.postedOwn) cancel(ctx, liveNotificationIdFor(key))
      entry.postedOwn = false
    }
    return notification
  }

  fun detachJob(key: TransferKey) {
    synchronized(lock) { jobSinks.remove(key) }
  }

  /** `true` while the Live Update is the job's notification, so the job skips its standard updates. */
  fun hostsJobNotification(key: TransferKey): Boolean =
    synchronized(lock) { jobSinks.containsKey(key) && entries[key]?.renderedPhase?.isRunning == true }

  /** `true` while this transfer shows a promoted Live Update, so the standard notification stands down. */
  fun isPromoting(key: TransferKey): Boolean =
    synchronized(lock) { entries[key]?.renderedPhase?.let { !it.isFinal } == true }

  // MARK: - Rendering

  /**
   * Renders [key]'s current state. Runs entirely under [lock], platform calls included, so a render
   * and [attachJob] can't interleave and leave a stale notification posted.
   */
  private fun render(ctx: Context, key: TransferKey) {
    synchronized(lock) {
      val entry = entries[key] ?: return
      val plan = plan(ctx, entry)
      val wasPromoting = entry.renderedPhase?.let { !it.isFinal } == true
      val sink = if (entry.phase.isRunning) jobSinks[key] else null
      val liveId = liveNotificationIdFor(key)
      entry.lastRenderAtMs = SystemClock.elapsedRealtime()
      entry.plannedPhase = entry.phase
      if (Log.isLoggable(TAG, Log.DEBUG)) {
        Log.d(TAG, "render $key ${plan::class.simpleName} via ${if (sink != null) "job" else "notify"} at ${entry.lastRenderAtMs}")
      }
      fun cancelOwn() {
        if (entry.postedOwn) cancel(ctx, liveId)
        entry.postedOwn = false
      }
      when (plan) {
        is LiveUpdatePlan.Promote -> {
          val notification = buildPromoted(ctx, plan.content)
          if (notification == null) {
            // The system rejected the characteristics: give the job back its standard notification.
            entry.renderedPhase = null
            if (wasPromoting && sink != null) runCatching { sink(null) }
            cancelOwn()
          } else if (sink != null) {
            entry.renderedPhase = entry.phase
            runCatching { sink(notification) }.onFailure { Log.w(TAG, "setNotification failed for $key: ${it.message}") }
            cancelOwn()
          } else {
            entry.renderedPhase = entry.phase
            post(ctx, liveId, notification)
            entry.postedOwn = true
          }
        }
        is LiveUpdatePlan.Settle -> {
          entry.renderedPhase = entry.phase
          val handledElsewhere =
            plan.content.phase == LiveUpdatePhase.COMPLETED &&
              TransferNotificationProvider.showsCompletionNotification(key)
          val notification =
            if (handledElsewhere) null
            else LiveUpdateBuilder.build(ctx, CHANNEL_ID, plan.content, promote = false, contentIntent = launchAppIntent(ctx))
          if (notification != null) {
            post(ctx, liveId, notification)
            entry.postedOwn = true
          } else {
            cancelOwn()
          }
        }
        LiveUpdatePlan.Dismiss -> {
          entry.renderedPhase = entry.phase
          cancel(ctx, liveId)
          entry.postedOwn = false
        }
        is LiveUpdatePlan.NotPromotable -> {
          entry.renderedPhase = null
          if (lastBlocker != plan.reason) {
            lastBlocker = plan.reason
            Log.i(TAG, "Live Update not shown, using the standard notification: ${plan.reason}")
          }
          // Promotion was lost mid-transfer (for example turned off in Settings): fall back.
          if (wasPromoting && sink != null) runCatching { sink(null) }
          cancelOwn()
        }
      }
    }
  }

  private fun plan(ctx: Context, entry: Entry): LiveUpdatePlan =
    LiveUpdateBuilder.plan(entry.state(), capabilities(ctx)) { bytes -> formatBytes(ctx, bytes) }

  private fun buildPromoted(ctx: Context, content: LiveUpdateContent): Notification? {
    ensureChannel(ctx)
    return runCatching {
      LiveUpdateBuilder.build(ctx, CHANNEL_ID, content, promote = true, contentIntent = launchAppIntent(ctx))
    }.onFailure { Log.w(TAG, "Could not build Live Update: ${it.message}") }.getOrNull()
  }

  fun capabilities(context: Context): LiveUpdateCapabilities {
    val sdkFull =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.BAKLAVA) Build.VERSION.SDK_INT_FULL
      else Build.VERSION.SDK_INT * 100_000
    if (sdkFull < LiveUpdateCapabilities.MIN_SDK_INT_FULL) {
      return LiveUpdateCapabilities(sdkFull, false, false, false, false)
    }
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
    ensureChannel(context)
    return runCatching {
      LiveUpdateCapabilities(
        sdkIntFull = sdkFull,
        notificationsAllowed =
          granted(context, Manifest.permission.POST_NOTIFICATIONS) && manager?.areNotificationsEnabled() == true,
        promotedPermissionGranted = granted(context, POST_PROMOTED_NOTIFICATIONS),
        promotionAllowedByUser = manager?.canPostPromotedNotifications() == true,
        channelAllowsPromotion =
          manager?.getNotificationChannel(CHANNEL_ID)?.importance?.let { it > NotificationManager.IMPORTANCE_MIN } == true,
      )
    }.getOrDefault(LiveUpdateCapabilities(sdkFull, false, false, false, false))
  }

  /** `Manifest.permission.POST_PROMOTED_NOTIFICATIONS` (API 36.1); not in the API 36 SDK. */
  private const val POST_PROMOTED_NOTIFICATIONS = "android.permission.POST_PROMOTED_NOTIFICATIONS"

  private fun granted(context: Context, permission: String): Boolean =
    context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

  private fun ensureChannel(context: Context) {
    runCatching {
      val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
      if (manager.getNotificationChannel(CHANNEL_ID) != null) return
      val channel =
        NotificationChannel(CHANNEL_ID, CHANNEL_NAME, NotificationManager.IMPORTANCE_DEFAULT).apply {
          description = "Download and upload progress on the lock screen and in the status bar."
          setShowBadge(false)
          setSound(null, null)
          enableLights(false)
          enableVibration(false)
          lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        }
      manager.createNotificationChannel(channel)
    }
  }

  private fun formatBytes(context: Context, bytes: Long): String =
    runCatching { Formatter.formatShortFileSize(context, bytes) }.getOrDefault("$bytes B")

  private fun launchAppIntent(context: Context): PendingIntent? =
    runCatching {
      val launch = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
      launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
      PendingIntent.getActivity(context, 0, launch, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }.getOrNull()

  @SuppressLint("MissingPermission")
  private fun post(context: Context, id: Int, notification: Notification) {
    runCatching {
      val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
      manager.notify(id, notification)
    }.onFailure { Log.w(TAG, "Could not post Live Update $id: ${it.message}") }
  }

  private fun cancel(context: Context, id: Int) {
    runCatching {
      (context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager)?.cancel(id)
    }
  }

  // MARK: - Persistence (opt-ins survive a relaunch; kept apart from tasks.json)

  private fun storeFile(context: Context): File {
    val dir = File(context.filesDir, "nitro-background-downloader").apply { mkdirs() }
    return File(dir, STORE_FILE)
  }

  private fun ensureLoaded(context: Context) {
    if (loaded) return
    synchronized(lock) {
      if (loaded) return
      loaded = true
      runCatching {
        val file = storeFile(context)
        if (!file.exists()) return@runCatching
        val array = JSONArray(file.readText())
        for (i in 0 until array.length()) {
          val obj = array.getJSONObject(i)
          val kind = runCatching { TransferKind.valueOf(obj.getString("kind")) }.getOrNull() ?: continue
          val key = TransferKey(kind, obj.getString("id"))
          if (entries.containsKey(key)) continue
          entries[key] =
            Entry(
              key,
              LiveUpdateOptions(
                title = obj.optString("title").takeIf { obj.has("title") && !obj.isNull("title") },
                progressTemplate =
                  obj.optString("progressTemplate").takeIf { obj.has("progressTemplate") && !obj.isNull("progressTemplate") },
                fileName = obj.optString("fileName"),
              ),
              phase = LiveUpdatePhase.PAUSED,
            )
        }
      }.onFailure { Log.w(TAG, "Could not read $STORE_FILE: ${it.message}") }
    }
  }

  private fun persistLocked(context: Context) {
    runCatching {
      val array = JSONArray()
      for (entry in entries.values) {
        array.put(
          JSONObject()
            .put("kind", entry.key.kind.name)
            .put("id", entry.key.id)
            .put("title", entry.options.title ?: JSONObject.NULL)
            .put("progressTemplate", entry.options.progressTemplate ?: JSONObject.NULL)
            .put("fileName", entry.options.fileName)
        )
      }
      val file = storeFile(context)
      val tmp = File(file.parentFile, "$STORE_FILE.tmp")
      tmp.writeText(array.toString())
      if (!tmp.renameTo(file)) {
        file.writeText(array.toString())
        tmp.delete()
      }
    }.onFailure { Log.w(TAG, "Could not save $STORE_FILE: ${it.message}") }
  }
}
