package com.margelo.nitro.app.notificationpermission

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import com.margelo.nitro.core.Promise
import com.margelo.nitro.renderer.AndroidHost

class HybridNotificationPermission : HybridNotificationPermissionSpec() {
  companion object : HybridNotificationPermissionSpec.Companion {
    private const val PREFS = "app.notificationpermission"

    // Android can't tell "never asked" from "denied", so the module remembers that it asked.
    private const val KEY_ASKED = "asked"
    private val mainHandler = Handler(Looper.getMainLooper())
    private var nextRequestKey = 0

    private val context: Context
      get() = AndroidHost.context.applicationContext

    override fun status(): NotificationPermissionStatus {
      val context = context
      // Below Android 13 POST_NOTIFICATIONS is granted at install, so there is nothing to ask for.
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return NotificationPermissionStatus.NOTREQUIRED
      val granted =
        ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
          PackageManager.PERMISSION_GRANTED
      return when {
        granted -> NotificationPermissionStatus.GRANTED
        prefs(context).getBoolean(KEY_ASKED, false) -> NotificationPermissionStatus.DENIED
        else -> NotificationPermissionStatus.UNDETERMINED
      }
    }

    override fun request(): Promise<NotificationPermissionStatus> {
      val promise = Promise<NotificationPermissionStatus>()
      mainHandler.post {
        val current = status()
        val activity = runCatching { AndroidHost.activity }.getOrNull()
        if (
          Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            current == NotificationPermissionStatus.GRANTED ||
            activity == null
        ) {
          promise.resolve(current)
          return@post
        }
        prefs(activity).edit().putBoolean(KEY_ASKED, true).apply()
        // The registry routes the result without MainActivity overriding onRequestPermissionsResult.
        var launcher: ActivityResultLauncher<String>? = null
        launcher =
          activity.activityResultRegistry.register(
            "app.notificationpermission.request.${nextRequestKey++}",
            ActivityResultContracts.RequestPermission(),
          ) {
            launcher?.unregister()
            promise.resolve(status())
          }
        launcher.launch(Manifest.permission.POST_NOTIFICATIONS)
      }
      return promise
    }

    override fun openSettings(): Promise<NotificationPermissionStatus> {
      val promise = Promise<NotificationPermissionStatus>()
      mainHandler.post {
        val activity = runCatching { AndroidHost.activity }.getOrNull()
        if (activity == null) {
          promise.resolve(status())
          return@post
        }
        // Settings may open in its own task, so wait for the app to come back rather than for an activity result.
        resolveOnReturn(activity, promise)
        val opened =
          start(activity, notificationSettingsIntent(activity)) ||
            start(
              activity,
              Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", activity.packageName, null)),
            )
        if (!opened) promise.resolve(status())
      }
      return promise
    }

    private fun notificationSettingsIntent(context: Context): Intent =
      Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)

    private fun start(activity: FragmentActivity, intent: Intent): Boolean =
      try {
        activity.startActivity(intent)
        true
      } catch (_: ActivityNotFoundException) {
        false
      }

    private fun resolveOnReturn(activity: FragmentActivity, promise: Promise<NotificationPermissionStatus>) {
      val lifecycle = activity.lifecycle
      var left = false
      var settled = false
      lifecycle.addObserver(
        object : LifecycleEventObserver {
          override fun onStateChanged(source: androidx.lifecycle.LifecycleOwner, event: Lifecycle.Event) {
            when (event) {
              Lifecycle.Event.ON_PAUSE -> left = true
              // ON_DESTROY: the Activity was recreated while away; report what the status is now.
              Lifecycle.Event.ON_RESUME, Lifecycle.Event.ON_DESTROY -> {
                if (settled || (event == Lifecycle.Event.ON_RESUME && !left)) return
                settled = true
                lifecycle.removeObserver(this)
                promise.resolve(status())
              }
              else -> Unit
            }
          }
        },
      )
    }

    private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
  }
}
