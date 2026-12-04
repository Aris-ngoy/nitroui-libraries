package com.margelo.nitro.backgrounddownloader

import android.app.job.JobParameters
import android.app.job.JobService
import android.os.Build
import android.util.Log
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/**
 * Android 14+ (API 34+) User-Initiated Data Transfer (UIDT) [JobService] shared by both background
 * downloads and background uploads (ADR 0002 & ADR 0003).
 *
 * Host apps declare this service with `android:permission="android.permission.BIND_JOB_SERVICE"`.
 */
class NitroTransferJobService : JobService() {
  private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  private val activeJobs = ConcurrentHashMap<Int, Job>()

  override fun onStartJob(params: JobParameters): Boolean {
    TransferRuntimeContext.ensureEnginesRegistered(applicationContext)

    val key =
      BackgroundTransferHarness.parseTransferKey(
        params.extras.getString(BackgroundTransferHarness.EXTRA_TRANSFER_ID),
        params.extras.getString(BackgroundTransferHarness.EXTRA_TRANSFER_KIND),
      ) ?: return false

    val notificationId = TransferNotificationProvider.notificationIdFor(key)

    // Android 14+ UIDT contract: call setNotification() synchronously inside onStartJob even when
    // showNotificationsEnabled is false or POST_NOTIFICATIONS is denied.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      if (params.isUserInitiatedJob || TransferNotificationProvider.showNotificationsEnabled) {
        runCatching {
          val standard = {
            TransferNotificationProvider.buildRequiredHarnessNotification(
              context = applicationContext,
              key = key,
              activeCount = BackgroundTransferHarness.activeTransferCount().coerceAtLeast(1),
            )
          }
          // Live Update (#75): while promoted, the job's notification is the Live Update.
          val liveUpdate =
            TransferLiveUpdate.attachJob(applicationContext, key) { live ->
              setNotification(params, notificationId, live ?: standard(), JobService.JOB_END_NOTIFICATION_POLICY_REMOVE)
            }
          val notification = liveUpdate ?: standard()
          setNotification(
            params,
            notificationId,
            notification,
            JobService.JOB_END_NOTIFICATION_POLICY_REMOVE,
          )
        }.onFailure { err ->
          Log.w(TAG, "setNotification failed for $key: ${err.message}")
        }
      }
    }

    val executor = BackgroundTransferHarness.executorFor(key.kind) ?: return false
    if (executor.getDescriptor(key.id) == null) {
      return false
    }

    lateinit var launched: Job
    launched =
      serviceScope.launch {
        var needsReschedule = false
        try {
          val outcome =
            executor.executeTransfer(
              transferId = key.id,
              isHarnessCancelled = { BackgroundTransferHarness.wasExplicitlyCancelled(key) },
              onNotificationSnapshot = { snapshot ->
                if (
                  TransferNotificationProvider.showNotificationsEnabled &&
                    !TransferLiveUpdate.hostsJobNotification(key)
                ) {
                  if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                    runCatching {
                      val updated =
                        TransferNotificationProvider.buildTransferNotification(applicationContext, snapshot)
                      setNotification(
                        params,
                        notificationId,
                        updated,
                        JobService.JOB_END_NOTIFICATION_POLICY_REMOVE,
                      )
                    }
                  } else {
                    TransferNotificationProvider.notifyTransferUpdate(applicationContext, snapshot)
                  }
                }
              },
            )
          needsReschedule =
            outcome == TransferRunOutcome.RESCHEDULE && !BackgroundTransferHarness.wasExplicitlyCancelled(key)
        } catch (t: Throwable) {
          Log.w(TAG, "Transfer coroutine terminated unexpectedly for $key: ${t.message}")
        } finally {
          TransferLiveUpdate.detachJob(key)
          activeJobs.remove(params.jobId, launched)
          BackgroundTransferHarness.markFinished(key, launched)
          jobFinished(params, needsReschedule)
        }
      }

    activeJobs[params.jobId] = launched
    BackgroundTransferHarness.markRunning(key, launched)
    return true
  }

  override fun onStopJob(params: JobParameters): Boolean {
    val key =
      BackgroundTransferHarness.parseTransferKey(
        params.extras.getString(BackgroundTransferHarness.EXTRA_TRANSFER_ID),
        params.extras.getString(BackgroundTransferHarness.EXTRA_TRANSFER_KIND),
      )

    activeJobs.remove(params.jobId)?.cancel()

    if (key == null) return false
    if (BackgroundTransferHarness.wasExplicitlyCancelled(key)) {
      return false
    }

    val executor = BackgroundTransferHarness.executorFor(key.kind) ?: return false
    val stillRunnable = executor.getDescriptor(key.id) != null
    executor.onHarnessInterrupted(key.id, willReschedule = stillRunnable)
    return stillRunnable
  }

  override fun onDestroy() {
    serviceScope.cancel()
    super.onDestroy()
  }

  companion object {
    private const val TAG = "NitroTransferJobService"
  }
}
