package com.margelo.nitro.backgrounddownloader

import android.content.Context
import android.os.SystemClock
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callAndForget
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

private enum class PauseReason {
  USER,
  NETWORK_POLICY,
  SYSTEM,
}

private enum class StopReason {
  PAUSE,
  NETWORK_POLICY,
  STOP,
}

private data class PersistedDownloadRecord(
  val id: String,
  val url: String,
  val destination: String,
  var headers: Map<String, String>,
  var metadata: String?,
  var allowsCellularAccess: Boolean,
  var isAllowedOverMetered: Boolean,
  var isAllowedOverRoaming: Boolean,
  var priority: DownloadPriority,
  var maxRedirects: Int? = null,
  var state: DownloadState,
  var bytesDownloaded: Long,
  var bytesTotal: Long,
  var statusCode: Int?,
  var error: String?,
  var hasBegun: Boolean = false,
  var pauseReason: PauseReason? = null,
  val notificationTitle: String? = null,
  val groupId: String? = null,
  val groupName: String? = null,
)

internal object BackgroundDownloaderEngine : TransferWorkExecutor {
  private const val BUFFER_SIZE = 32 * 1024
  private const val CONNECT_TIMEOUT_MS = 30_000
  private const val READ_TIMEOUT_MS = 60_000
  private const val PART_SUFFIX = ".nitrodownload.part"
  private const val NOTIFICATION_CANCEL_ERROR_CODE = -1.0

  private val cleanupScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  private val lock = Any()
  private val loaded = AtomicBoolean(false)
  private val registered = AtomicBoolean(false)

  // Set when the last tasks.json write failed (e.g. ENOSPC); the next engine call retries it.
  @Volatile private var persistPending = false

  private var allowsCellularAccess: Boolean = true
  @Volatile private var progressIntervalMs: Long = 250L
  @Volatile private var progressMinBytes: Long = 0L
  private var maxParallelDownloads: Int = 4
  private var defaultHeaders: Map<String, String> = emptyMap()

  private val records = LinkedHashMap<String, PersistedDownloadRecord>()
  private val activeSlots = LinkedHashMap<String, String>()
  private val queuedIds = ArrayDeque<String>()
  private val runStopReasons = ConcurrentHashMap<String, StopReason>()
  // Runs the OS stopped (`onStopJob`): the socket error from closing their connection is not a failure (#78).
  private val interruptedRuns = ConcurrentHashMap.newKeySet<String>()
  private val activeConnections = ConcurrentHashMap<String, HttpURLConnection>()

  private val beginListeners = ConcurrentHashMap<String, Callback<(DownloadBeginEvent) -> Unit>>()
  private val progressListeners = ConcurrentHashMap<String, Callback<(DownloadProgressEvent) -> Unit>>()
  private val completeListeners = ConcurrentHashMap<String, Callback<(DownloadCompleteEvent) -> Unit>>()
  private val errorListeners = ConcurrentHashMap<String, Callback<(DownloadErrorEvent) -> Unit>>()
  private val stateChangeListeners = ConcurrentHashMap<String, Callback<(DownloadStateChangeEvent) -> Unit>>()
  private val logListeners = ConcurrentHashMap<String, Callback<(NativeLogEvent) -> Unit>>()

  private val appContext: Context
    get() = TransferRuntimeContext.get()

  internal fun ensureRegistered() {
    if (registered.compareAndSet(false, true)) {
      BackgroundTransferHarness.registerExecutor(TransferKind.DOWNLOAD, this)
      TransferNetworkMonitor.addListener(appContext, ::handleNetworkPolicyChanged)
    }
  }

  private fun ensureLoaded() {
    ensureRegistered()
    if (loaded.compareAndSet(false, true)) {
      synchronized(lock) {
        loadPersistedRecordsLocked()
      }
    }
    if (persistPending) {
      synchronized(lock) {
        if (persistPending) savePersistedRecordsLocked()
      }
    }
  }

  fun setConfig(config: NativeDownloaderConfig) {
    ensureLoaded()
    val toSchedule: List<TransferWorkDescriptor>
    synchronized(lock) {
      config.allowsCellularAccess?.let { allowsCellularAccess = it }
      config.progressInterval?.let { interval ->
        if (interval.isFinite() && interval >= 0.0) progressIntervalMs = interval.toLong()
      }
      config.progressMinBytes?.let { minBytes ->
        if (minBytes.isFinite() && minBytes >= 0.0) progressMinBytes = minBytes.toLong()
      }
      TransferNotificationProvider.applyConfig(config)
      config.liveActivityUpdateInterval?.let(TransferLiveUpdate::setUpdateInterval)
      config.headers?.let { defaultHeaders = HashMap(it) }
      toSchedule =
        config.maxParallelDownloads?.let { maxParallel ->
          if (maxParallel.isFinite() && maxParallel >= 1.0) {
            maxParallelDownloads = maxParallel.toInt().coerceAtLeast(1)
            drainQueueLocked()
          } else {
            emptyList()
          }
        } ?: emptyList()
    }
    scheduleDescriptors(toSchedule)
  }

  fun getDirectories(): DownloadDirectories {
    val ctx = appContext
    val documents = ctx.filesDir.absolutePath
    val caches = ctx.cacheDir.absolutePath
    val temporaryDir = File(ctx.cacheDir, "tmp").apply { mkdirs() }
    return DownloadDirectories(
      documents = documents,
      caches = caches,
      temporary = temporaryDir.absolutePath,
    )
  }

  fun startDownload(request: NativeDownloadRequest): NativeDownloadTaskSnapshot {
    ensureLoaded()
    val trimmedUrl = request.url.trim()
    if (!trimmedUrl.startsWith("http://", ignoreCase = true) && !trimmedUrl.startsWith("https://", ignoreCase = true)) {
      throw IllegalArgumentException("Invalid download URL: ${request.url}")
    }
    val destination = normalizeFilePath(request.destination)
    val maxRedirects =
      request.maxRedirects?.let { raw ->
        if (!raw.isFinite() || raw < 0.0 || raw != kotlin.math.floor(raw)) {
          throw IllegalArgumentException("maxRedirects must be a non-negative integer.")
        }
        raw.toInt()
      }
    val ctx = appContext
    val key = TransferKey(TransferKind.DOWNLOAD, request.id)

    var hadPreviousExecution = false
    val networkSnapshot = TransferNetworkMonitor.currentSnapshot(ctx)

    val snapshot: NativeDownloadTaskSnapshot
    val descriptorToSchedule: TransferWorkDescriptor?
    val emittedState: DownloadState

    synchronized(lock) {
      queuedIds.remove(request.id)
      activeSlots.remove(request.id)?.let { previousToken ->
        runStopReasons[previousToken] = StopReason.STOP
        hadPreviousExecution = true
      }

      val resolvedHeaders = LinkedHashMap<String, String>()
      if (request.headers != null) {
        resolvedHeaders.putAll(request.headers)
      } else {
        resolvedHeaders.putAll(defaultHeaders)
      }

      val effectiveCellular = request.allowsCellularAccess ?: allowsCellularAccess
      val allowedOverMetered = request.isAllowedOverMetered ?: effectiveCellular
      val allowedOverRoaming = request.isAllowedOverRoaming ?: effectiveCellular
      val blockedByNetwork = networkSnapshot.violatesPolicy(allowedOverMetered, allowedOverRoaming)

      val initialState = if (blockedByNetwork) DownloadState.PAUSED else DownloadState.PENDING
      val initialPauseReason = if (blockedByNetwork) PauseReason.NETWORK_POLICY else null

      val record =
        PersistedDownloadRecord(
          id = request.id,
          url = trimmedUrl,
          destination = destination,
          headers = resolvedHeaders,
          metadata = request.metadata,
          allowsCellularAccess = effectiveCellular,
          isAllowedOverMetered = allowedOverMetered,
          isAllowedOverRoaming = allowedOverRoaming,
          priority = request.priority ?: DownloadPriority.NORMAL,
          maxRedirects = maxRedirects,
          state = initialState,
          bytesDownloaded = 0L,
          bytesTotal = -1L,
          statusCode = null,
          error = null,
          hasBegun = false,
          pauseReason = initialPauseReason,
          notificationTitle = request.notificationTitle?.trim()?.takeIf { it.isNotEmpty() },
          groupId = request.groupId?.trim()?.takeIf { it.isNotEmpty() },
          groupName = request.groupName?.trim()?.takeIf { it.isNotEmpty() },
        )
      partFileFor(record.destination).delete()
      records[request.id] = record
      savePersistedRecordsLocked()
      snapshot = toSnapshot(record)
      emittedState = initialState
      descriptorToSchedule =
        if (blockedByNetwork) {
          null
        } else {
          enqueueOrCollectScheduleLocked(record)
        }
    }

    if (hadPreviousExecution) {
      disconnectConnectionAsync(request.id)
      BackgroundTransferHarness.cancelTransfer(ctx, key)
    }

    TransferLiveUpdate.register(
      ctx,
      key,
      request.liveActivity?.let { LiveUpdateOptions(it.title, it.progressTemplate, File(destination).name) },
    )
    TransferNetworkMonitor.ensureRegistered(ctx)
    descriptorToSchedule?.let { BackgroundTransferHarness.scheduleTransfer(ctx, it) }
    emitStateChange(request.id, emittedState)
    return snapshot
  }

  fun pauseDownload(id: String) {
    ensureLoaded()
    val ctx = appContext
    val key = TransferKey(TransferKind.DOWNLOAD, id)
    var shouldEmit = false
    val toSchedule: List<TransferWorkDescriptor>

    synchronized(lock) {
      val record = records[id] ?: throw IllegalArgumentException("Download task not found: $id")
      if (record.state == DownloadState.PAUSED && record.pauseReason == PauseReason.USER) {
        return
      }
      queuedIds.remove(id)
      activeSlots.remove(id)?.let { currentToken ->
        runStopReasons[currentToken] = StopReason.PAUSE
      }
      val part = partFileFor(record.destination)
      if (part.exists()) {
        record.bytesDownloaded = part.length()
      }
      val previouslyPaused = record.state == DownloadState.PAUSED
      record.state = DownloadState.PAUSED
      record.pauseReason = PauseReason.USER
      record.error = null
      savePersistedRecordsLocked()
      shouldEmit = !previouslyPaused
      toSchedule = drainQueueLocked()
    }

    disconnectConnectionAsync(id)
    BackgroundTransferHarness.cancelTransfer(ctx, key)
    notifyRecord(id, TransferNotificationState.PAUSED)
    scheduleDescriptors(toSchedule)
    if (shouldEmit) {
      emitStateChange(id, DownloadState.PAUSED)
    }
  }

  fun resumeDownload(id: String) {
    ensureLoaded()
    val ctx = appContext
    val networkSnapshot = TransferNetworkMonitor.currentSnapshot(ctx)
    val descriptorToSchedule: TransferWorkDescriptor?
    var emittedState: DownloadState? = null

    synchronized(lock) {
      val record = records[id] ?: throw IllegalArgumentException("Download task not found: $id")
      if (activeSlots.containsKey(id) || queuedIds.contains(id)) {
        return
      }
      if (networkSnapshot.violatesPolicy(record.isAllowedOverMetered, record.isAllowedOverRoaming)) {
        val stateChanged = record.state != DownloadState.PAUSED
        record.state = DownloadState.PAUSED
        record.pauseReason = PauseReason.NETWORK_POLICY
        record.error = null
        savePersistedRecordsLocked()
        descriptorToSchedule = null
        if (stateChanged) {
          emittedState = DownloadState.PAUSED
        }
      } else {
        record.state = DownloadState.PENDING
        record.pauseReason = null
        record.error = null
        savePersistedRecordsLocked()
        descriptorToSchedule = enqueueOrCollectScheduleLocked(record)
        emittedState = DownloadState.PENDING
      }
    }

    TransferNetworkMonitor.ensureRegistered(ctx)
    descriptorToSchedule?.let { BackgroundTransferHarness.scheduleTransfer(ctx, it) }
    emittedState?.let { emitStateChange(id, it) }
  }

  fun stopDownload(id: String) {
    stopTransfer(id, fromNotification = false)
  }

  /** Cancel action on a download notification: **stop**, then report `error` with `errorCode = -1`. */
  override fun stopFromNotification(transferId: String) {
    stopTransfer(transferId, fromNotification = true)
  }

  private fun stopTransfer(id: String, fromNotification: Boolean) {
    ensureLoaded()
    val ctx = appContext
    val key = TransferKey(TransferKind.DOWNLOAD, id)
    var removed: PersistedDownloadRecord? = null
    val toSchedule: List<TransferWorkDescriptor>

    synchronized(lock) {
      if (fromNotification && !records.containsKey(id)) {
        return
      }
      queuedIds.remove(id)
      activeSlots.remove(id)?.let { currentToken ->
        runStopReasons[currentToken] = StopReason.STOP
      }
      removed = records.remove(id)
      savePersistedRecordsLocked()
      toSchedule = drainQueueLocked()
    }

    disconnectConnectionAsync(id)
    BackgroundTransferHarness.cancelTransfer(ctx, key)
    removed?.let { record ->
      runCatching { partFileFor(record.destination).delete() }
      TransferNotificationProvider.notifyTransferUpdate(
        ctx,
        notificationSnapshot(record, TransferNotificationState.STOPPED),
      )
    }
    scheduleDescriptors(toSchedule)
    emitStateChange(id, DownloadState.STOPPED)
    if (fromNotification) {
      emitError(
        DownloadErrorEvent(
          id = id,
          error = "Download stopped from its notification",
          errorCode = NOTIFICATION_CANCEL_ERROR_CODE,
        )
      )
    }
  }

  fun getDownload(id: String): NativeDownloadTaskSnapshot? {
    ensureLoaded()
    synchronized(lock) {
      return records[id]?.let(::toSnapshot)
    }
  }

  fun getExistingDownloadTasks(): Array<NativeDownloadTaskSnapshot> {
    ensureLoaded()
    val ctx = appContext
    var shouldEnsureNetworkMonitor = false
    val result =
      synchronized(lock) {
        var dirty = false
        for (record in records.values) {
          val key = TransferKey(TransferKind.DOWNLOAD, record.id)
          val hasLiveExecution =
            queuedIds.contains(record.id) || BackgroundTransferHarness.isTransferActiveOrScheduled(ctx, key)
          val part = partFileFor(record.destination)

          if (!hasLiveExecution && (record.state == DownloadState.DOWNLOADING || record.state == DownloadState.PENDING)) {
            activeSlots.remove(record.id)
            record.bytesDownloaded = if (part.exists()) part.length() else record.bytesDownloaded
            record.state = DownloadState.PAUSED
            if (record.pauseReason == null) {
              record.pauseReason = PauseReason.SYSTEM
            }
            dirty = true
          } else if (record.state == DownloadState.PAUSED && part.exists()) {
            val partLen = part.length()
            if (partLen > record.bytesDownloaded) {
              record.bytesDownloaded = partLen
              dirty = true
            }
          }

          if (
            record.state == DownloadState.DOWNLOADING ||
              record.state == DownloadState.PENDING ||
              (record.state == DownloadState.PAUSED && record.pauseReason == PauseReason.NETWORK_POLICY)
          ) {
            shouldEnsureNetworkMonitor = true
          }
        }
        if (dirty) {
          savePersistedRecordsLocked()
        }
        records.values
          .filter { it.state != DownloadState.STOPPED }
          .map(::toSnapshot)
          .toTypedArray()
      }

    if (shouldEnsureNetworkMonitor) {
      TransferNetworkMonitor.ensureRegistered(ctx)
    }
    return result
  }

  fun completeHandler(jobId: String) {
    // No-op on Android (background session completion handlers are iOS-specific).
    @Suppress("UNUSED_EXPRESSION")
    jobId
  }

  // MARK: - Listeners

  fun addBeginListener(listener: Callback<(DownloadBeginEvent) -> Unit>): ListenerSubscription {
    val token = UUID.randomUUID().toString()
    beginListeners[token] = listener
    return ListenerSubscription(Callback.native {
      beginListeners.remove(token)
      Unit
    })
  }

  fun addProgressListener(listener: Callback<(DownloadProgressEvent) -> Unit>): ListenerSubscription {
    val token = UUID.randomUUID().toString()
    progressListeners[token] = listener
    return ListenerSubscription(Callback.native {
      progressListeners.remove(token)
      Unit
    })
  }

  fun addCompleteListener(listener: Callback<(DownloadCompleteEvent) -> Unit>): ListenerSubscription {
    val token = UUID.randomUUID().toString()
    completeListeners[token] = listener
    return ListenerSubscription(Callback.native {
      completeListeners.remove(token)
      Unit
    })
  }

  fun addErrorListener(listener: Callback<(DownloadErrorEvent) -> Unit>): ListenerSubscription {
    val token = UUID.randomUUID().toString()
    errorListeners[token] = listener
    return ListenerSubscription(Callback.native {
      errorListeners.remove(token)
      Unit
    })
  }

  fun addStateChangeListener(listener: Callback<(DownloadStateChangeEvent) -> Unit>): ListenerSubscription {
    val token = UUID.randomUUID().toString()
    stateChangeListeners[token] = listener
    return ListenerSubscription(Callback.native {
      stateChangeListeners.remove(token)
      Unit
    })
  }

  fun addLogListener(listener: Callback<(NativeLogEvent) -> Unit>): ListenerSubscription {
    val token = UUID.randomUUID().toString()
    logListeners[token] = listener
    return ListenerSubscription(Callback.native {
      logListeners.remove(token)
      Unit
    })
  }

  // MARK: - TransferWorkExecutor (Shared UIDT / Foreground Service Seam)

  override fun getDescriptor(transferId: String): TransferWorkDescriptor? {
    ensureLoaded()
    synchronized(lock) {
      val record = records[transferId] ?: return null
      if (record.state != DownloadState.PENDING && record.state != DownloadState.DOWNLOADING) {
        return null
      }
      return buildDescriptorLocked(record)
    }
  }

  override fun onHarnessInterrupted(transferId: String, willReschedule: Boolean) {
    synchronized(lock) { activeSlots[transferId] }?.let(interruptedRuns::add)
    disconnectConnectionAsync(transferId)
    synchronized(lock) {
      val record = records[transferId] ?: return
      val part = partFileFor(record.destination)
      if (part.exists()) {
        record.bytesDownloaded = part.length()
      }
      if (!willReschedule && (record.state == DownloadState.DOWNLOADING || record.state == DownloadState.PENDING)) {
        activeSlots.remove(transferId)
        record.state = DownloadState.PAUSED
        if (record.pauseReason == null) {
          record.pauseReason = PauseReason.SYSTEM
        }
      }
      savePersistedRecordsLocked()
    }
  }

  override suspend fun executeTransfer(
    transferId: String,
    isHarnessCancelled: () -> Boolean,
    onNotificationSnapshot: (TransferNotificationSnapshot) -> Unit,
  ): TransferRunOutcome {
    ensureLoaded()
    val ctx = appContext
    val key = TransferKey(TransferKind.DOWNLOAD, transferId)

    val runToken: String
    val recordCopy =
      synchronized(lock) {
        val current = records[transferId] ?: return TransferRunOutcome.STOPPED
        if (current.state != DownloadState.PENDING && current.state != DownloadState.DOWNLOADING) {
          activeSlots.remove(transferId)
          return when (current.state) {
            DownloadState.DONE -> TransferRunOutcome.COMPLETED
            DownloadState.FAILED -> TransferRunOutcome.FAILED
            DownloadState.STOPPED -> TransferRunOutcome.STOPPED
            DownloadState.PAUSED ->
              if (current.pauseReason == PauseReason.NETWORK_POLICY) {
                TransferRunOutcome.PAUSED_NETWORK
              } else {
                TransferRunOutcome.PAUSED_USER
              }
            else -> TransferRunOutcome.STOPPED
          }
        }
        runToken = activeSlots[transferId] ?: UUID.randomUUID().toString().also { activeSlots[transferId] = it }
        current.copy()
      }

    // Re-check network policy before initiating network I/O.
    val initialNetwork = TransferNetworkMonitor.currentSnapshot(ctx)
    if (initialNetwork.violatesPolicy(recordCopy.isAllowedOverMetered, recordCopy.isAllowedOverRoaming)) {
      val toSchedule = pauseForNetworkPolicy(transferId, runToken)
      scheduleDescriptors(toSchedule)
      return TransferRunOutcome.PAUSED_NETWORK
    }
    interruptedRuns.remove(runToken)
    val startNetwork = TransferNetworkMonitor.activeNetworkHandle(ctx)

    synchronized(lock) {
      records[transferId]?.let {
        it.state = DownloadState.DOWNLOADING
        it.pauseReason = null
        it.error = null
        savePersistedRecordsLocked()
      }
    }

    emitStateChange(transferId, DownloadState.DOWNLOADING)
    onNotificationSnapshot(notificationSnapshot(recordCopy, TransferNotificationState.PENDING))

    val destinationFile = File(recordCopy.destination)
    val partFile = partFileFor(recordCopy.destination)
    destinationFile.parentFile?.mkdirs()

    var connection: HttpURLConnection? = null
    var outcome = TransferRunOutcome.FAILED
    try {
      var resumeOffset = if (partFile.exists()) partFile.length() else 0L
      connection = openConnection(recordCopy, resumeOffset, transferId, runToken, isHarnessCancelled)
      activeConnections[transferId] = connection
      var responseCode = connection.responseCode

      // If server rejects the Range offset (416), restart cleanly from byte 0.
      if (responseCode == HttpURLConnection.HTTP_ENTITY_TOO_LARGE || responseCode == 416) {
        connection.disconnect()
        partFile.delete()
        resumeOffset = 0L
        connection = openConnection(recordCopy, 0L, transferId, runToken, isHarnessCancelled)
        activeConnections[transferId] = connection
        responseCode = connection.responseCode
      }

      if (responseCode !in 200..299) {
        failTask(transferId, "HTTP $responseCode error for download $transferId", responseCode)
        outcome = TransferRunOutcome.FAILED
        return outcome
      }

      val isPartial = responseCode == HttpURLConnection.HTTP_PARTIAL && resumeOffset > 0L
      val append = isPartial
      if (!append) {
        resumeOffset = 0L
      }

      val responseHeaders = extractHeaders(connection)
      val contentLength = connection.contentLengthLong
      val totalBytes = resolveTotalBytes(responseHeaders["content-range"], contentLength, resumeOffset, isPartial)

      var shouldEmitBegin = false
      synchronized(lock) {
        records[transferId]?.let {
          it.statusCode = responseCode
          it.bytesDownloaded = resumeOffset
          it.bytesTotal = totalBytes
          if (!it.hasBegun) {
            it.hasBegun = true
            shouldEmitBegin = true
          }
          savePersistedRecordsLocked()
        }
      }

      onNotificationSnapshot(
        notificationSnapshot(recordCopy, TransferNotificationState.ACTIVE, bytes = resumeOffset, total = totalBytes)
      )

      if (shouldEmitBegin) {
        emitBegin(
          DownloadBeginEvent(
            id = transferId,
            expectedBytes = totalBytes.toDouble(),
            statusCode = responseCode.toDouble(),
            headers = responseHeaders,
          )
        )
      }

      var bytesWritten = resumeOffset
      var hasEmittedProgress = false
      var lastEmitTime = 0L
      var lastEmittedBytes = resumeOffset
      var lastEmittedTotal = totalBytes
      val buffer = ByteArray(BUFFER_SIZE)

      connection.inputStream.use { input ->
        FileOutputStream(partFile, append).use { output ->
          while (true) {
            if (!currentCoroutineContext().isActive || isHarnessCancelled() || runStopReasons.containsKey(runToken)) {
              throw CancellationException("Transfer interrupted: ${runStopReasons[runToken]}")
            }
            val read = input.read(buffer)
            if (read == -1) break
            output.write(buffer, 0, read)
            bytesWritten += read

            val now = SystemClock.elapsedRealtime()
            val interval = progressIntervalMs
            val minBytes = progressMinBytes
            val elapsedOk = !hasEmittedProgress || (now - lastEmitTime) >= interval
            val bytesOk = (bytesWritten - lastEmittedBytes) >= minBytes
            val isFinal = totalBytes > 0L && bytesWritten >= totalBytes

            if ((isFinal && lastEmittedBytes != bytesWritten) || (elapsedOk && bytesOk)) {
              hasEmittedProgress = true
              lastEmitTime = now
              lastEmittedBytes = bytesWritten
              lastEmittedTotal = totalBytes
              updateBytes(transferId, bytesWritten, totalBytes)
              emitProgress(transferId, bytesWritten, totalBytes)
              onNotificationSnapshot(
                notificationSnapshot(recordCopy, TransferNotificationState.ACTIVE, bytes = bytesWritten, total = totalBytes)
              )
            }
          }
          output.flush()
        }
      }

      if (isHarnessCancelled() || runStopReasons.containsKey(runToken)) {
        throw CancellationException("Transfer stopped before finalize")
      }

      val finalTotal = if (totalBytes > 0L) totalBytes else bytesWritten
      if (!hasEmittedProgress || lastEmittedBytes != bytesWritten || lastEmittedTotal != finalTotal) {
        emitProgress(transferId, bytesWritten, finalTotal)
      }

      if (destinationFile.exists() && !destinationFile.delete()) {
        throw IOException("Could not replace existing destination file: ${destinationFile.absolutePath}")
      }
      if (!partFile.renameTo(destinationFile)) {
        partFile.copyTo(destinationFile, overwrite = true)
        partFile.delete()
      }

      synchronized(lock) {
        records[transferId]?.let {
          it.state = DownloadState.DONE
          it.bytesDownloaded = bytesWritten
          it.bytesTotal = finalTotal
          it.statusCode = responseCode
          it.error = null
          it.pauseReason = null
          savePersistedRecordsLocked()
        }
      }

      // Before the events: a `setConfig` call from a completion handler must not change how this
      // download's notification ends.
      onNotificationSnapshot(
        notificationSnapshot(
          recordCopy,
          TransferNotificationState.DONE,
          bytes = bytesWritten,
          total = finalTotal,
          location = destinationFile.absolutePath,
        )
      )
      emitStateChange(transferId, DownloadState.DONE)
      emitComplete(
        DownloadCompleteEvent(
          id = transferId,
          location = destinationFile.absolutePath,
          bytesDownloaded = bytesWritten.toDouble(),
          bytesTotal = finalTotal.toDouble(),
        )
      )
      outcome = TransferRunOutcome.COMPLETED
      return outcome
    } catch (_: CancellationException) {
      val reason = runStopReasons.remove(runToken)
      outcome =
        when (reason) {
          StopReason.STOP -> {
            runCatching { partFile.delete() }
            TransferRunOutcome.STOPPED
          }
          StopReason.PAUSE -> {
            synchronized(lock) {
              records[transferId]?.let {
                if (it.state == DownloadState.PAUSED) {
                  it.bytesDownloaded = if (partFile.exists()) partFile.length() else it.bytesDownloaded
                  it.pauseReason = PauseReason.USER
                  savePersistedRecordsLocked()
                }
              }
            }
            TransferRunOutcome.PAUSED_USER
          }
          StopReason.NETWORK_POLICY -> {
            synchronized(lock) {
              records[transferId]?.let {
                if (it.state == DownloadState.PAUSED) {
                  it.bytesDownloaded = if (partFile.exists()) partFile.length() else it.bytesDownloaded
                  it.pauseReason = PauseReason.NETWORK_POLICY
                  savePersistedRecordsLocked()
                }
              }
            }
            TransferRunOutcome.PAUSED_NETWORK
          }
          null -> {
            // Interrupted by Android JobScheduler/OS without explicit stop or pause: preserve partial bytes
            // and hasBegun so UIDT reschedule resumes cleanly via HTTP Range without re-firing begin.
            synchronized(lock) {
              records[transferId]?.let {
                it.bytesDownloaded = if (partFile.exists()) partFile.length() else it.bytesDownloaded
                savePersistedRecordsLocked()
              }
            }
            TransferRunOutcome.RESCHEDULE
          }
        }
      return outcome
    } catch (e: RedirectLimitExceededException) {
      val reason = runStopReasons.remove(runToken)
      outcome =
        when (reason) {
          StopReason.STOP -> {
            runCatching { partFile.delete() }
            TransferRunOutcome.STOPPED
          }
          StopReason.PAUSE -> {
            synchronized(lock) {
              records[transferId]?.let {
                if (it.state == DownloadState.PAUSED) {
                  it.bytesDownloaded = if (partFile.exists()) partFile.length() else it.bytesDownloaded
                  it.pauseReason = PauseReason.USER
                  savePersistedRecordsLocked()
                }
              }
            }
            TransferRunOutcome.PAUSED_USER
          }
          StopReason.NETWORK_POLICY -> {
            synchronized(lock) {
              records[transferId]?.let {
                if (it.state == DownloadState.PAUSED) {
                  it.bytesDownloaded = if (partFile.exists()) partFile.length() else it.bytesDownloaded
                  it.pauseReason = PauseReason.NETWORK_POLICY
                  savePersistedRecordsLocked()
                }
              }
            }
            TransferRunOutcome.PAUSED_NETWORK
          }
          null -> {
            failTask(
              transferId,
              e.message ?: "Exceeded maximum redirects (${e.maxRedirects}) for download $transferId",
              e.statusCode,
            )
            TransferRunOutcome.FAILED
          }
        }
      return outcome
    } catch (e: RedirectResolutionException) {
      val reason = runStopReasons.remove(runToken)
      outcome =
        when (reason) {
          StopReason.STOP -> {
            runCatching { partFile.delete() }
            TransferRunOutcome.STOPPED
          }
          StopReason.PAUSE -> {
            synchronized(lock) {
              records[transferId]?.let {
                if (it.state == DownloadState.PAUSED) {
                  it.bytesDownloaded = if (partFile.exists()) partFile.length() else it.bytesDownloaded
                  it.pauseReason = PauseReason.USER
                  savePersistedRecordsLocked()
                }
              }
            }
            TransferRunOutcome.PAUSED_USER
          }
          StopReason.NETWORK_POLICY -> {
            synchronized(lock) {
              records[transferId]?.let {
                if (it.state == DownloadState.PAUSED) {
                  it.bytesDownloaded = if (partFile.exists()) partFile.length() else it.bytesDownloaded
                  it.pauseReason = PauseReason.NETWORK_POLICY
                  savePersistedRecordsLocked()
                }
              }
            }
            TransferRunOutcome.PAUSED_NETWORK
          }
          null -> {
            failTask(
              transferId,
              e.message ?: "Redirect resolution failed for download $transferId",
              e.statusCode,
            )
            TransferRunOutcome.FAILED
          }
        }
      return outcome
    } catch (t: Throwable) {
      val reason = runStopReasons.remove(runToken)
      outcome =
        when (reason) {
          StopReason.STOP -> {
            runCatching { partFile.delete() }
            TransferRunOutcome.STOPPED
          }
          StopReason.PAUSE -> {
            synchronized(lock) {
              records[transferId]?.let {
                if (it.state == DownloadState.PAUSED) {
                  it.bytesDownloaded = if (partFile.exists()) partFile.length() else it.bytesDownloaded
                  it.pauseReason = PauseReason.USER
                  savePersistedRecordsLocked()
                }
              }
            }
            TransferRunOutcome.PAUSED_USER
          }
          StopReason.NETWORK_POLICY -> {
            synchronized(lock) {
              records[transferId]?.let {
                if (it.state == DownloadState.PAUSED) {
                  it.bytesDownloaded = if (partFile.exists()) partFile.length() else it.bytesDownloaded
                  it.pauseReason = PauseReason.NETWORK_POLICY
                  savePersistedRecordsLocked()
                }
              }
            }
            TransferRunOutcome.PAUSED_NETWORK
          }
          null -> {
            // If network transitioned onto a disallowed metered/roaming network before NetworkCallback
            // ran, transition gracefully to PAUSED (NETWORK_POLICY) instead of failing.
            val currentNet = TransferNetworkMonitor.currentSnapshot(ctx)
            if (interruptedRuns.remove(runToken)) {
              // The OS stopped the job (e.g. its network constraint was lost) and closing the
              // connection raised this error. Keep the .part file for a Range resume; the network
              // monitor pauses the task if the new network breaks its policy.
              synchronized(lock) {
                records[transferId]?.let {
                  it.bytesDownloaded = if (partFile.exists()) partFile.length() else it.bytesDownloaded
                  savePersistedRecordsLocked()
                }
              }
              TransferRunOutcome.RESCHEDULE
            } else if (currentNet.violatesPolicy(recordCopy.isAllowedOverMetered, recordCopy.isAllowedOverRoaming)) {
              val extraToSchedule = pauseForNetworkPolicy(transferId, runToken)
              scheduleDescriptors(extraToSchedule)
              TransferRunOutcome.PAUSED_NETWORK
            } else if (t is IOException && TransferNetworkMonitor.activeNetworkHandle(ctx) != startNetwork) {
              // The network this run used went away (e.g. Wi-Fi replaced cellular): wait for a
              // network, then resume from the .part file with a Range request.
              scheduleDescriptors(pauseForNetworkPolicy(transferId, runToken))
              cleanupScope.launch { handleNetworkPolicyChanged(TransferNetworkMonitor.currentSnapshot(ctx)) }
              TransferRunOutcome.PAUSED_NETWORK
            } else {
              failTask(transferId, t.message ?: t.javaClass.simpleName, null)
              TransferRunOutcome.FAILED
            }
          }
        }
      return outcome
    } finally {
      runStopReasons.remove(runToken)
      interruptedRuns.remove(runToken)
      activeConnections.remove(transferId, connection)
      runCatching { connection?.disconnect() }
      val nextDescriptors =
        synchronized(lock) {
          if (activeSlots[transferId] == runToken) {
            activeSlots.remove(transferId)
          }
          drainQueueLocked()
        }
      scheduleDescriptors(nextDescriptors)
    }
  }

  // MARK: - Network Policy Auto-Pause & Auto-Resume

  private fun handleNetworkPolicyChanged(snapshot: NetworkPolicySnapshot) {
    val ctx = appContext
    val pausedIds = ArrayList<String>()
    val resumedIds = ArrayList<String>()
    val toSchedule = ArrayList<TransferWorkDescriptor>()

    synchronized(lock) {
      var dirty = false

      // 1. Auto-pause active or queued downloads when moving onto a disallowed network.
      for (record in records.values) {
        if (record.state != DownloadState.DOWNLOADING && record.state != DownloadState.PENDING) {
          continue
        }
        if (snapshot.violatesPolicy(record.isAllowedOverMetered, record.isAllowedOverRoaming)) {
          queuedIds.remove(record.id)
          activeSlots.remove(record.id)?.let { currentToken ->
            runStopReasons[currentToken] = StopReason.NETWORK_POLICY
          }
          val part = partFileFor(record.destination)
          if (part.exists()) {
            record.bytesDownloaded = part.length()
          }
          record.state = DownloadState.PAUSED
          record.pauseReason = PauseReason.NETWORK_POLICY
          record.error = null
          pausedIds.add(record.id)
          dirty = true
        }
      }

      // 2. Auto-resume ONLY network-policy-paused downloads when an eligible network returns.
      // Manual pauses (PauseReason.USER) and system pauses (PauseReason.SYSTEM) are never auto-resumed.
      for (record in records.values) {
        if (record.state != DownloadState.PAUSED || record.pauseReason != PauseReason.NETWORK_POLICY) {
          continue
        }
        if (snapshot.allowsResume(record.isAllowedOverMetered, record.isAllowedOverRoaming)) {
          record.state = DownloadState.PENDING
          record.pauseReason = null
          record.error = null
          resumedIds.add(record.id)
          enqueueOrCollectScheduleLocked(record)?.let(toSchedule::add)
          dirty = true
        }
      }

      toSchedule.addAll(drainQueueLocked())

      if (dirty) {
        savePersistedRecordsLocked()
      }
    }

    for (id in pausedIds) {
      disconnectConnectionAsync(id)
      BackgroundTransferHarness.cancelTransfer(ctx, TransferKey(TransferKind.DOWNLOAD, id))
      notifyRecord(id, TransferNotificationState.PAUSED)
      emitStateChange(id, DownloadState.PAUSED)
    }

    for (id in resumedIds) {
      emitStateChange(id, DownloadState.PENDING)
    }

    scheduleDescriptors(toSchedule)
  }

  private fun pauseForNetworkPolicy(id: String, runToken: String): List<TransferWorkDescriptor> {
    var shouldEmit = false
    val toSchedule: List<TransferWorkDescriptor>
    synchronized(lock) {
      val record = records[id]
      if (record != null) {
        queuedIds.remove(id)
        if (activeSlots[id] == runToken) {
          activeSlots.remove(id)
        }
        val part = partFileFor(record.destination)
        if (part.exists()) {
          record.bytesDownloaded = part.length()
        }
        shouldEmit = record.state != DownloadState.PAUSED
        record.state = DownloadState.PAUSED
        record.pauseReason = PauseReason.NETWORK_POLICY
        record.error = null
        savePersistedRecordsLocked()
      }
      toSchedule = drainQueueLocked()
    }
    if (shouldEmit) {
      notifyRecord(id, TransferNotificationState.PAUSED)
      emitStateChange(id, DownloadState.PAUSED)
    }
    return toSchedule
  }

  // MARK: - Queue & Descriptor Helpers

  private fun enqueueOrCollectScheduleLocked(record: PersistedDownloadRecord): TransferWorkDescriptor? {
    if (activeSlots.containsKey(record.id)) return null
    return if (activeSlots.size < maxParallelDownloads) {
      activeSlots[record.id] = UUID.randomUUID().toString()
      buildDescriptorLocked(record)
    } else {
      if (!queuedIds.contains(record.id)) {
        queuedIds.addLast(record.id)
      }
      null
    }
  }

  private fun drainQueueLocked(): List<TransferWorkDescriptor> {
    val ready = ArrayList<TransferWorkDescriptor>()
    while (activeSlots.size < maxParallelDownloads && queuedIds.isNotEmpty()) {
      val nextId = queuedIds.removeFirst()
      val record = records[nextId]
      if (
        record != null &&
          record.state == DownloadState.PENDING &&
          !activeSlots.containsKey(nextId)
      ) {
        activeSlots[nextId] = UUID.randomUUID().toString()
        ready.add(buildDescriptorLocked(record))
      }
    }
    return ready
  }

  private fun buildDescriptorLocked(record: PersistedDownloadRecord): TransferWorkDescriptor {
    val remaining =
      if (record.bytesTotal > 0L) {
        (record.bytesTotal - record.bytesDownloaded).coerceAtLeast(1L)
      } else {
        TransferWorkDescriptor.DEFAULT_ESTIMATED_BYTES
      }
    return TransferWorkDescriptor(
      key = TransferKey(TransferKind.DOWNLOAD, record.id),
      estimatedDownloadBytes = remaining,
      estimatedUploadBytes = 0L,
      isAllowedOverMetered = record.isAllowedOverMetered,
      isAllowedOverRoaming = record.isAllowedOverRoaming,
      priority = record.priority,
      notification = notificationSnapshot(record, TransferNotificationState.PENDING),
    )
  }

  // MARK: - Notification snapshots

  private fun notificationSnapshot(
    record: PersistedDownloadRecord,
    state: TransferNotificationState,
    bytes: Long = record.bytesDownloaded,
    total: Long = record.bytesTotal,
    location: String? = null,
  ): TransferNotificationSnapshot =
    TransferNotificationSnapshot(
      key = TransferKey(TransferKind.DOWNLOAD, record.id),
      title = record.notificationTitle,
      bytesTransferred = bytes,
      bytesTotal = total,
      state = state,
      groupId = record.groupId,
      groupName = record.groupName,
      fallbackTitle = File(record.destination).name,
      location = location,
    )

  /** Posts a notification for a state change that happens outside a running transfer. */
  private fun notifyRecord(id: String, state: TransferNotificationState) {
    val snapshot = synchronized(lock) { records[id]?.let { notificationSnapshot(it, state) } } ?: return
    TransferNotificationProvider.notifyTransferUpdate(appContext, snapshot)
  }

  private fun scheduleDescriptors(descriptors: List<TransferWorkDescriptor>) {
    if (descriptors.isEmpty()) return
    val ctx = appContext
    for (descriptor in descriptors) {
      BackgroundTransferHarness.scheduleTransfer(ctx, descriptor)
    }
  }

  private fun disconnectConnectionAsync(id: String) {
    val conn = activeConnections.remove(id) ?: return
    cleanupScope.launch {
      runCatching { conn.disconnect() }
    }
  }

  // MARK: - HTTP & Persistence Helpers

  private fun normalizeFilePath(raw: String): String {
    val trimmed = raw.trim()
    return if (trimmed.startsWith("file://", ignoreCase = true)) {
      trimmed.substring(7).trim()
    } else {
      trimmed
    }
  }

  private suspend fun openConnection(
    record: PersistedDownloadRecord,
    resumeOffset: Long,
    transferId: String,
    runToken: String,
    isHarnessCancelled: () -> Boolean,
  ): HttpURLConnection {
    val coroutineContext = currentCoroutineContext()
    return HttpRedirectResolver.openConnection(
      url = record.url,
      headers = record.headers,
      resumeOffset = resumeOffset,
      maxRedirects = record.maxRedirects,
      connectTimeoutMs = CONNECT_TIMEOUT_MS,
      readTimeoutMs = READ_TIMEOUT_MS,
      downloadId = transferId,
      checkCancelled = {
        if (!coroutineContext.isActive || isHarnessCancelled() || runStopReasons.containsKey(runToken)) {
          throw CancellationException("Transfer stopped during redirect resolution: ${runStopReasons[runToken]}")
        }
      },
    )
  }

  private fun resolveTotalBytes(
    contentRange: String?,
    contentLength: Long,
    resumeOffset: Long,
    isPartial: Boolean,
  ): Long {
    if (contentRange != null) {
      val slashIdx = contentRange.lastIndexOf('/')
      if (slashIdx != -1) {
        val parsed = contentRange.substring(slashIdx + 1).trim().toLongOrNull()
        if (parsed != null && parsed > 0L) return parsed
      }
    }
    if (contentLength >= 0L) {
      return if (isPartial) resumeOffset + contentLength else contentLength
    }
    return -1L
  }

  private fun failTask(id: String, message: String, errorCode: Int?) {
    synchronized(lock) {
      records[id]?.let {
        it.state = DownloadState.FAILED
        it.error = message
        it.pauseReason = null
        if (errorCode != null) it.statusCode = errorCode
        // A failed task keeps no partial data. Deleting the .part file first also frees the space
        // the FAILED record needs when the failure was a full disk (ENOSPC).
        runCatching { partFileFor(it.destination).delete() }
        savePersistedRecordsLocked()
      }
    }
    notifyRecord(id, TransferNotificationState.FAILED)
    emitStateChange(id, DownloadState.FAILED)
    emitError(DownloadErrorEvent(id = id, error = message, errorCode = errorCode?.toDouble()))
  }

  private fun updateBytes(id: String, bytesDownloaded: Long, bytesTotal: Long) {
    synchronized(lock) {
      records[id]?.let {
        it.bytesDownloaded = bytesDownloaded
        it.bytesTotal = bytesTotal
      }
    }
  }

  private fun extractHeaders(connection: HttpURLConnection): Map<String, String> {
    val result = LinkedHashMap<String, String>()
    for ((key, values) in connection.headerFields) {
      if (key != null && !values.isNullOrEmpty()) {
        result[key.lowercase()] = values.joinToString(", ")
      }
    }
    return result
  }

  private fun parseDownloadState(raw: String): DownloadState {
    DownloadState.fromString(raw)?.let { return it }
    return when (raw.lowercase()) {
      "pending" -> DownloadState.PENDING
      "running", "downloading" -> DownloadState.DOWNLOADING
      "paused" -> DownloadState.PAUSED
      "completed", "done" -> DownloadState.DONE
      "failed" -> DownloadState.FAILED
      "cancelled", "stopped" -> DownloadState.STOPPED
      else -> DownloadState.PAUSED
    }
  }

  private fun parsePauseReason(raw: String?): PauseReason? {
    if (raw.isNullOrBlank()) return null
    return runCatching { PauseReason.valueOf(raw) }.getOrNull()
  }

  private fun optNullableString(obj: JSONObject, name: String): String? =
    if (!obj.has(name) || obj.isNull(name)) null else obj.optString(name).takeIf { it.isNotEmpty() }

  private fun partFileFor(destination: String): File = File("$destination$PART_SUFFIX")

  private fun metadataFile(): File {
    val dir = File(appContext.filesDir, "nitro-background-downloader").apply { mkdirs() }
    return File(dir, "tasks.json")
  }

  private fun toSnapshot(record: PersistedDownloadRecord): NativeDownloadTaskSnapshot =
    NativeDownloadTaskSnapshot(
      id = record.id,
      url = record.url,
      destination = record.destination,
      state = record.state,
      bytesDownloaded = record.bytesDownloaded.toDouble(),
      bytesTotal = record.bytesTotal.toDouble(),
      statusCode = record.statusCode?.toDouble(),
      metadata = record.metadata,
      error = record.error,
    )

  private fun loadPersistedRecordsLocked() {
    val file = runCatching { metadataFile() }.getOrNull() ?: return
    if (!file.exists()) return
    runCatching {
      val text = file.readText()
      val array = JSONArray(text)
      for (i in 0 until array.length()) {
        val obj = array.getJSONObject(i)
        val id = obj.getString("id")
        val headersObj = obj.optJSONObject("headers")
        val headersMap = LinkedHashMap<String, String>()
        if (headersObj != null) {
          val keys = headersObj.keys()
          while (keys.hasNext()) {
            val k = keys.next()
            headersMap[k] = headersObj.optString(k, "")
          }
        }
        val cellular = obj.optBoolean("allowsCellularAccess", true)
        val metered = obj.optBoolean("isAllowedOverMetered", cellular)
        val roaming = obj.optBoolean("isAllowedOverRoaming", cellular)
        val pauseReasonStr = if (obj.isNull("pauseReason")) null else obj.optString("pauseReason")
        records[id] =
          PersistedDownloadRecord(
            id = id,
            url = obj.getString("url"),
            destination = obj.getString("destination"),
            headers = headersMap,
            metadata = if (obj.isNull("metadata")) null else obj.optString("metadata"),
            allowsCellularAccess = cellular,
            isAllowedOverMetered = metered,
            isAllowedOverRoaming = roaming,
            priority = DownloadPriority.fromString(obj.optString("priority", "normal")) ?: DownloadPriority.NORMAL,
            maxRedirects = if (obj.isNull("maxRedirects")) null else obj.optInt("maxRedirects"),
            state = parseDownloadState(obj.optString("state", "PAUSED")),
            bytesDownloaded = obj.optLong("bytesDownloaded", 0L),
            bytesTotal = obj.optLong("bytesTotal", -1L),
            statusCode = if (obj.isNull("statusCode")) null else obj.optInt("statusCode"),
            error = if (obj.isNull("error")) null else obj.optString("error"),
            hasBegun = obj.optBoolean("hasBegun", false),
            pauseReason = parsePauseReason(pauseReasonStr),
            notificationTitle = optNullableString(obj, "notificationTitle"),
            groupId = optNullableString(obj, "groupId"),
            groupName = optNullableString(obj, "groupName"),
          )
      }
    }
  }

  private fun savePersistedRecordsLocked() {
    val wasPending = persistPending
    val result = runCatching {
      val array = JSONArray()
      for (record in records.values) {
        val headersObj = JSONObject()
        for ((k, v) in record.headers) {
          headersObj.put(k, v)
        }
        val obj =
          JSONObject()
            .put("id", record.id)
            .put("url", record.url)
            .put("destination", record.destination)
            .put("headers", headersObj)
            .put("metadata", record.metadata ?: JSONObject.NULL)
            .put("allowsCellularAccess", record.allowsCellularAccess)
            .put("isAllowedOverMetered", record.isAllowedOverMetered)
            .put("isAllowedOverRoaming", record.isAllowedOverRoaming)
            .put("priority", record.priority.stringValue)
            .put("maxRedirects", record.maxRedirects ?: JSONObject.NULL)
            .put("state", record.state.stringValue)
            .put("bytesDownloaded", record.bytesDownloaded)
            .put("bytesTotal", record.bytesTotal)
            .put("statusCode", record.statusCode ?: JSONObject.NULL)
            .put("error", record.error ?: JSONObject.NULL)
            .put("hasBegun", record.hasBegun)
            .put("pauseReason", record.pauseReason?.name ?: JSONObject.NULL)
            .put("notificationTitle", record.notificationTitle ?: JSONObject.NULL)
            .put("groupId", record.groupId ?: JSONObject.NULL)
            .put("groupName", record.groupName ?: JSONObject.NULL)
        array.put(obj)
      }
      val file = metadataFile()
      val tmp = File(file.parentFile, "tasks.json.tmp")
      tmp.writeText(array.toString())
      if (!tmp.renameTo(file)) {
        file.writeText(array.toString())
        tmp.delete()
      }
    }
    // tasks.json is untouched when the temp write fails, so the in-memory records stay the source of
    // truth until a retry succeeds. Drop the partial temp file so it doesn't hold space.
    persistPending = result.isFailure
    if (result.isFailure) {
      runCatching { File(metadataFile().parentFile, "tasks.json.tmp").delete() }
      if (!wasPending) {
        // Exception class only: the message can hold file paths.
        val error = result.exceptionOrNull()?.let { it::class.java.simpleName }
        emitLog(NativeLogEvent(message = "Failed to save task records; retrying on the next call", error = error))
      }
    } else if (wasPending) {
      emitLog(NativeLogEvent(message = "Saved task records after an earlier failed save", error = null))
    }
  }

  // MARK: - Event Emission (always callAndForget for background-thread safety)

  private fun emitBegin(event: DownloadBeginEvent) {
    for (listener in beginListeners.values.toList()) {
      runCatching { listener.callAndForget(event) }
    }
  }

  private fun emitProgress(id: String, bytesDownloaded: Long, bytesTotal: Long) {
    val percent =
      if (bytesTotal > 0L) {
        (bytesDownloaded.toDouble() / bytesTotal.toDouble()).coerceIn(0.0, 1.0)
      } else {
        -1.0
      }
    val event =
      DownloadProgressEvent(
        id = id,
        bytesDownloaded = bytesDownloaded.toDouble(),
        bytesTotal = bytesTotal.toDouble(),
        percent = percent,
      )
    for (listener in progressListeners.values.toList()) {
      runCatching { listener.callAndForget(event) }
    }
    TransferLiveUpdate.progress(appContext, TransferKey(TransferKind.DOWNLOAD, id), bytesDownloaded, bytesTotal)
  }

  private fun emitComplete(event: DownloadCompleteEvent) {
    for (listener in completeListeners.values.toList()) {
      runCatching { listener.callAndForget(event) }
    }
  }

  private fun emitError(event: DownloadErrorEvent) {
    for (listener in errorListeners.values.toList()) {
      runCatching { listener.callAndForget(event) }
    }
  }

  private fun emitLog(event: NativeLogEvent) {
    for (listener in logListeners.values.toList()) {
      runCatching { listener.callAndForget(event) }
    }
  }

  private fun emitStateChange(id: String, state: DownloadState) {
    val event = DownloadStateChangeEvent(id = id, state = state)
    for (listener in stateChangeListeners.values.toList()) {
      runCatching { listener.callAndForget(event) }
    }
    TransferLiveUpdate.stateChanged(appContext, TransferKey(TransferKind.DOWNLOAD, id), liveUpdatePhase(id, state))
  }

  private fun liveUpdatePhase(id: String, state: DownloadState): LiveUpdatePhase =
    when (state) {
      DownloadState.PENDING -> LiveUpdatePhase.PENDING
      DownloadState.DOWNLOADING -> LiveUpdatePhase.ACTIVE
      DownloadState.PAUSED ->
        if (synchronized(lock) { records[id]?.pauseReason } == PauseReason.NETWORK_POLICY) {
          LiveUpdatePhase.WAITING_FOR_NETWORK
        } else {
          LiveUpdatePhase.PAUSED
        }
      DownloadState.DONE -> LiveUpdatePhase.COMPLETED
      DownloadState.FAILED -> LiveUpdatePhase.FAILED
      DownloadState.STOPPED -> LiveUpdatePhase.STOPPED
    }

  // MARK: - Shared defaults for upload tasks (#68)

  /** Global `setConfig` defaults that [BackgroundUploaderEngine] inherits. */
  internal data class UploadDefaults(val headers: Map<String, String>, val allowsCellularAccess: Boolean)

  internal fun uploadDefaults(): UploadDefaults {
    ensureLoaded()
    synchronized(lock) {
      return UploadDefaults(headers = HashMap(defaultHeaders), allowsCellularAccess = allowsCellularAccess)
    }
  }

  internal fun uploadProgressIntervalMs(): Long = progressIntervalMs

  internal fun uploadProgressMinBytes(): Long = progressMinBytes
}
