package com.margelo.nitro.backgrounddownloader

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

/**
 * Handles the cancel action of a transfer notification (`showCancelAction: true`): **stops** the
 * transfer, removing its partial data, and the engine emits `error` with `errorCode = -1`.
 *
 * Host apps declare it, not exported:
 *
 * ```xml
 * <receiver
 *   android:name="com.margelo.nitro.backgrounddownloader.NitroTransferCancelReceiver"
 *   android:exported="false" />
 * ```
 */
class NitroTransferCancelReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != ACTION_CANCEL) return
    val key =
      BackgroundTransferHarness.parseTransferKey(
        intent.getStringExtra(BackgroundTransferHarness.EXTRA_TRANSFER_ID),
        intent.getStringExtra(BackgroundTransferHarness.EXTRA_TRANSFER_KIND),
      ) ?: return

    val appContext = context.applicationContext
    // Hide the notification at once; stopping the transfer runs off the main thread.
    TransferNotificationProvider.cancelTransferNotification(appContext, key)
    val pending = goAsync()
    scope.launch {
      try {
        TransferRuntimeContext.ensureEnginesRegistered(appContext)
        val executor = BackgroundTransferHarness.executorFor(key.kind)
        if (executor == null) {
          Log.w(TAG, "No engine registered for $key; ignoring cancel action.")
        } else {
          executor.stopFromNotification(key.id)
        }
      } catch (t: Throwable) {
        Log.w(TAG, "Cancel action failed for $key: ${t.message}")
      } finally {
        pending.finish()
      }
    }
  }

  companion object {
    private const val TAG = "NitroTransferCancel"
    const val ACTION_CANCEL = "com.margelo.nitro.backgrounddownloader.action.CANCEL_TRANSFER"
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  }
}
