package com.margelo.nitro.backgrounddownloader

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat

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
  val title: String?,
  val bytesTransferred: Long,
  val bytesTotal: Long,
  val state: TransferNotificationState,
  val groupId: String? = null,
  val groupName: String? = null,
)

/**
 * Notification provider seam for both UIDT (`JobService.setNotification`) and Foreground Service
 * (`Service.startForeground`) transfers.
 *
 * When [showNotificationsEnabled] is `false` (default), always supplies the minimal silent
 * notification required by Android 14+ UIDT and API 26–33 foreground services without cluttering
 * the shade or crashing when `POST_NOTIFICATIONS` is denied on Android 13+.
 *
 * Future notification features (#67: custom texts, grouping, cancel action, tap-to-open completion)
 * plug directly into this provider without modifying the execution harness.
 */
internal object TransferNotificationProvider {
  const val FGS_NOTIFICATION_ID = 0x4E424401

  private const val SILENT_CHANNEL_ID = "nitro_bg_transfer_silent"
  private const val SILENT_CHANNEL_NAME = "Background transfers (silent)"
  private const val PROGRESS_CHANNEL_ID = "nitro_bg_transfer_progress"
  private const val PROGRESS_CHANNEL_NAME = "Background transfers"
  private const val PER_TRANSFER_ID_BASE = 0x4E424410

  @Volatile var showNotificationsEnabled: Boolean = false

  fun notificationIdFor(key: TransferKey): Int {
    val positiveHash = key.storageKey().hashCode() and 0x0FFFFFFF
    return PER_TRANSFER_ID_BASE + (positiveHash % 1_000_000)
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
            NotificationManager.IMPORTANCE_LOW,
          ).apply {
            setShowBadge(false)
            setSound(null, null)
            enableLights(false)
            enableVibration(false)
          }
        manager.createNotificationChannel(progressChannel)
      }
    }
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
    val channelId = if (showNotificationsEnabled) PROGRESS_CHANNEL_ID else SILENT_CHANNEL_ID
    val priority = if (showNotificationsEnabled) NotificationCompat.PRIORITY_LOW else NotificationCompat.PRIORITY_MIN
    val title = resolveAppLabel(context)
    val contentText =
      if (showNotificationsEnabled) {
        if (activeCount > 1) {
          "Transferring $activeCount files"
        } else if (key?.kind == TransferKind.UPLOAD) {
          "Uploading..."
        } else {
          "Downloading..."
        }
      } else {
        "Background transfer in progress"
      }

    return NotificationCompat.Builder(context, channelId)
      .setSmallIcon(smallIconFor(key?.kind))
      .setContentTitle(title)
      .setContentText(contentText)
      .setPriority(priority)
      .setCategory(NotificationCompat.CATEGORY_PROGRESS)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setSilent(true)
      .setShowWhen(false)
      .build()
  }

  fun buildTransferNotification(
    context: Context,
    snapshot: TransferNotificationSnapshot,
  ): Notification {
    if (!showNotificationsEnabled) {
      return buildRequiredHarnessNotification(context, snapshot.key, 1)
    }

    ensureChannels(context)
    val title = snapshot.title?.takeIf { it.isNotBlank() } ?: resolveAppLabel(context)
    val builder =
      NotificationCompat.Builder(context, PROGRESS_CHANNEL_ID)
        .setSmallIcon(smallIconFor(snapshot.key.kind))
        .setContentTitle(title)
        .setPriority(NotificationCompat.PRIORITY_LOW)
        .setCategory(NotificationCompat.CATEGORY_PROGRESS)
        .setOnlyAlertOnce(true)
        .setSilent(true)

    when (snapshot.state) {
      TransferNotificationState.PENDING,
      TransferNotificationState.ACTIVE -> {
        builder.setOngoing(true)
        if (snapshot.bytesTotal > 0L) {
          val percent = ((snapshot.bytesTransferred * 100L) / snapshot.bytesTotal).toInt().coerceIn(0, 100)
          builder.setProgress(100, percent, false)
          builder.setContentText("$percent%")
        } else {
          builder.setProgress(0, 0, true)
          builder.setContentText(if (snapshot.key.kind == TransferKind.UPLOAD) "Uploading..." else "Downloading...")
        }
      }
      TransferNotificationState.PAUSED -> {
        builder.setOngoing(false)
        builder.setProgress(0, 0, false)
        builder.setContentText("Paused")
      }
      TransferNotificationState.DONE -> {
        builder.setOngoing(false)
        builder.setProgress(0, 0, false)
        builder.setContentText("Complete")
      }
      TransferNotificationState.FAILED -> {
        builder.setOngoing(false)
        builder.setProgress(0, 0, false)
        builder.setContentText("Failed")
      }
      TransferNotificationState.STOPPED -> {
        builder.setOngoing(false)
        builder.setProgress(0, 0, false)
        builder.setContentText("Stopped")
      }
    }

    return builder.build()
  }

  fun notifyTransferUpdate(context: Context, snapshot: TransferNotificationSnapshot) {
    if (!showNotificationsEnabled) return
    // Live Update (#75): a promoted notification already shows this transfer.
    if (TransferLiveUpdate.isPromoting(snapshot.key)) return
    if (!hasNotificationPermission(context)) return
    runCatching {
      val notification = buildTransferNotification(context, snapshot)
      NotificationManagerCompat.from(context).notify(notificationIdFor(snapshot.key), notification)
    }
  }

  /**
   * Whether this provider posts its own completion notification for [key]. When it does, the Live
   * Update (#75) ends without a final notification of its own.
   */
  @Suppress("UNUSED_PARAMETER")
  fun showsCompletionNotification(key: TransferKey): Boolean = false

  fun cancelTransferNotification(context: Context, key: TransferKey) {
    runCatching {
      NotificationManagerCompat.from(context).cancel(notificationIdFor(key))
    }
  }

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
