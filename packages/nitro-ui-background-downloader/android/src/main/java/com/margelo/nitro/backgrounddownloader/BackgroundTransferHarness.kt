package com.margelo.nitro.backgrounddownloader

import android.app.job.JobInfo
import android.app.job.JobScheduler
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.os.Build
import android.os.PersistableBundle
import android.util.Log
import androidx.core.content.ContextCompat
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

/** Transfer-agnostic work metadata passed to [BackgroundTransferHarness]. */
internal data class TransferWorkDescriptor(
  val key: TransferKey,
  val estimatedDownloadBytes: Long = DEFAULT_ESTIMATED_BYTES,
  val estimatedUploadBytes: Long = 0L,
  val isAllowedOverMetered: Boolean = true,
  val isAllowedOverRoaming: Boolean = true,
  val priority: DownloadPriority = DownloadPriority.NORMAL,
  /** First notification shown when the transfer's job starts (title, group, last known bytes). */
  val notification: TransferNotificationSnapshot? = null,
) {
  companion object {
    const val DEFAULT_ESTIMATED_BYTES = 1024L * 1024L
  }
}

/** Terminal or suspension result reported by a [TransferWorkExecutor]. */
internal enum class TransferRunOutcome {
  COMPLETED,
  PAUSED_USER,
  PAUSED_NETWORK,
  STOPPED,
  FAILED,
  RESCHEDULE,
}

/**
 * Contract implemented by each transfer engine (downloads now; uploads in #68/#69) so both run on
 * the shared UIDT / Foreground Service harness (ADR 0003).
 */
internal interface TransferWorkExecutor {
  /** Returns a runnable descriptor if the transfer should currently execute, or `null` otherwise. */
  fun getDescriptor(transferId: String): TransferWorkDescriptor?

  /**
   * Runs the transfer on a background coroutine until completion, failure, pause, stop, or harness
   * cancellation.
   */
  suspend fun executeTransfer(
    transferId: String,
    isHarnessCancelled: () -> Boolean,
    onNotificationSnapshot: (TransferNotificationSnapshot) -> Unit,
  ): TransferRunOutcome

  /** Invoked when the OS interrupts a job/service (e.g. `onStopJob`) without explicit app cancel. */
  fun onHarnessInterrupted(transferId: String, willReschedule: Boolean)

  /**
   * Invoked by [NitroTransferCancelReceiver] when the user taps a notification's cancel action:
   * **stop** the transfer and emit `error` with `errorCode = -1`.
   */
  fun stopFromNotification(transferId: String) {}
}

/**
 * Transfer-agnostic dual execution harness (ADR 0002 & ADR 0003):
 * - Android 14+ (API 34+): User-Initiated Data Transfer (UIDT) [NitroTransferJobService].
 * - Android 8–13 (API 26–33): `dataSync` foreground [NitroTransferForegroundService] with wake lock.
 * - Falls back cleanly if a host manifest omits the services or if OS background start restrictions
 *   reject a transition, so transfers never crash.
 */
internal object BackgroundTransferHarness {
  private const val TAG = "NitroTransferHarness"
  private const val JOB_NAMESPACE = "nitro_bg_transfers"
  private const val JOB_ID_BASE = 0x100000

  const val EXTRA_TRANSFER_ID = "nitro.transfer.id"
  const val EXTRA_TRANSFER_KIND = "nitro.transfer.kind"

  private val fallbackScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

  private val executors = ConcurrentHashMap<TransferKind, TransferWorkExecutor>()
  private val runningJobs = ConcurrentHashMap<TransferKey, Job>()
  private val pendingFgsKeys = ConcurrentHashMap.newKeySet<TransferKey>()
  private val cancelledKeys = ConcurrentHashMap.newKeySet<TransferKey>()

  fun registerExecutor(kind: TransferKind, executor: TransferWorkExecutor) {
    executors[kind] = executor
  }

  fun executorFor(kind: TransferKind): TransferWorkExecutor? = executors[kind]

  fun jobIdFor(key: TransferKey): Int {
    val positiveHash = key.storageKey().hashCode() and 0x0FFFFFFF
    return JOB_ID_BASE + (positiveHash % 100_000_000)
  }

  fun activeTransferCount(): Int = runningJobs.size.coerceAtLeast(pendingFgsKeys.size)

  fun scheduleTransfer(context: Context, descriptor: TransferWorkDescriptor) {
    val appCtx = context.applicationContext
    TransferRuntimeContext.initialize(appCtx)
    cancelledKeys.remove(descriptor.key)

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      if (scheduleUidtJob(appCtx, descriptor)) {
        return
      }
      Log.w(TAG, "UIDT JobScheduler unavailable for ${descriptor.key}; falling back to FGS/direct execution.")
    }

    if (startForegroundServiceTransfer(appCtx, descriptor.key)) {
      return
    }

    Log.w(TAG, "Foreground service unavailable for ${descriptor.key}; executing on fallback IO coroutine.")
    launchFallbackCoroutine(appCtx, descriptor.key)
  }

  fun cancelTransfer(context: Context, key: TransferKey) {
    val appCtx = context.applicationContext
    cancelledKeys.add(key)
    pendingFgsKeys.remove(key)
    runningJobs.remove(key)?.cancel()

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      runCatching {
        jobSchedulerFor(appCtx)?.cancel(jobIdFor(key))
      }
    }

    TransferNotificationProvider.cancelTransferNotification(appCtx, key)
  }

  fun isTransferActiveOrScheduled(context: Context, key: TransferKey): Boolean {
    if (runningJobs[key]?.isActive == true) return true
    if (pendingFgsKeys.contains(key)) return true
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      val pending = runCatching { jobSchedulerFor(context.applicationContext)?.getPendingJob(jobIdFor(key)) }.getOrNull()
      if (pending != null) return true
    }
    return false
  }

  fun markRunning(key: TransferKey, job: Job) {
    pendingFgsKeys.remove(key)
    runningJobs[key] = job
  }

  fun markFinished(key: TransferKey, job: Job) {
    runningJobs.remove(key, job)
    pendingFgsKeys.remove(key)
  }

  fun wasExplicitlyCancelled(key: TransferKey): Boolean = cancelledKeys.contains(key)

  fun drainPendingFgsKeys(): List<TransferKey> {
    val drained = ArrayList<TransferKey>()
    val iterator = pendingFgsKeys.iterator()
    while (iterator.hasNext()) {
      val key = iterator.next()
      iterator.remove()
      drained.add(key)
    }
    return drained
  }

  fun hasPendingFgsKeys(): Boolean = pendingFgsKeys.isNotEmpty()

  fun parseTransferKey(id: String?, kindName: String?): TransferKey? {
    if (id.isNullOrBlank() || kindName.isNullOrBlank()) return null
    val kind = runCatching { TransferKind.valueOf(kindName) }.getOrNull() ?: return null
    return TransferKey(kind = kind, id = id)
  }

  private fun scheduleUidtJob(context: Context, descriptor: TransferWorkDescriptor): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) return false
    if (!isServiceDeclared(context, NitroTransferJobService::class.java)) return false

    val scheduler = jobSchedulerFor(context) ?: return false
    val extras =
      PersistableBundle().apply {
        putString(EXTRA_TRANSFER_ID, descriptor.key.id)
        putString(EXTRA_TRANSFER_KIND, descriptor.key.kind.name)
      }

    val component = ComponentName(context, NitroTransferJobService::class.java)
    val networkRequest = buildNetworkRequest(descriptor)
    val estDownload =
      if (descriptor.key.kind == TransferKind.DOWNLOAD) {
        if (descriptor.estimatedDownloadBytes > 0L) descriptor.estimatedDownloadBytes
        else TransferWorkDescriptor.DEFAULT_ESTIMATED_BYTES
      } else {
        descriptor.estimatedDownloadBytes.coerceAtLeast(0L)
      }
    val estUpload =
      if (descriptor.key.kind == TransferKind.UPLOAD) {
        if (descriptor.estimatedUploadBytes > 0L) descriptor.estimatedUploadBytes
        else TransferWorkDescriptor.DEFAULT_ESTIMATED_BYTES
      } else {
        descriptor.estimatedUploadBytes.coerceAtLeast(0L)
      }

    // First attempt User-Initiated Data Transfer (UIDT) when permitted.
    if (scheduler.canRunUserInitiatedJobs()) {
      val uidtResult =
        runCatching {
          val jobInfo =
            JobInfo.Builder(jobIdFor(descriptor.key), component)
              .setUserInitiated(true)
              .setRequiredNetwork(networkRequest)
              .setEstimatedNetworkBytes(estDownload, estUpload)
              .setExtras(extras)
              .build()
          scheduler.schedule(jobInfo)
        }.getOrElse { err ->
          Log.w(TAG, "Failed to schedule UIDT job for ${descriptor.key}: ${err.message}")
          JobScheduler.RESULT_FAILURE
        }

      if (uidtResult == JobScheduler.RESULT_SUCCESS) {
        return true
      }
    }

    // Fallback on API 34+ when UIDT scheduling is temporarily disallowed (e.g. background auto-resume):
    // schedule a standard network-constrained job on the same JobService.
    val standardResult =
      runCatching {
        val jobInfo =
          JobInfo.Builder(jobIdFor(descriptor.key), component)
            .setRequiredNetwork(networkRequest)
            .setEstimatedNetworkBytes(estDownload, estUpload)
            .setExtras(extras)
            .build()
        scheduler.schedule(jobInfo)
      }.getOrElse { err ->
        Log.w(TAG, "Failed to schedule standard JobService job for ${descriptor.key}: ${err.message}")
        JobScheduler.RESULT_FAILURE
      }

    return standardResult == JobScheduler.RESULT_SUCCESS
  }

  private fun startForegroundServiceTransfer(context: Context, key: TransferKey): Boolean {
    if (!isServiceDeclared(context, NitroTransferForegroundService::class.java)) return false
    pendingFgsKeys.add(key)
    val intent =
      Intent(context, NitroTransferForegroundService::class.java).apply {
        putExtra(EXTRA_TRANSFER_ID, key.id)
        putExtra(EXTRA_TRANSFER_KIND, key.kind.name)
      }
    val started =
      runCatching {
        ContextCompat.startForegroundService(context, intent)
        true
      }.getOrElse { err ->
        Log.w(TAG, "Could not start NitroTransferForegroundService for $key: ${err.message}")
        false
      }
    if (!started) {
      pendingFgsKeys.remove(key)
    }
    return started
  }

  private fun launchFallbackCoroutine(context: Context, key: TransferKey) {
    val executor = executors[key.kind] ?: return
    lateinit var launched: Job
    launched =
      fallbackScope.launch {
        try {
          executor.executeTransfer(
            transferId = key.id,
            isHarnessCancelled = { wasExplicitlyCancelled(key) },
            onNotificationSnapshot = { snapshot ->
              TransferNotificationProvider.notifyTransferUpdate(context, snapshot)
            },
          )
        } finally {
          markFinished(key, launched)
        }
      }
    markRunning(key, launched)
  }

  private fun buildNetworkRequest(descriptor: TransferWorkDescriptor): NetworkRequest {
    val builder =
      NetworkRequest.Builder()
        .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    if (!descriptor.isAllowedOverMetered) {
      builder.addCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)
    }
    if (!descriptor.isAllowedOverRoaming && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      builder.addCapability(NetworkCapabilities.NET_CAPABILITY_NOT_ROAMING)
    }
    return builder.build()
  }

  private fun jobSchedulerFor(context: Context): JobScheduler? {
    val base = context.getSystemService(Context.JOB_SCHEDULER_SERVICE) as? JobScheduler ?: return null
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      base.forNamespace(JOB_NAMESPACE)
    } else {
      base
    }
  }

  private fun isServiceDeclared(context: Context, serviceClass: Class<*>): Boolean {
    return runCatching {
      val component = ComponentName(context, serviceClass)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        context.packageManager.getServiceInfo(component, PackageManager.ComponentInfoFlags.of(0))
      } else {
        @Suppress("DEPRECATION")
        context.packageManager.getServiceInfo(component, 0)
      }
      true
    }.getOrDefault(false)
  }
}
