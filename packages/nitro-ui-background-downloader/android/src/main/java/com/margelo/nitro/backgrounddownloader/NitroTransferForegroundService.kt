package com.margelo.nitro.backgrounddownloader

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.util.Log
import androidx.core.app.ServiceCompat
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/**
 * Android 8–13 (API 26–33) `dataSync` foreground [Service] with a partial [PowerManager.WakeLock],
 * shared by both background downloads and background uploads (ADR 0002 & ADR 0003).
 *
 * Host apps declare this service with `android:foregroundServiceType="dataSync"`.
 */
class NitroTransferForegroundService : Service() {
  private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  private val activeJobs = ConcurrentHashMap<TransferKey, Job>()
  private var wakeLock: PowerManager.WakeLock? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    TransferRuntimeContext.ensureEnginesRegistered(applicationContext)
    wakeLock =
      runCatching {
        val powerManager = getSystemService(Context.POWER_SERVICE) as? PowerManager
        powerManager?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, WAKE_LOCK_TAG)?.apply {
          setReferenceCounted(false)
        }
      }.getOrNull()
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    TransferRuntimeContext.ensureEnginesRegistered(applicationContext)

    val keysToLaunch = LinkedHashSet<TransferKey>()
    intent?.let {
      BackgroundTransferHarness.parseTransferKey(
        it.getStringExtra(BackgroundTransferHarness.EXTRA_TRANSFER_ID),
        it.getStringExtra(BackgroundTransferHarness.EXTRA_TRANSFER_KIND),
      )?.let(keysToLaunch::add)
    }
    keysToLaunch.addAll(BackgroundTransferHarness.drainPendingFgsKeys())

    val estimatedActive = (activeJobs.size + keysToLaunch.size).coerceAtLeast(1)
    promoteToForeground(keysToLaunch.firstOrNull(), estimatedActive)

    for (key in keysToLaunch) {
      launchTransferIfRunnable(key)
    }

    stopIfIdle()
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    serviceScope.cancel()
    releaseWakeLock()
    super.onDestroy()
  }

  private fun promoteToForeground(key: TransferKey?, activeCount: Int) {
    val notification =
      TransferNotificationProvider.buildRequiredHarnessNotification(
        context = applicationContext,
        key = key,
        activeCount = activeCount,
      )
    runCatching {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        startForeground(
          TransferNotificationProvider.FGS_NOTIFICATION_ID,
          notification,
          ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC,
        )
      } else {
        startForeground(TransferNotificationProvider.FGS_NOTIFICATION_ID, notification)
      }
    }.onFailure { err ->
      Log.w(TAG, "startForeground failed: ${err.message}")
    }
  }

  private fun launchTransferIfRunnable(key: TransferKey) {
    if (activeJobs[key]?.isActive == true) return
    val executor = BackgroundTransferHarness.executorFor(key.kind) ?: return
    if (executor.getDescriptor(key.id) == null) return

    acquireWakeLock()

    lateinit var launched: Job
    launched =
      serviceScope.launch {
        try {
          executor.executeTransfer(
            transferId = key.id,
            isHarnessCancelled = { BackgroundTransferHarness.wasExplicitlyCancelled(key) },
            onNotificationSnapshot = { snapshot ->
              TransferNotificationProvider.notifyTransferUpdate(applicationContext, snapshot)
            },
          )
        } catch (t: Throwable) {
          Log.w(TAG, "Foreground transfer coroutine terminated unexpectedly for $key: ${t.message}")
        } finally {
          activeJobs.remove(key, launched)
          BackgroundTransferHarness.markFinished(key, launched)
          stopIfIdle()
        }
      }

    activeJobs[key] = launched
    BackgroundTransferHarness.markRunning(key, launched)
  }

  private fun stopIfIdle() {
    if (activeJobs.isEmpty() && !BackgroundTransferHarness.hasPendingFgsKeys()) {
      releaseWakeLock()
      runCatching {
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
      }
      stopSelf()
    }
  }

  private fun acquireWakeLock() {
    runCatching {
      wakeLock?.acquire(WAKE_LOCK_TIMEOUT_MS)
    }.onFailure { err ->
      Log.w(TAG, "Could not acquire transfer wake lock: ${err.message}")
    }
  }

  private fun releaseWakeLock() {
    runCatching {
      val lock = wakeLock
      if (lock != null && lock.isHeld) {
        lock.release()
      }
    }
  }

  companion object {
    private const val TAG = "NitroTransferFGS"
    private const val WAKE_LOCK_TAG = "NitroBackgroundDownloader:TransferWakeLock"
    private const val WAKE_LOCK_TIMEOUT_MS = 10L * 60L * 1000L
  }
}
