package com.margelo.nitro.backgrounddownloader

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Build
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.atomic.AtomicBoolean

/** Snapshot of active Android network characteristics relevant to metered/roaming gating. */
internal data class NetworkPolicySnapshot(
  val isConnected: Boolean,
  val isMetered: Boolean,
  val isRoaming: Boolean,
) {
  /**
   * Returns `true` when an active transfer violates its metered or roaming policy on the current
   * network. With no network at all every transfer waits for one, like `DownloadManager` (#78).
   */
  fun violatesPolicy(isAllowedOverMetered: Boolean, isAllowedOverRoaming: Boolean): Boolean {
    if (!isConnected) return true
    if (!isAllowedOverMetered && isMetered) return true
    if (!isAllowedOverRoaming && isRoaming) return true
    return false
  }

  /** Returns `true` when a network-policy-paused transfer is eligible to resume automatically. */
  fun allowsResume(isAllowedOverMetered: Boolean, isAllowedOverRoaming: Boolean): Boolean {
    if (!isConnected) return false
    if (!isAllowedOverMetered && isMetered) return false
    if (!isAllowedOverRoaming && isRoaming) return false
    return true
  }
}

/**
 * Shared [ConnectivityManager] monitor notifying transfer engines when the default network's
 * metered or roaming capabilities change.
 */
internal object TransferNetworkMonitor {
  private val registered = AtomicBoolean(false)
  private val listeners = CopyOnWriteArraySet<(NetworkPolicySnapshot) -> Unit>()
  @Volatile private var lastSnapshot: NetworkPolicySnapshot? = null

  fun addListener(context: Context, listener: (NetworkPolicySnapshot) -> Unit) {
    listeners.add(listener)
    ensureRegistered(context)
  }

  fun ensureRegistered(context: Context) {
    if (!registered.compareAndSet(false, true)) return
    val appCtx = context.applicationContext
    val cm = appCtx.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
    if (cm == null) {
      registered.set(false)
      return
    }

    val callback =
      object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
          dispatch(readSnapshot(cm, network, cm.getNetworkCapabilities(network)))
        }

        override fun onCapabilitiesChanged(network: Network, networkCapabilities: NetworkCapabilities) {
          dispatch(readSnapshot(cm, network, networkCapabilities))
        }

        override fun onLost(network: Network) {
          // Re-query the active default network (Wi-Fi loss may immediately fall back to cellular or none).
          // Right after the loss activeNetwork can still name the lost network: that means none (#78).
          val active = runCatching { cm.activeNetwork }.getOrNull()
          if (active == null || active == network) {
            dispatch(NetworkPolicySnapshot(isConnected = false, isMetered = false, isRoaming = false))
          } else {
            dispatch(currentSnapshot(appCtx))
          }
        }
      }

    val ok =
      runCatching {
        cm.registerDefaultNetworkCallback(callback)
        true
      }.getOrDefault(false)

    if (!ok) {
      registered.set(false)
    }
  }

  fun currentSnapshot(context: Context): NetworkPolicySnapshot {
    return runCatching {
      val cm =
        context.applicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
          ?: return NetworkPolicySnapshot(isConnected = true, isMetered = false, isRoaming = false)
      val activeNetwork = cm.activeNetwork
        ?: return NetworkPolicySnapshot(isConnected = false, isMetered = false, isRoaming = false)
      val caps = cm.getNetworkCapabilities(activeNetwork)
        ?: return NetworkPolicySnapshot(isConnected = false, isMetered = false, isRoaming = false)
      readSnapshot(cm, activeNetwork, caps)
    }.getOrElse {
      // Fail open if ACCESS_NETWORK_STATE was omitted in a host manifest so transfers never crash.
      NetworkPolicySnapshot(isConnected = true, isMetered = false, isRoaming = false)
    }
  }

  /** The default network's handle, or `null` with none: a run compares it to tell that its network went away. */
  fun activeNetworkHandle(context: Context): Long? =
    runCatching {
      (context.applicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager)
        ?.activeNetwork
        ?.networkHandle
    }.getOrNull()

  private fun readSnapshot(
    cm: ConnectivityManager,
    @Suppress("UNUSED_PARAMETER") network: Network,
    caps: NetworkCapabilities?,
  ): NetworkPolicySnapshot {
    if (caps == null) {
      return NetworkPolicySnapshot(isConnected = false, isMetered = false, isRoaming = false)
    }
    val hasInternet = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    val isMetered = !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)
    val isRoaming =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_ROAMING)
      } else {
        @Suppress("DEPRECATION")
        runCatching { cm.activeNetworkInfo?.isRoaming == true }.getOrDefault(false)
      }
    return NetworkPolicySnapshot(
      isConnected = hasInternet,
      isMetered = isMetered,
      isRoaming = isRoaming,
    )
  }

  private fun dispatch(snapshot: NetworkPolicySnapshot) {
    val previous = lastSnapshot
    if (previous == snapshot) return
    lastSnapshot = snapshot
    for (listener in listeners) {
      runCatching { listener(snapshot) }
    }
  }
}
