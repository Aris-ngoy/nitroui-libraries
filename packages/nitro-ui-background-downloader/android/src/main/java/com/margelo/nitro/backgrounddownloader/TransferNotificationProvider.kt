package com.margelo.nitro.backgrounddownloader

import android.Manifest
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.SystemClock
import android.util.Log
import android.webkit.MimeTypeMap
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import java.io.File

/** Kind of background transfer executed through [BackgroundTransferHarness]. */
internal enum class TransferKind {
  DOWNLOAD,
  UPLOAD,
}

/** Stable composite identifier preventing ID collisions between downloads and uploads. */
internal data class TransferKey(
  val kind: TransferKind,
  val id: String,
) {
  fun storageKey(): String = "${kind.name.lowercase()}:$id"
}

/** Transfer-agnostic notification lifecycle state consumed by [TransferNotificationProvider]. */
internal enum class TransferNotificationState {
  PENDING,
  ACTIVE,
  PAUSED,
  DONE,
  FAILED,
  STOPPED,
}

/** Snapshot passed into [TransferNotificationProvider] for rendering or updating notifications. */
internal data class TransferNotificationSnapshot(
  val key: TransferKey,
  /** Per-task title (`notificationTitle`); `null` falls back to the configured title, then [fallbackTitle]. */
  val title: String?,
  val bytesTransferred: Long,
  val bytesTotal: Long,
  val state: TransferNotificationState,
  val groupId: String? = null,
  val groupName: String? = null,
  /** Title used when neither a per-task nor a configured title exists, e.g. the file name. */
  val fallbackTitle: String? = null,
  /** Absolute path of the finished file, used by the tap-to-open completion notification. */
  val location: String? = null,
) {
  val isRunning: Boolean
    get() = state == TransferNotificationState.PENDING || state == TransferNotificationState.ACTIVE

  val isTracked: Boolean
    get() = isRunning || state == TransferNotificationState.PAUSED

  /** Whole percent in `0..100`, or `null` when the total size is unknown. */
  val percent: Int?
    get() =
      if (bytesTotal > 0L) ((bytesTransferred * 100L) / bytesTotal).toInt().coerceIn(0, 100) else null

  fun withDefaultsFrom(previous: TransferNotificationSnapshot?): TransferNotificationSnapshot {
    if (previous == null) return this
    return copy(
      title = title ?: previous.title,
      groupId = groupId ?: previous.groupId,
      groupName = groupName ?: previous.groupName,
      fallbackTitle = fallbackTitle ?: previous.fallbackTitle,
    )
  }
}

/**
 * Notification provider for both UIDT (`JobService.setNotification`) and Foreground Service
 * (`Service.startForeground`) transfers, shared by downloads and uploads.
 *
 * - `showNotificationsEnabled = false` (default): only the minimal silent notification that Android
 *   14+ UIDT and API 26–33 foreground services require.
 * - `showNotificationsEnabled = true`: per-transfer progress notifications with configurable texts,
 *   an optional cancel action ([NitroTransferCancelReceiver]), notification grouping
 *   (`individual` or `summaryOnly`), and an optional tap-to-open completion notification
 *   ([NitroTransferFileProvider]).
 *
 * Every post is skipped when `POST_NOTIFICATIONS` is missing on Android 13+, and every platform call
 * is wrapped so a notification failure never interrupts a transfer.
 *
 * Notification ids per transfer: the ongoing one ([notificationIdFor], owned by the UIDT job when one
 * hosts the transfer) and a status one ([statusNotificationIdFor]) for the paused and completion
 * notifications, which must outlive the job. Each group has a summary ([summaryNotificationIdFor]);
 * in `summaryOnly` mode on Android 14+, every UIDT job in the group shares the summary id.
 */
internal object TransferNotificationProvider {
  private const val TAG = "NitroTransferNotify"

  const val FGS_NOTIFICATION_ID = 0x4E424401

  private const val SILENT_CHANNEL_ID = "nitro_bg_transfer_silent"
  private const val SILENT_CHANNEL_NAME = "Background transfers (silent)"
  /**
   * Default importance with no sound or vibration, so progress shows on the lock screen without
   * "show silent notifications". A new id: Android never raises the importance of an installed
   * channel, so the earlier low-importance [LEGACY_PROGRESS_CHANNEL_ID] is deleted instead.
   */
  private const val PROGRESS_CHANNEL_ID = "nitro_bg_transfer_progress_v2"
  private const val PROGRESS_CHANNEL_NAME = "Background transfers"
  private const val LEGACY_PROGRESS_CHANNEL_ID = "nitro_bg_transfer_progress"
  private const val PER_TRANSFER_ID_BASE = 0x4E424410
  private const val STATUS_ID_BASE = 0x4E5A0000
  private const val SUMMARY_ID_BASE = 0x4E6A0000
  private const val GROUP_KEY_PREFIX = "nitro_bg_transfers:"
  private const val MIN_PROGRESS_UPDATE_MS = 500L

  /** Group used for tasks without a `groupId` while grouping is enabled. */
  const val DEFAULT_GROUP_ID = "default"

  private val lock = Any()
  private val tracked = LinkedHashMap<TransferKey, TransferNotificationSnapshot>()
  private val renderMarks = HashMap<Int, RenderMark>()
  private val postedSummaries = HashMap<String, String>()

  /**
   * Transfers whose last state was paused or terminal. A progress update that races a pause or stop
   * arrives after it, so `ACTIVE` snapshots are ignored for these keys until a run starts again
   * with `PENDING`.
   */
  private val settledKeys = LinkedHashSet<TransferKey>()
  private const val MAX_SETTLED_KEYS = 512

  @Volatile private var receiverDeclared: Boolean? = null

  @Volatile var config: TransferNotificationConfig = TransferNotificationConfig()
    private set

  var showNotificationsEnabled: Boolean
    get() = config.showNotificationsEnabled
    set(value) {
      synchronized(lock) { config = config.copy(showNotificationsEnabled = value) }
    }

  /** Applies the notification fields present in [native]; absent fields keep their current value. */
  fun applyConfig(native: NativeDownloaderConfig) {
    val stale = ArrayList<Int>()
    synchronized(lock) {
      val old = config
      val next = old.merging(native)
      config = next
      // Snapshots after this call follow the new settings, so nothing would ever update or remove
      // notifications posted under the old ones: a summary when grouping changes or notifications
      // turn off, and every transfer notification when they turn off.
      val groupingChanged = old.groupingEnabled != next.groupingEnabled || old.groupingMode != next.groupingMode
      if (old.showNotificationsEnabled && (!next.showNotificationsEnabled || groupingChanged)) {
        val groups = HashSet(postedSummaries.keys)
        tracked.values.mapNotNullTo(groups) { groupIdFor(old, it) }
        groups.mapTo(stale, ::summaryNotificationIdFor)
        postedSummaries.clear()
      }
      if (!next.showNotificationsEnabled) {
        for (key in tracked.keys) {
          stale += notificationIdFor(key)
          stale += statusNotificationIdFor(key)
        }
        tracked.clear()
      }
      renderMarks.clear()
    }
    if (stale.isNotEmpty()) {
      runCatching {
        val context = TransferRuntimeContext.get()
        stale.forEach { cancel(context, it) }
      }
    }
  }

  fun notificationIdFor(key: TransferKey): Int {
    val positiveHash = key.storageKey().hashCode() and 0x0FFFFFFF
    return PER_TRANSFER_ID_BASE + (positiveHash % 1_000_000)
  }

  fun statusNotificationIdFor(key: TransferKey): Int {
    val positiveHash = key.storageKey().hashCode() and 0x0FFFFFFF
    return STATUS_ID_BASE + (positiveHash % 1_000_000)
  }

  fun summaryNotificationIdFor(groupId: String): Int {
    val positiveHash = "group:$groupId".hashCode() and 0x0FFFFFFF
    return SUMMARY_ID_BASE + (positiveHash % 1_000_000)
  }

  fun hasNotificationPermission(context: Context): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true
    return runCatching {
      ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
        PackageManager.PERMISSION_GRANTED
    }.getOrDefault(false)
  }

  fun ensureChannels(context: Context) {
    runCatching {
      val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
      if (manager.getNotificationChannel(SILENT_CHANNEL_ID) == null) {
        val silentChannel =
          NotificationChannel(
            SILENT_CHANNEL_ID,
            SILENT_CHANNEL_NAME,
            NotificationManager.IMPORTANCE_MIN,
          ).apply {
            setShowBadge(false)
            setSound(null, null)
            enableLights(false)
            enableVibration(false)
            lockscreenVisibility = Notification.VISIBILITY_SECRET
          }
        manager.createNotificationChannel(silentChannel)
      }
      if (manager.getNotificationChannel(PROGRESS_CHANNEL_ID) == null) {
        val progressChannel =
          NotificationChannel(
            PROGRESS_CHANNEL_ID,
            PROGRESS_CHANNEL_NAME,
            NotificationManager.IMPORTANCE_DEFAULT,
          ).apply {
            description = "Download and upload progress, also shown on the lock screen."
            setShowBadge(false)
            setSound(null, null)
            enableLights(false)
            enableVibration(false)
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
          }
        manager.createNotificationChannel(progressChannel)
        if (manager.getNotificationChannel(LEGACY_PROGRESS_CHANNEL_ID) != null) {
          manager.deleteNotificationChannel(LEGACY_PROGRESS_CHANNEL_ID)
        }
      }
    }
  }

  // MARK: - UIDT job notification

  /** Notification id a UIDT job passes to `setNotification` for [snapshot]'s transfer. */
  fun jobNotificationIdFor(snapshot: TransferNotificationSnapshot): Int {
    val cfg = config
    if (cfg.showNotificationsEnabled && cfg.isSummaryOnly) {
      return summaryNotificationIdFor(groupIdFor(cfg, snapshot) ?: DEFAULT_GROUP_ID)
    }
    return notificationIdFor(snapshot.key)
  }

  /** The system removes job notifications when the job ends; a shared summary id is removed after the last job. */
  fun jobEndNotificationPolicy(): Int = JobService.JOB_END_NOTIFICATION_POLICY_REMOVE

  /** Notification a UIDT job passes to `setNotification` for [snapshot]. */
  fun buildJobNotification(context: Context, snapshot: TransferNotificationSnapshot): Notification {
    val cfg = config
    if (!cfg.showNotificationsEnabled) {
      return buildRequiredHarnessNotification(context, snapshot.key, 1)
    }
    if (cfg.isSummaryOnly) {
      val groupId = groupIdFor(cfg, snapshot) ?: DEFAULT_GROUP_ID
      val members = synchronized(lock) { membersOf(cfg, groupId) }.ifEmpty { listOf(snapshot) }
      return buildSummaryNotification(context, cfg, groupId, members)
    }
    return buildTransferNotification(context, snapshot)
  }

  /**
   * Builds the mandatory notification required by Android 14+ UIDT `setNotification(...)` or
   * API 26–33 `startForeground(...)`. Always succeeds even if `POST_NOTIFICATIONS` is denied.
   */
  fun buildRequiredHarnessNotification(
    context: Context,
    key: TransferKey? = null,
    activeCount: Int = 1,
  ): Notification {
    ensureChannels(context)
    val enabled = showNotificationsEnabled
    val channelId = if (enabled) PROGRESS_CHANNEL_ID else SILENT_CHANNEL_ID
    val priority = if (enabled) NotificationCompat.PRIORITY_DEFAULT else NotificationCompat.PRIORITY_MIN
    val title = resolveAppLabel(context)
    val contentText =
      if (enabled) {
        if (activeCount > 1) {
          "Transferring $activeCount files"
        } else if (key?.kind == TransferKind.UPLOAD) {
          "Uploading…"
        } else {
          "Downloading…"
        }
      } else {
        "Background transfer in progress"
      }

    val builder =
      NotificationCompat.Builder(context, channelId)
        .setSmallIcon(smallIconFor(key?.kind))
        .setContentTitle(title)
        .setContentText(contentText)
        .setPriority(priority)
        .setCategory(NotificationCompat.CATEGORY_PROGRESS)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setShowWhen(false)
    if (enabled) {
      // The progress channel is silent itself. NotificationCompat.setSilent would also put the
      // notification in a "silent" group, bundling unrelated transfers.
      builder.setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      launchAppIntent(context)?.let(builder::setContentIntent)
    } else {
      builder.setSilent(true)
    }
    return builder.build()
  }

  /** Per-transfer notification: progress while running, the paused text while paused. */
  fun buildTransferNotification(
    context: Context,
    snapshot: TransferNotificationSnapshot,
  ): Notification {
    val cfg = config
    if (!cfg.showNotificationsEnabled) {
      return buildRequiredHarnessNotification(context, snapshot.key, 1)
    }

    ensureChannels(context)
    val texts = cfg.textsFor(snapshot.key.kind)
    val builder =
      NotificationCompat.Builder(context, PROGRESS_CHANNEL_ID)
        .setSmallIcon(smallIconFor(snapshot.key.kind))
        .setContentTitle(resolveTitle(context, texts, snapshot))
        .setPriority(NotificationCompat.PRIORITY_DEFAULT)
        .setCategory(NotificationCompat.CATEGORY_PROGRESS)
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        .setOnlyAlertOnce(true)
        .setShowWhen(false)
    launchAppIntent(context)?.let(builder::setContentIntent)
    groupIdFor(cfg, snapshot)?.let { builder.setGroup(GROUP_KEY_PREFIX + it) }

    val percent = snapshot.percent
    when (snapshot.state) {
      TransferNotificationState.PENDING -> {
        builder.setOngoing(true)
        if (percent != null) builder.setProgress(100, percent, false) else builder.setProgress(0, 0, true)
        builder.setContentText(texts.starting)
      }
      TransferNotificationState.ACTIVE -> {
        builder.setOngoing(true)
        if (percent != null) {
          builder.setProgress(100, percent, false)
          builder.setContentText(TransferNotificationConfig.formatTemplate(texts.progress, progress = percent))
        } else {
          builder.setProgress(0, 0, true)
          builder.setContentText(TransferNotificationConfig.stripProgress(texts.progress))
        }
      }
      TransferNotificationState.PAUSED -> {
        builder.setOngoing(false)
        if (percent != null) builder.setProgress(100, percent, false)
        builder.setContentText(texts.paused)
      }
      TransferNotificationState.DONE -> {
        builder.setOngoing(false)
        builder.setContentText(texts.finished)
      }
      TransferNotificationState.FAILED,
      TransferNotificationState.STOPPED -> {
        builder.setOngoing(false)
      }
    }

    if (cfg.showCancelAction && snapshot.isTracked) {
      cancelAction(context, snapshot.key, texts.cancel)?.let(builder::addAction)
    }

    return builder.build()
  }

  // MARK: - Lifecycle

  /** Posts or updates notifications for a transfer that is not hosted by a UIDT job. */
  fun notifyTransferUpdate(context: Context, snapshot: TransferNotificationSnapshot) {
    onSnapshot(context, snapshot, hostedByJob = false)
  }

  /**
   * Records a transfer's state and updates every notification derived from it: the per-transfer
   * notification (unless a UIDT job hosts it), the paused or completion notification, and the group
   * summary.
   *
   * While the transfer's Android Live Update (#75) is promoted, it is the only notification shown
   * for the transfer: running and paused snapshots remove this provider's notifications for it and
   * drop it from its group summary. The completion notification still posts, since the Live Update
   * then ends without one of its own ([showsCompletionNotification]).
   *
   * Returns `true` when [hostedByJob] and the hosting job should call `setNotification` with
   * [buildJobNotification]. Updates whose rendered text would not change, or that arrive less than
   * 500 ms after the last progress update, return `false` to stay under the system's rate limit.
   */
  fun onSnapshot(context: Context, snapshot: TransferNotificationSnapshot, hostedByJob: Boolean): Boolean {
    val cfg = config
    if (!cfg.showNotificationsEnabled) {
      synchronized(lock) { tracked.remove(snapshot.key) }
      return false
    }
    if (snapshot.isTracked && TransferLiveUpdate.isPromoting(snapshot.key)) {
      standDownForLiveUpdate(context.applicationContext, cfg, snapshot.key)
      return false
    }
    val ctx = context.applicationContext
    val key = snapshot.key

    val previous: TransferNotificationSnapshot?
    val merged: TransferNotificationSnapshot
    synchronized(lock) {
      when (snapshot.state) {
        TransferNotificationState.PENDING -> settledKeys.remove(key)
        TransferNotificationState.ACTIVE -> if (settledKeys.contains(key)) return false
        else -> {
          settledKeys.remove(key)
          settledKeys.add(key)
          if (settledKeys.size > MAX_SETTLED_KEYS) settledKeys.remove(settledKeys.first())
        }
      }
      previous = tracked[key]
      merged = snapshot.withDefaultsFrom(previous)
      if (merged.isTracked) tracked[key] = merged else tracked.remove(key)
    }

    var updateJob = false
    when (merged.state) {
      TransferNotificationState.PENDING,
      TransferNotificationState.ACTIVE -> {
        if (previous == null || previous.state == TransferNotificationState.PAUSED) {
          cancel(ctx, statusNotificationIdFor(key))
        }
        if (hostedByJob) {
          updateJob = shouldRenderJob(cfg, merged)
        } else if (!cfg.isSummaryOnly) {
          val id = notificationIdFor(key)
          if (shouldRender(id, transferSignature(merged), merged.percent ?: -1)) {
            post(ctx, id) { buildTransferNotification(ctx, merged) }
          }
        }
      }
      TransferNotificationState.PAUSED -> {
        cancel(ctx, notificationIdFor(key))
        if (!cfg.isSummaryOnly) {
          post(ctx, statusNotificationIdFor(key)) { buildTransferNotification(ctx, merged) }
        }
      }
      TransferNotificationState.DONE -> {
        cancel(ctx, notificationIdFor(key))
        if (cfg.showCompletionNotification && !cfg.isSummaryOnly) {
          post(ctx, statusNotificationIdFor(key)) { buildCompletionNotification(ctx, cfg, merged) }
        } else {
          cancel(ctx, statusNotificationIdFor(key))
        }
      }
      TransferNotificationState.FAILED,
      TransferNotificationState.STOPPED -> {
        cancel(ctx, notificationIdFor(key))
        cancel(ctx, statusNotificationIdFor(key))
      }
    }

    if (cfg.groupingEnabled) {
      val groupId = groupIdFor(cfg, merged)
      val previousGroupId = previous?.let { groupIdFor(cfg, it) }
      if (previousGroupId != null && previousGroupId != groupId) {
        refreshSummary(ctx, cfg, previousGroupId, jobHostsSummary = false)
      }
      if (groupId != null) {
        refreshSummary(ctx, cfg, groupId, jobHostsSummary = hostedByJob && merged.isRunning)
      }
    }
    return updateJob
  }

  /**
   * Whether this provider posts its own completion notification for [key]. When it does, the Live
   * Update (#75) ends without a final notification of its own.
   */
  @Suppress("UNUSED_PARAMETER")
  fun showsCompletionNotification(key: TransferKey): Boolean {
    val cfg = config
    return cfg.showNotificationsEnabled && cfg.showCompletionNotification && !cfg.isSummaryOnly
  }

  /** Removes this provider's notifications for [key] while its Live Update is promoted. */
  private fun standDownForLiveUpdate(context: Context, cfg: TransferNotificationConfig, key: TransferKey) {
    val previous = synchronized(lock) { tracked.remove(key) }
    cancel(context, notificationIdFor(key))
    cancel(context, statusNotificationIdFor(key))
    previous?.let { groupIdFor(cfg, it) }?.let { refreshSummary(context, cfg, it, jobHostsSummary = false) }
  }

  fun cancelTransferNotification(context: Context, key: TransferKey) {
    cancel(context.applicationContext, notificationIdFor(key))
  }

  // MARK: - Grouping

  private fun groupIdFor(cfg: TransferNotificationConfig, snapshot: TransferNotificationSnapshot): String? {
    if (!cfg.groupingEnabled) return null
    return snapshot.groupId?.takeIf { it.isNotBlank() } ?: DEFAULT_GROUP_ID
  }

  /** Must hold [lock]. In `summaryOnly` mode only running transfers count, since only they have a job notification. */
  private fun membersOf(cfg: TransferNotificationConfig, groupId: String): List<TransferNotificationSnapshot> =
    tracked.values.filter { groupIdFor(cfg, it) == groupId && (!cfg.isSummaryOnly || it.isRunning) }

  private fun refreshSummary(
    context: Context,
    cfg: TransferNotificationConfig,
    groupId: String,
    jobHostsSummary: Boolean,
  ) {
    val id = summaryNotificationIdFor(groupId)
    // Runs under [lock], posting included: two transfers of a group update on their own threads,
    // and posting outside the lock could let an older member count overwrite a newer one.
    synchronized(lock) {
      val members = membersOf(cfg, groupId)
      if (members.isEmpty()) {
        postedSummaries.remove(groupId)
        cancel(context, id)
        return
      }
      // In summaryOnly mode on Android 14+, the hosting job posts the summary with setNotification.
      if (cfg.isSummaryOnly && jobHostsSummary) return

      val signature = summarySignature(cfg, groupId, members)
      val render =
        if (cfg.isSummaryOnly) {
          shouldRenderLocked(id, signature, aggregatePercent(members) ?: -1)
        } else if (postedSummaries[groupId] != signature) {
          // The individual-mode summary has no progress bar: repost only when its text changes.
          postedSummaries[groupId] = signature
          true
        } else {
          false
        }
      if (render) {
        post(context, id) { buildSummaryNotification(context, cfg, groupId, members) }
      }
    }
  }

  private fun buildSummaryNotification(
    context: Context,
    cfg: TransferNotificationConfig,
    groupId: String,
    members: List<TransferNotificationSnapshot>,
  ): Notification {
    ensureChannels(context)
    val count = members.size
    val title = summaryTitle(cfg, members)
    val text = cfg.groupText.format(count)
    val allUploads = members.isNotEmpty() && members.all { it.key.kind == TransferKind.UPLOAD }
    val builder =
      NotificationCompat.Builder(context, PROGRESS_CHANNEL_ID)
        .setSmallIcon(smallIconFor(if (allUploads) TransferKind.UPLOAD else TransferKind.DOWNLOAD))
        .setContentTitle(title)
        .setContentText(text)
        .setPriority(NotificationCompat.PRIORITY_DEFAULT)
        .setCategory(NotificationCompat.CATEGORY_PROGRESS)
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        .setOnlyAlertOnce(true)
        .setShowWhen(false)
    launchAppIntent(context)?.let(builder::setContentIntent)

    if (cfg.isSummaryOnly) {
      val running = members.any { it.isRunning }
      builder.setOngoing(running)
      val percent = aggregatePercent(members)
      if (percent != null) builder.setProgress(100, percent, false) else if (running) builder.setProgress(0, 0, true)
    } else {
      builder
        .setGroup(GROUP_KEY_PREFIX + groupId)
        .setGroupSummary(true)
        .setGroupAlertBehavior(NotificationCompat.GROUP_ALERT_CHILDREN)
        .setStyle(NotificationCompat.InboxStyle().setSummaryText(text))
    }
    return builder.build()
  }

  private fun summaryTitle(cfg: TransferNotificationConfig, members: List<TransferNotificationSnapshot>): String =
    members.lastOrNull { !it.groupName.isNullOrBlank() }?.groupName ?: cfg.groupTitle.format(members.size)

  private fun aggregatePercent(members: List<TransferNotificationSnapshot>): Int? {
    if (members.isEmpty() || members.any { it.bytesTotal <= 0L }) return null
    val total = members.sumOf { it.bytesTotal }
    val done = members.sumOf { it.bytesTransferred.coerceAtMost(it.bytesTotal) }
    return ((done * 100L) / total).toInt().coerceIn(0, 100)
  }

  private fun summarySignature(
    cfg: TransferNotificationConfig,
    groupId: String,
    members: List<TransferNotificationSnapshot>,
  ): String = "summary|$groupId|${members.size}|${summaryTitle(cfg, members)}|${cfg.isSummaryOnly}"

  // MARK: - Completion

  private fun buildCompletionNotification(
    context: Context,
    cfg: TransferNotificationConfig,
    snapshot: TransferNotificationSnapshot,
  ): Notification {
    ensureChannels(context)
    val texts = cfg.textsFor(snapshot.key.kind)
    val builder =
      NotificationCompat.Builder(context, PROGRESS_CHANNEL_ID)
        .setSmallIcon(
          if (snapshot.key.kind == TransferKind.UPLOAD) android.R.drawable.stat_sys_upload_done
          else android.R.drawable.stat_sys_download_done
        )
        .setContentTitle(resolveTitle(context, texts, snapshot))
        .setContentText(texts.finished)
        .setPriority(NotificationCompat.PRIORITY_DEFAULT)
        .setCategory(NotificationCompat.CATEGORY_STATUS)
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        .setOnlyAlertOnce(true)
        .setAutoCancel(true)
    val openIntent = snapshot.location?.let { openFileIntent(context, snapshot.key, it) } ?: launchAppIntent(context)
    openIntent?.let(builder::setContentIntent)
    return builder.build()
  }

  /** Opens the finished file through [NitroTransferFileProvider]; `null` if the provider is not declared or the path is outside its roots. */
  private fun openFileIntent(context: Context, key: TransferKey, path: String): PendingIntent? {
    return runCatching {
      val file = File(path)
      val uri = NitroTransferFileProvider.uriForFile(context, file)
      val extension = file.extension.lowercase()
      val mimeType =
        MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension)?.takeIf { extension.isNotEmpty() } ?: "*/*"
      val view =
        Intent(Intent.ACTION_VIEW)
          .setDataAndType(uri, mimeType)
          .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      val chooser = Intent.createChooser(view, null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      PendingIntent.getActivity(
        context,
        statusNotificationIdFor(key),
        chooser,
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
      )
    }.onFailure { err ->
      Log.w(TAG, "Tap-to-open unavailable for $key (declare NitroTransferFileProvider): ${err.message}")
    }.getOrNull()
  }

  // MARK: - Actions

  private fun cancelAction(context: Context, key: TransferKey, label: String): NotificationCompat.Action? {
    if (!isCancelReceiverDeclared(context)) return null
    return runCatching {
      val intent =
        Intent(context, NitroTransferCancelReceiver::class.java)
          .setAction(NitroTransferCancelReceiver.ACTION_CANCEL)
          .putExtra(BackgroundTransferHarness.EXTRA_TRANSFER_ID, key.id)
          .putExtra(BackgroundTransferHarness.EXTRA_TRANSFER_KIND, key.kind.name)
      val pending =
        PendingIntent.getBroadcast(
          context,
          notificationIdFor(key),
          intent,
          PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
      NotificationCompat.Action.Builder(android.R.drawable.ic_menu_close_clear_cancel, label, pending).build()
    }.getOrNull()
  }

  private fun isCancelReceiverDeclared(context: Context): Boolean {
    receiverDeclared?.let { return it }
    val declared =
      runCatching {
        val component = ComponentName(context, NitroTransferCancelReceiver::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          context.packageManager.getReceiverInfo(component, PackageManager.ComponentInfoFlags.of(0))
        } else {
          @Suppress("DEPRECATION")
          context.packageManager.getReceiverInfo(component, 0)
        }
        true
      }.getOrDefault(false)
    if (!declared) {
      Log.w(TAG, "showCancelAction needs NitroTransferCancelReceiver in AndroidManifest.xml; skipping the action.")
    }
    receiverDeclared = declared
    return declared
  }

  private fun launchAppIntent(context: Context): PendingIntent? =
    runCatching {
      val launch = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
      launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
      PendingIntent.getActivity(
        context,
        0,
        launch,
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
      )
    }.getOrNull()

  // MARK: - Posting & throttling

  private data class RenderMark(val signature: String, val percent: Int, val atMs: Long)

  private fun transferSignature(snapshot: TransferNotificationSnapshot): String =
    "${snapshot.state}|${snapshot.title}|${snapshot.groupId}|${snapshot.percent == null}"

  private fun shouldRenderJob(cfg: TransferNotificationConfig, snapshot: TransferNotificationSnapshot): Boolean {
    if (!cfg.isSummaryOnly) {
      return shouldRender(notificationIdFor(snapshot.key), transferSignature(snapshot), snapshot.percent ?: -1)
    }
    val groupId = groupIdFor(cfg, snapshot) ?: DEFAULT_GROUP_ID
    return synchronized(lock) {
      val members = membersOf(cfg, groupId)
      shouldRenderLocked(
        summaryNotificationIdFor(groupId),
        summarySignature(cfg, groupId, members),
        aggregatePercent(members) ?: -1,
      )
    }
  }

  private fun shouldRender(id: Int, signature: String, percent: Int): Boolean =
    synchronized(lock) { shouldRenderLocked(id, signature, percent) }

  private fun shouldRenderLocked(id: Int, signature: String, percent: Int): Boolean {
    val now = SystemClock.elapsedRealtime()
    val last = renderMarks[id]
    val render =
      last == null ||
        last.signature != signature ||
        (last.percent != percent && (percent >= 100 || now - last.atMs >= MIN_PROGRESS_UPDATE_MS))
    if (render) renderMarks[id] = RenderMark(signature, percent, now)
    return render
  }

  @SuppressLint("MissingPermission")
  private fun post(context: Context, id: Int, build: () -> Notification) {
    // Android 13+: without POST_NOTIFICATIONS, skip silently; the transfer keeps running.
    if (!hasNotificationPermission(context)) return
    runCatching {
      NotificationManagerCompat.from(context).notify(id, build())
    }.onFailure { err ->
      Log.w(TAG, "Could not post notification $id: ${err.message}")
    }
  }

  private fun cancel(context: Context, id: Int) {
    synchronized(lock) { renderMarks.remove(id) }
    runCatching { NotificationManagerCompat.from(context).cancel(id) }
  }

  private fun resolveTitle(
    context: Context,
    texts: TransferNotificationTexts,
    snapshot: TransferNotificationSnapshot,
  ): String =
    snapshot.title?.takeIf { it.isNotBlank() }
      ?: texts.title?.takeIf { it.isNotBlank() }
      ?: snapshot.fallbackTitle?.takeIf { it.isNotBlank() }
      ?: resolveAppLabel(context)

  private fun smallIconFor(kind: TransferKind?): Int =
    when (kind) {
      TransferKind.UPLOAD -> android.R.drawable.stat_sys_upload
      TransferKind.DOWNLOAD -> android.R.drawable.stat_sys_download
      null -> android.R.drawable.stat_sys_download
    }

  private fun resolveAppLabel(context: Context): String {
    return runCatching {
      val label = context.applicationInfo.loadLabel(context.packageManager).toString()
      label.ifBlank { "Background Transfer" }
    }.getOrDefault("Background Transfer")
  }
}
