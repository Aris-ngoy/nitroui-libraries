package com.margelo.nitro.backgrounddownloader

import android.app.job.JobParameters
import android.app.job.JobService
import android.os.Build
import android.util.Log
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicReference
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

    val executor = BackgroundTransferHarness.executorFor(key.kind) ?: return false
    val descriptor = executor.getDescriptor(key.id) ?: return false
    val initialSnapshot =
      descriptor.notification
        ?: TransferNotificationSnapshot(
          key = key,
          title = null,
          bytesTransferred = 0L,
          bytesTotal = -1L,
          state = TransferNotificationState.PENDING,
        )

    // A UIDT job owns its notification through setNotification(); regular jobs (the fallback when
    // UIDT scheduling is not allowed) post through NotificationManager instead.
    val hostedByJob = Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE && params.isUserInitiatedJob

    // Live Update (#75): while promoted, the job's notification is the Live Update. A promoted job
    // keeps its own id, so a summaryOnly group summary is never replaced by one transfer's Live Update.
    val latestSnapshot = AtomicReference(initialSnapshot)
    var usesTransferId = false
    var notificationId = TransferNotificationProvider.jobNotificationIdFor(initialSnapshot)
    val standard = {
      if (usesTransferId) {
        TransferNotificationProvider.buildTransferNotification(applicationContext, latestSnapshot.get())
      } else {
        TransferNotificationProvider.buildJobNotification(applicationContext, latestSnapshot.get())
      }
    }
    val liveUpdate =
      if (hostedByJob) {
        TransferLiveUpdate.attachJob(applicationContext, key) { live ->
          setNotification(params, notificationId, live ?: standard(), TransferNotificationProvider.jobEndNotificationPolicy())
        }
      } else {
        null
      }
    if (liveUpdate != null) {
      usesTransferId = true
      notificationId = TransferNotificationProvider.notificationIdFor(key)
    }

    // Android 14+ UIDT contract: call setNotification() synchronously inside onStartJob even when
    // showNotificationsEnabled is false or POST_NOTIFICATIONS is denied.
    TransferNotificationProvider.onSnapshot(applicationContext, initialSnapshot, hostedByJob)
    if (hostedByJob) {
      runCatching {
        setNotification(
          params,
          notificationId,
          liveUpdate ?: standard(),
          TransferNotificationProvider.jobEndNotificationPolicy(),
        )
      }.onFailure { err ->
        Log.w(TAG, "setNotification failed for $key: ${err.message}")
      }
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
                latestSnapshot.set(snapshot)
                val updateJob =
                  TransferNotificationProvider.onSnapshot(applicationContext, snapshot, hostedByJob)
                if (
                  updateJob &&
                    !TransferLiveUpdate.hostsJobNotification(key) &&
                    Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE
                ) {
                  runCatching {
                    setNotification(params, notificationId, standard(), TransferNotificationProvider.jobEndNotificationPolicy())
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
