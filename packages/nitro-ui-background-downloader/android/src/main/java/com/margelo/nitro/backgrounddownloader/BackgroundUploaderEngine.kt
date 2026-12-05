package com.margelo.nitro.backgrounddownloader

import android.content.Context
import android.os.SystemClock
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callAndForget
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.URL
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

private enum class UploadPauseReason {
  USER,
  NETWORK_POLICY,
  SYSTEM,
}

private enum class UploadStopReason {
  PAUSE,
  NETWORK_POLICY,
  STOP,
}

private data class PersistedUploadRecord(
  val id: String,
  val url: String,
  val source: String,
  val method: UploadMethod,
  val uploadType: UploadType,
  val headers: Map<String, String>,
  val mimeType: String?,
  val fieldName: String?,
  val parameters: Map<String, String>?,
  /** Presigned part URLs of a part upload, in part order. */
  val partUrls: List<String>?,
  /** Resolved bytes per part of a part upload (validated against the file size at start). */
  val partSize: Long?,
  val metadata: String?,
  val isAllowedOverMetered: Boolean,
  val isAllowedOverRoaming: Boolean,
  var state: UploadState,
  var bytesUploaded: Long,
  var bytesTotal: Long,
  var responseCode: Int? = null,
  var responseBody: String? = null,
  var responseHeaders: Map<String, String>? = null,
  /** Accepted parts of a part upload, saved one by one so a restart skips them. */
  var parts: List<UploadPartResult> = emptyList(),
  var error: String? = null,
  var errorCode: Int? = null,
  var hasBegun: Boolean = false,
  var pauseReason: UploadPauseReason? = null,
  var finishedAt: Long? = null,
)

/** Precomputed multipart body framing so the request can stream with a fixed `Content-Length`. */
private class MultipartFraming(val boundary: String, val preamble: ByteArray, val epilogue: ByteArray)

/**
 * Background uploads (raw, multipart form-data, and part uploads) executed through the shared
 * UIDT / foreground-service [BackgroundTransferHarness] (ADR 0003) with atomic JSON persistence
 * (ADR 0001) and metered/roaming network gating. HTTP has no resumable request bodies, so pause,
 * network gating, and OS rescheduling restart a single request from byte 0. A part upload sends
 * its byte ranges one after another and saves each accepted part, so a restart resumes at the
 * first part not yet accepted. Multipart bodies and parts stream directly from the source file,
 * so no temporary files are staged on Android.
 */
internal object BackgroundUploaderEngine : TransferWorkExecutor {
  private const val BUFFER_SIZE = 64 * 1024
  private const val CONNECT_TIMEOUT_MS = 30_000
  private const val READ_TIMEOUT_MS = 120_000
  private const val MAX_RESPONSE_BODY_BYTES = 1_048_576
  private const val MAX_RETAINED_TERMINAL_RECORDS = 100
  private const val NOTIFICATION_CANCEL_ERROR_CODE = -1.0

  private val cleanupScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  private val lock = Any()
  private val loaded = AtomicBoolean(false)
  private val registered = AtomicBoolean(false)

  // Set when the last uploads.json write failed (e.g. ENOSPC); the next engine call retries it.
  @Volatile private var persistPending = false

  private val records = LinkedHashMap<String, PersistedUploadRecord>()
  /** Run token per scheduled/running execution; a stop reason keyed by token interrupts it. */
  private val runTokens = HashMap<String, String>()
  private val runStopReasons = ConcurrentHashMap<String, UploadStopReason>()
  // Runs the OS stopped (`onStopJob`): the socket error from closing their connection is not a failure (#78).
  private val interruptedRuns = ConcurrentHashMap.newKeySet<String>()
  private val activeConnections = ConcurrentHashMap<String, HttpURLConnection>()

  private val beginListeners = ConcurrentHashMap<String, Callback<(UploadBeginEvent) -> Unit>>()
  private val progressListeners = ConcurrentHashMap<String, Callback<(UploadProgressEvent) -> Unit>>()
  private val completeListeners = ConcurrentHashMap<String, Callback<(UploadCompleteEvent) -> Unit>>()
  private val errorListeners = ConcurrentHashMap<String, Callback<(UploadErrorEvent) -> Unit>>()
  private val stateChangeListeners = ConcurrentHashMap<String, Callback<(UploadStateChangeEvent) -> Unit>>()

  private val appContext: Context
    get() = TransferRuntimeContext.get()

  internal fun ensureRegistered() {
    if (registered.compareAndSet(false, true)) {
      BackgroundTransferHarness.registerExecutor(TransferKind.UPLOAD, this)
      TransferNetworkMonitor.addListener(appContext, ::handleNetworkPolicyChanged)
    }
  }

  private fun ensureLoaded() {
    ensureRegistered()
    if (loaded.compareAndSet(false, true)) {
      synchronized(lock) { loadPersistedRecordsLocked() }
    }
    if (persistPending) {
      synchronized(lock) {
        if (persistPending) savePersistedRecordsLocked()
      }
    }
  }

  // MARK: - Public API

  fun startUpload(request: NativeUploadRequest): NativeUploadTaskSnapshot {
    ensureLoaded()
    val trimmedUrl = request.url.trim()
    if (!trimmedUrl.startsWith("http://", ignoreCase = true) && !trimmedUrl.startsWith("https://", ignoreCase = true)) {
      throw IllegalArgumentException("Invalid upload URL: ${request.url}")
    }
    val source = normalizeFilePath(request.source)
    val sourceFile = File(source)
    if (source.isEmpty() || !sourceFile.isFile) {
      throw IllegalArgumentException("Upload source file not found: $source")
    }
    val partUrls =
      if (request.uploadType == UploadType.PARTS) {
        request.partUrls?.map { it.trim() }?.takeIf { it.isNotEmpty() }
          ?: throw IllegalArgumentException("Part upload ${request.id} needs at least one part URL")
      } else {
        null
      }
    val partSize = partUrls?.let { resolvePartSize(sourceFile.length(), it.size, request.partSize) }
    val ctx = appContext
    val key = TransferKey(TransferKind.UPLOAD, request.id)
    val defaults = BackgroundDownloaderEngine.uploadDefaults()
    val networkSnapshot = TransferNetworkMonitor.currentSnapshot(ctx)

    var hadPreviousExecution = false
    val descriptor: TransferWorkDescriptor?
    val snapshot: NativeUploadTaskSnapshot
    val emittedState: UploadState

    synchronized(lock) {
      runTokens.remove(request.id)?.let { previous ->
        runStopReasons[previous] = UploadStopReason.STOP
        hadPreviousExecution = true
      }
      val effectiveCellular = request.allowsCellularAccess ?: defaults.allowsCellularAccess
      val metered = request.isAllowedOverMetered ?: effectiveCellular
      val roaming = request.isAllowedOverRoaming ?: effectiveCellular
      val blocked = networkSnapshot.violatesPolicy(metered, roaming)
      val uploadType = request.uploadType
      val record =
        PersistedUploadRecord(
          id = request.id,
          url = trimmedUrl,
          source = source,
          method = request.method,
          uploadType = uploadType,
          headers = LinkedHashMap(request.headers ?: defaults.headers),
          mimeType = request.mimeType,
          fieldName = if (uploadType == UploadType.MULTIPART) request.fieldName ?: "file" else null,
          parameters = if (uploadType == UploadType.MULTIPART) request.parameters?.let { LinkedHashMap(it) } else null,
          partUrls = partUrls,
          partSize = partSize,
          metadata = request.metadata,
          isAllowedOverMetered = metered,
          isAllowedOverRoaming = roaming,
          state = if (blocked) UploadState.PAUSED else UploadState.PENDING,
          bytesUploaded = 0L,
          bytesTotal = sourceFile.length(),
          pauseReason = if (blocked) UploadPauseReason.NETWORK_POLICY else null,
        )
      records[request.id] = record
      descriptor = if (blocked) null else claimRunLocked(record)
      savePersistedRecordsLocked()
      snapshot = toSnapshot(record)
      emittedState = record.state
    }

    if (hadPreviousExecution) {
      disconnectConnectionAsync(request.id)
      BackgroundTransferHarness.cancelTransfer(ctx, key)
    }
    TransferNetworkMonitor.ensureRegistered(ctx)
    descriptor?.let { BackgroundTransferHarness.scheduleTransfer(ctx, it) }
    if (emittedState == UploadState.PAUSED) {
      emitStateChange(request.id, UploadState.PAUSED)
    }
    return snapshot
  }

  fun pauseUpload(id: String) {
    ensureLoaded()
    val ctx = appContext
    var shouldEmit = false
    synchronized(lock) {
      val record = records[id] ?: throw IllegalArgumentException("Upload task not found: $id")
      if (record.state != UploadState.PENDING && record.state != UploadState.UPLOADING) {
        if (record.state == UploadState.PAUSED) record.pauseReason = UploadPauseReason.USER
        savePersistedRecordsLocked()
        return
      }
      runTokens.remove(id)?.let { runStopReasons[it] = UploadStopReason.PAUSE }
      record.state = UploadState.PAUSED
      record.pauseReason = UploadPauseReason.USER
      record.error = null
      dropPartInFlightLocked(record)
      savePersistedRecordsLocked()
      shouldEmit = true
    }
    disconnectConnectionAsync(id)
    BackgroundTransferHarness.cancelTransfer(ctx, TransferKey(TransferKind.UPLOAD, id))
    notifyRecord(id, TransferNotificationState.PAUSED)
    if (shouldEmit) emitStateChange(id, UploadState.PAUSED)
  }

  fun resumeUpload(id: String) {
    ensureLoaded()
    val ctx = appContext
    val networkSnapshot = TransferNetworkMonitor.currentSnapshot(ctx)
    var descriptor: TransferWorkDescriptor? = null
    var emittedState: UploadState? = null
    synchronized(lock) {
      val record = records[id] ?: throw IllegalArgumentException("Upload task not found: $id")
      if (record.state == UploadState.DONE || record.state == UploadState.STOPPED) {
        throw IllegalStateException("Cannot resume upload $id in state ${record.state.stringValue}.")
      }
      if (runTokens.containsKey(id)) return
      resetForRestartLocked(record)
      if (networkSnapshot.violatesPolicy(record.isAllowedOverMetered, record.isAllowedOverRoaming)) {
        if (record.state != UploadState.PAUSED) emittedState = UploadState.PAUSED
        record.state = UploadState.PAUSED
        record.pauseReason = UploadPauseReason.NETWORK_POLICY
      } else {
        record.state = UploadState.PENDING
        record.pauseReason = null
        descriptor = claimRunLocked(record)
        emittedState = UploadState.PENDING
      }
      savePersistedRecordsLocked()
    }
    TransferNetworkMonitor.ensureRegistered(ctx)
    descriptor?.let { BackgroundTransferHarness.scheduleTransfer(ctx, it) }
    emittedState?.let { emitStateChange(id, it) }
  }

  fun stopUpload(id: String) = stopUpload(id, fromNotification = false)

  override fun stopFromNotification(transferId: String) = stopUpload(transferId, fromNotification = true)

  private fun stopUpload(id: String, fromNotification: Boolean) {
    ensureLoaded()
    val removed =
      synchronized(lock) {
        if (fromNotification && !records.containsKey(id)) return
        runTokens.remove(id)?.let { runStopReasons[it] = UploadStopReason.STOP }
        records.remove(id).also { savePersistedRecordsLocked() }
      }
    disconnectConnectionAsync(id)
    BackgroundTransferHarness.cancelTransfer(appContext, TransferKey(TransferKind.UPLOAD, id))
    removed?.let {
      TransferNotificationProvider.notifyTransferUpdate(appContext, notificationSnapshot(it, TransferNotificationState.STOPPED))
    }
    emitStateChange(id, UploadState.STOPPED)
    if (fromNotification) {
      emitError(
        UploadErrorEvent(
          id = id,
          error = "Upload stopped from its notification",
          errorCode = NOTIFICATION_CANCEL_ERROR_CODE,
          responseCode = null,
          responseBody = null,
        )
      )
    }
  }

  fun getUpload(id: String): NativeUploadTaskSnapshot? {
    ensureLoaded()
    synchronized(lock) { return records[id]?.let(::toSnapshot) }
  }

  fun getExistingUploadTasks(): Array<NativeUploadTaskSnapshot> {
    ensureLoaded()
    val ctx = appContext
    var needsMonitor = false
    val result =
      synchronized(lock) {
        var dirty = false
        for (record in records.values) {
          val key = TransferKey(TransferKind.UPLOAD, record.id)
          val live = BackgroundTransferHarness.isTransferActiveOrScheduled(ctx, key)
          if (!live && (record.state == UploadState.UPLOADING || record.state == UploadState.PENDING)) {
            runTokens.remove(record.id)
            record.state = UploadState.PAUSED
            if (record.pauseReason == null) record.pauseReason = UploadPauseReason.SYSTEM
            dropPartInFlightLocked(record)
            dirty = true
          }
          if (
            record.state == UploadState.UPLOADING ||
              record.state == UploadState.PENDING ||
              (record.state == UploadState.PAUSED && record.pauseReason == UploadPauseReason.NETWORK_POLICY)
          ) {
            needsMonitor = true
          }
        }
        if (dirty) savePersistedRecordsLocked()
        records.values.filter { it.state != UploadState.STOPPED }.map(::toSnapshot).toTypedArray()
      }
    if (needsMonitor) TransferNetworkMonitor.ensureRegistered(ctx)
    return result
  }

  /** Completion acknowledgement: clears a finished upload's persisted response record. */
  fun completeUploadHandler(id: String) {
    ensureLoaded()
    synchronized(lock) {
      val record = records[id] ?: return
      if (record.state == UploadState.DONE || record.state == UploadState.FAILED || record.state == UploadState.STOPPED) {
        records.remove(id)
        savePersistedRecordsLocked()
      }
    }
  }

  // MARK: - Listeners

  fun addBeginListener(listener: Callback<(UploadBeginEvent) -> Unit>): ListenerSubscription =
    register(beginListeners, listener)

  fun addProgressListener(listener: Callback<(UploadProgressEvent) -> Unit>): ListenerSubscription =
    register(progressListeners, listener)

  fun addCompleteListener(listener: Callback<(UploadCompleteEvent) -> Unit>): ListenerSubscription =
    register(completeListeners, listener)

  fun addErrorListener(listener: Callback<(UploadErrorEvent) -> Unit>): ListenerSubscription =
    register(errorListeners, listener)

  fun addStateChangeListener(listener: Callback<(UploadStateChangeEvent) -> Unit>): ListenerSubscription =
    register(stateChangeListeners, listener)

  private fun <T> register(map: ConcurrentHashMap<String, T>, listener: T): ListenerSubscription {
    val token = UUID.randomUUID().toString()
    map[token] = listener
    return ListenerSubscription(Callback.native {
      map.remove(token)
      Unit
    })
  }

  // MARK: - TransferWorkExecutor (shared UIDT / foreground service seam)

  override fun getDescriptor(transferId: String): TransferWorkDescriptor? {
    ensureLoaded()
    synchronized(lock) {
      val record = records[transferId] ?: return null
      if (record.state != UploadState.PENDING && record.state != UploadState.UPLOADING) return null
      return buildDescriptor(record)
    }
  }

  override fun onHarnessInterrupted(transferId: String, willReschedule: Boolean) {
    synchronized(lock) { runTokens[transferId] }?.let(interruptedRuns::add)
    disconnectConnectionAsync(transferId)
    synchronized(lock) {
      val record = records[transferId] ?: return
      if (!willReschedule && (record.state == UploadState.UPLOADING || record.state == UploadState.PENDING)) {
        runTokens.remove(transferId)
        record.state = UploadState.PAUSED
        if (record.pauseReason == null) record.pauseReason = UploadPauseReason.SYSTEM
        dropPartInFlightLocked(record)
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
    val key = TransferKey(TransferKind.UPLOAD, transferId)

    val runToken: String
    val record =
      synchronized(lock) {
        val current = records[transferId] ?: return TransferRunOutcome.STOPPED
        when (current.state) {
          UploadState.PENDING, UploadState.UPLOADING -> Unit
          UploadState.DONE -> return TransferRunOutcome.COMPLETED
          UploadState.FAILED -> return TransferRunOutcome.FAILED
          UploadState.STOPPED -> return TransferRunOutcome.STOPPED
          UploadState.PAUSED ->
            return if (current.pauseReason == UploadPauseReason.NETWORK_POLICY) {
              TransferRunOutcome.PAUSED_NETWORK
            } else {
              TransferRunOutcome.PAUSED_USER
            }
        }
        runToken = runTokens[transferId] ?: UUID.randomUUID().toString().also { runTokens[transferId] = it }
        current.copy()
      }

    if (TransferNetworkMonitor.currentSnapshot(ctx).violatesPolicy(record.isAllowedOverMetered, record.isAllowedOverRoaming)) {
      pauseForNetworkPolicy(transferId, runToken)
      return TransferRunOutcome.PAUSED_NETWORK
    }
    interruptedRuns.remove(runToken)
    val startNetwork = TransferNetworkMonitor.activeNetworkHandle(ctx)

    val sourceFile = File(record.source)
    val title = sourceFile.name
    var connection: HttpURLConnection? = null
    try {
      if (!sourceFile.isFile) {
        throw java.io.FileNotFoundException("Upload source file not found: ${record.source}")
      }
      if (record.uploadType == UploadType.PARTS) {
        return executeParts(record, sourceFile, runToken, isHarnessCancelled, onNotificationSnapshot)
      }
      val fileLength = sourceFile.length()
      val framing = if (record.uploadType == UploadType.MULTIPART) buildMultipartFraming(record) else null
      val bodyLength = fileLength + (framing?.let { it.preamble.size + it.epilogue.size } ?: 0)

      var shouldEmitBegin = false
      synchronized(lock) {
        records[transferId]?.let {
          // Single-request uploads always restart from byte 0 (HTTP has no resumable request body).
          it.state = UploadState.UPLOADING
          it.pauseReason = null
          it.error = null
          it.bytesUploaded = 0L
          it.bytesTotal = bodyLength
          if (!it.hasBegun) {
            it.hasBegun = true
            shouldEmitBegin = true
          }
          savePersistedRecordsLocked()
        }
      }
      emitStateChange(transferId, UploadState.UPLOADING)
      onNotificationSnapshot(snapshotFor(key, title, 0L, bodyLength, TransferNotificationState.ACTIVE))

      val conn =
        (URL(record.url).openConnection() as HttpURLConnection).apply {
          requestMethod = record.method.stringValue
          doOutput = true
          doInput = true
          useCaches = false
          connectTimeout = CONNECT_TIMEOUT_MS
          readTimeout = READ_TIMEOUT_MS
          setFixedLengthStreamingMode(bodyLength)
          var hasContentType = false
          for ((name, value) in record.headers) {
            if (name.equals("content-type", ignoreCase = true)) {
              if (framing != null) continue
              hasContentType = true
            }
            setRequestProperty(name, value)
          }
          if (framing != null) {
            setRequestProperty("Content-Type", "multipart/form-data; boundary=${framing.boundary}")
          } else if (!hasContentType) {
            setRequestProperty("Content-Type", record.mimeType ?: "application/octet-stream")
          }
        }
      connection = conn
      activeConnections[transferId] = conn

      if (shouldEmitBegin) {
        emitBegin(UploadBeginEvent(id = transferId, expectedBytes = bodyLength.toDouble()))
      }

      val checkInterrupted: suspend () -> Unit = {
        if (!currentCoroutineContext().isActive || isHarnessCancelled() || runStopReasons.containsKey(runToken)) {
          throw CancellationException("Upload interrupted: ${runStopReasons[runToken]}")
        }
      }

      var sent = 0L
      var lastEmitTime = 0L
      var lastEmittedBytes = 0L
      var hasEmitted = false
      val onBytes: (Long) -> Unit = { written ->
        sent += written
        val now = SystemClock.elapsedRealtime()
        val minBytes = BackgroundDownloaderEngine.uploadProgressMinBytes()
        val elapsedOk = !hasEmitted || (now - lastEmitTime) >= BackgroundDownloaderEngine.uploadProgressIntervalMs()
        val bytesOk = (sent - lastEmittedBytes) >= minBytes
        val isFinal = sent >= bodyLength
        if ((isFinal && lastEmittedBytes != sent) || (elapsedOk && bytesOk)) {
          hasEmitted = true
          lastEmitTime = now
          lastEmittedBytes = sent
          updateBytes(transferId, sent)
          emitProgress(transferId, sent, bodyLength)
          onNotificationSnapshot(snapshotFor(key, title, sent, bodyLength, TransferNotificationState.ACTIVE))
        }
      }

      conn.outputStream.use { output ->
        framing?.let {
          output.write(it.preamble)
          onBytes(it.preamble.size.toLong())
        }
        FileInputStream(sourceFile).use { input -> copyBody(input, output, checkInterrupted, onBytes) }
        framing?.let {
          output.write(it.epilogue)
          onBytes(it.epilogue.size.toLong())
        }
        output.flush()
      }
      checkInterrupted()

      val responseCode = conn.responseCode
      val responseHeaders = extractHeaders(conn)
      val responseBody = readResponseBody(if (responseCode >= 400) conn.errorStream else conn.inputStream)
      checkInterrupted()

      if (responseCode in 200..299) {
        if (!hasEmitted || lastEmittedBytes != sent) emitProgress(transferId, sent, bodyLength)
        synchronized(lock) {
          records[transferId]?.let {
            it.state = UploadState.DONE
            it.bytesUploaded = sent
            it.bytesTotal = bodyLength
            it.responseCode = responseCode
            it.responseBody = responseBody
            it.responseHeaders = responseHeaders
            it.error = null
            it.errorCode = null
            it.finishedAt = System.currentTimeMillis()
            pruneTerminalRecordsLocked()
            savePersistedRecordsLocked()
          }
        }
        emitStateChange(transferId, UploadState.DONE)
        emitComplete(
          UploadCompleteEvent(
            id = transferId,
            responseCode = responseCode.toDouble(),
            responseBody = responseBody,
            responseHeaders = responseHeaders,
            bytesUploaded = sent.toDouble(),
            bytesTotal = bodyLength.toDouble(),
            parts = null,
          )
        )
        onNotificationSnapshot(snapshotFor(key, title, sent, bodyLength, TransferNotificationState.DONE))
        return TransferRunOutcome.COMPLETED
      }

      failTask(
        transferId,
        "HTTP $responseCode error for upload $transferId",
        errorCode = responseCode,
        responseCode = responseCode,
        responseBody = responseBody,
        responseHeaders = responseHeaders,
      )
      onNotificationSnapshot(snapshotFor(key, title, sent, bodyLength, TransferNotificationState.FAILED))
      return TransferRunOutcome.FAILED
    } catch (t: Throwable) {
      return when (runStopReasons.remove(runToken)) {
        UploadStopReason.STOP -> TransferRunOutcome.STOPPED
        UploadStopReason.PAUSE -> TransferRunOutcome.PAUSED_USER
        UploadStopReason.NETWORK_POLICY -> TransferRunOutcome.PAUSED_NETWORK
        null ->
          if (t is CancellationException || interruptedRuns.remove(runToken)) {
            // OS interrupted the job (e.g. onStopJob) without an explicit pause or stop: the
            // harness reschedules and the request restarts from byte 0 without re-firing begin.
            TransferRunOutcome.RESCHEDULE
          } else if (
            TransferNetworkMonitor.currentSnapshot(ctx)
              .violatesPolicy(record.isAllowedOverMetered, record.isAllowedOverRoaming)
          ) {
            pauseForNetworkPolicy(transferId, runToken)
            TransferRunOutcome.PAUSED_NETWORK
          } else if (t is java.io.IOException && TransferNetworkMonitor.activeNetworkHandle(ctx) != startNetwork) {
            // The network this run used went away (e.g. Wi-Fi replaced cellular): wait for a
            // network, then restart the upload from byte 0.
            pauseForNetworkPolicy(transferId, runToken)
            cleanupScope.launch { handleNetworkPolicyChanged(TransferNetworkMonitor.currentSnapshot(ctx)) }
            TransferRunOutcome.PAUSED_NETWORK
          } else {
            failTask(transferId, t.message ?: t.javaClass.simpleName, errorCode = null)
            onNotificationSnapshot(snapshotFor(key, title, 0L, record.bytesTotal, TransferNotificationState.FAILED))
            TransferRunOutcome.FAILED
          }
      }
    } finally {
      runStopReasons.remove(runToken)
      interruptedRuns.remove(runToken)
      activeConnections.remove(transferId, connection)
      runCatching { connection?.disconnect() }
      synchronized(lock) {
        if (runTokens[transferId] == runToken) {
          val state = records[transferId]?.state
          if (state != UploadState.PENDING && state != UploadState.UPLOADING) {
            runTokens.remove(transferId)
          }
        }
      }
    }
  }

  // MARK: - Part uploads (#69)

  /**
   * Sends the parts not yet accepted, one after another, each as a raw body read from its byte range
   * of the source file. Every accepted part is saved before the next one starts. Interruptions throw,
   * and [executeTransfer] maps them to a pause, stop, or reschedule; the accepted parts stay saved.
   */
  private suspend fun executeParts(
    record: PersistedUploadRecord,
    sourceFile: File,
    runToken: String,
    isHarnessCancelled: () -> Boolean,
    onNotificationSnapshot: (TransferNotificationSnapshot) -> Unit,
  ): TransferRunOutcome {
    val transferId = record.id
    val key = TransferKey(TransferKind.UPLOAD, transferId)
    val title = sourceFile.name
    val partUrls = record.partUrls ?: throw IllegalStateException("Part upload $transferId has no part URLs")
    val fileLength = sourceFile.length()
    if (fileLength != record.bytesTotal) {
      throw IOException("Upload source file changed size since the upload started ($fileLength bytes, expected ${record.bytesTotal})")
    }
    val partSize = record.partSize ?: resolvePartSize(fileLength, partUrls.size, null)

    var parts = record.parts
    var accepted = parts.sumOf { it.bytes.toLong() }
    var shouldEmitBegin = false
    synchronized(lock) {
      records[transferId]?.let {
        it.state = UploadState.UPLOADING
        it.pauseReason = null
        it.error = null
        it.bytesUploaded = accepted
        it.bytesTotal = fileLength
        if (!it.hasBegun) {
          it.hasBegun = true
          shouldEmitBegin = true
        }
        savePersistedRecordsLocked()
      }
    }
    emitStateChange(transferId, UploadState.UPLOADING)
    if (shouldEmitBegin) emitBegin(UploadBeginEvent(id = transferId, expectedBytes = fileLength.toDouble()))
    onNotificationSnapshot(snapshotFor(key, title, accepted, fileLength, TransferNotificationState.ACTIVE))

    val checkInterrupted: suspend () -> Unit = {
      if (!currentCoroutineContext().isActive || isHarnessCancelled() || runStopReasons.containsKey(runToken)) {
        throw CancellationException("Upload interrupted: ${runStopReasons[runToken]}")
      }
    }
    // Progress is combined across parts: accepted parts plus the bytes sent of the part in flight.
    var lastEmitTime = 0L
    var lastEmittedBytes = accepted
    var hasEmitted = false
    val reportProgress: (Long, Boolean) -> Unit = { combined, force ->
      val now = SystemClock.elapsedRealtime()
      val elapsedOk = !hasEmitted || (now - lastEmitTime) >= BackgroundDownloaderEngine.uploadProgressIntervalMs()
      val bytesOk = (combined - lastEmittedBytes) >= BackgroundDownloaderEngine.uploadProgressMinBytes()
      if ((force && combined != lastEmittedBytes) || (elapsedOk && bytesOk && combined > lastEmittedBytes)) {
        hasEmitted = true
        lastEmitTime = now
        lastEmittedBytes = combined
        // A pause or stop can land between two writes; a paused part upload reports no more progress.
        if (updateBytes(transferId, combined)) {
          emitProgress(transferId, combined, fileLength)
          onNotificationSnapshot(snapshotFor(key, title, combined, fileLength, TransferNotificationState.ACTIVE))
        }
      }
    }

    // Accepted parts are a prefix of the part list, so the next part is the first one not saved.
    for (index in parts.size until partUrls.size) {
      checkInterrupted()
      val offset = index.toLong() * partSize
      val length = minOf(partSize, fileLength - offset)
      val conn =
        (URL(partUrls[index]).openConnection() as HttpURLConnection).apply {
          requestMethod = record.method.stringValue
          doOutput = true
          doInput = true
          useCaches = false
          connectTimeout = CONNECT_TIMEOUT_MS
          readTimeout = READ_TIMEOUT_MS
          setFixedLengthStreamingMode(length)
          var hasContentType = false
          for ((name, value) in record.headers) {
            if (name.equals("content-type", ignoreCase = true)) hasContentType = true
            setRequestProperty(name, value)
          }
          if (!hasContentType) setRequestProperty("Content-Type", record.mimeType ?: "application/octet-stream")
        }
      activeConnections[transferId] = conn
      try {
        var sent = 0L
        conn.outputStream.use { output ->
          FileInputStream(sourceFile).use { input ->
            input.channel.position(offset)
            copyRange(input, output, length, checkInterrupted) { written ->
              sent += written
              reportProgress(accepted + sent, false)
            }
          }
          output.flush()
        }
        checkInterrupted()
        val responseCode = conn.responseCode
        val responseHeaders = extractHeaders(conn)
        val responseBody = readResponseBody(if (responseCode >= 400) conn.errorStream else conn.inputStream)
        if (responseCode !in 200..299) {
          checkInterrupted()
          failTask(
            transferId,
            "HTTP $responseCode error for part ${index + 1} of upload $transferId",
            errorCode = responseCode,
            responseCode = responseCode,
            responseBody = responseBody,
            responseHeaders = responseHeaders,
          )
          onNotificationSnapshot(snapshotFor(key, title, accepted, fileLength, TransferNotificationState.FAILED))
          return TransferRunOutcome.FAILED
        }
        // The server accepted the part: save it before anything else, so no restart sends it again.
        val part =
          UploadPartResult(
            partNumber = (index + 1).toDouble(),
            responseCode = responseCode.toDouble(),
            responseBody = responseBody,
            responseHeaders = responseHeaders,
            bytes = length.toDouble(),
          )
        parts = parts + part
        accepted += length
        synchronized(lock) {
          records[transferId]?.let {
            it.parts = parts
            it.bytesUploaded = accepted
            savePersistedRecordsLocked()
          }
        }
      } finally {
        activeConnections.remove(transferId, conn)
        runCatching { conn.disconnect() }
      }
    }
    checkInterrupted()

    reportProgress(fileLength, true)
    val last = parts.last()
    synchronized(lock) {
      records[transferId]?.let {
        it.state = UploadState.DONE
        it.bytesUploaded = fileLength
        it.bytesTotal = fileLength
        it.parts = parts
        it.responseCode = last.responseCode.toInt()
        it.responseBody = last.responseBody
        it.responseHeaders = last.responseHeaders
        it.error = null
        it.errorCode = null
        it.finishedAt = System.currentTimeMillis()
        pruneTerminalRecordsLocked()
        savePersistedRecordsLocked()
      }
    }
    emitStateChange(transferId, UploadState.DONE)
    emitComplete(
      UploadCompleteEvent(
        id = transferId,
        responseCode = last.responseCode,
        responseBody = last.responseBody,
        responseHeaders = last.responseHeaders,
        bytesUploaded = fileLength.toDouble(),
        bytesTotal = fileLength.toDouble(),
        parts = parts.toTypedArray(),
      )
    )
    onNotificationSnapshot(snapshotFor(key, title, fileLength, fileLength, TransferNotificationState.DONE))
    return TransferRunOutcome.COMPLETED
  }

  /**
   * Bytes per part, checked against the file size: the parts must cover the file exactly, every part
   * non-empty and only the last one shorter. Defaults to the file size over the part count, rounded up.
   */
  private fun resolvePartSize(fileSize: Long, partCount: Int, requested: Double?): Long {
    if (requested != null && (requested <= 0.0 || requested % 1.0 != 0.0 || requested > Long.MAX_VALUE.toDouble())) {
      throw IllegalArgumentException("Upload partSize must be a positive integer (received $requested)")
    }
    if (fileSize <= 0L) throw IllegalArgumentException("Part upload source file is empty")
    val size = requested?.toLong() ?: ceilDiv(fileSize, partCount.toLong())
    val needed = ceilDiv(fileSize, size)
    if (needed != partCount.toLong()) {
      throw IllegalArgumentException(
        "Upload parts do not cover the file exactly: $fileSize bytes in parts of $size bytes need $needed part URLs, not $partCount"
      )
    }
    return size
  }

  private fun ceilDiv(a: Long, b: Long): Long = a / b + (if (a % b == 0L) 0L else 1L)

  private suspend fun copyRange(
    input: InputStream,
    output: OutputStream,
    length: Long,
    checkInterrupted: suspend () -> Unit,
    onBytes: (Long) -> Unit,
  ) {
    val buffer = ByteArray(BUFFER_SIZE)
    var remaining = length
    while (remaining > 0L) {
      checkInterrupted()
      val read = input.read(buffer, 0, minOf(buffer.size.toLong(), remaining).toInt())
      if (read == -1) throw IOException("Upload source file ended before the part was sent")
      output.write(buffer, 0, read)
      remaining -= read
      onBytes(read.toLong())
    }
  }

  // MARK: - Network policy auto-pause & auto-resume

  private fun handleNetworkPolicyChanged(snapshot: NetworkPolicySnapshot) {
    val ctx = appContext
    val paused = ArrayList<String>()
    val resumed = ArrayList<String>()
    val toSchedule = ArrayList<TransferWorkDescriptor>()
    synchronized(lock) {
      var dirty = false
      for (record in records.values) {
        val active = record.state == UploadState.UPLOADING || record.state == UploadState.PENDING
        if (active && snapshot.violatesPolicy(record.isAllowedOverMetered, record.isAllowedOverRoaming)) {
          runTokens.remove(record.id)?.let { runStopReasons[it] = UploadStopReason.NETWORK_POLICY }
          record.state = UploadState.PAUSED
          record.pauseReason = UploadPauseReason.NETWORK_POLICY
          dropPartInFlightLocked(record)
          paused.add(record.id)
          dirty = true
        } else if (
          record.state == UploadState.PAUSED &&
            record.pauseReason == UploadPauseReason.NETWORK_POLICY &&
            snapshot.allowsResume(record.isAllowedOverMetered, record.isAllowedOverRoaming)
        ) {
          resetForRestartLocked(record)
          record.state = UploadState.PENDING
          record.pauseReason = null
          claimRunLocked(record)?.let(toSchedule::add)
          resumed.add(record.id)
          dirty = true
        }
      }
      if (dirty) savePersistedRecordsLocked()
    }
    for (id in paused) {
      disconnectConnectionAsync(id)
      BackgroundTransferHarness.cancelTransfer(ctx, TransferKey(TransferKind.UPLOAD, id))
      notifyRecord(id, TransferNotificationState.PAUSED)
      emitStateChange(id, UploadState.PAUSED)
    }
    for (id in resumed) emitStateChange(id, UploadState.PENDING)
    for (descriptor in toSchedule) BackgroundTransferHarness.scheduleTransfer(ctx, descriptor)
  }

  private fun pauseForNetworkPolicy(id: String, runToken: String) {
    var shouldEmit = false
    synchronized(lock) {
      val record = records[id] ?: return
      if (runTokens[id] == runToken) runTokens.remove(id)
      shouldEmit = record.state != UploadState.PAUSED
      record.state = UploadState.PAUSED
      record.pauseReason = UploadPauseReason.NETWORK_POLICY
      record.error = null
      dropPartInFlightLocked(record)
      savePersistedRecordsLocked()
    }
    notifyRecord(id, TransferNotificationState.PAUSED)
    if (shouldEmit) emitStateChange(id, UploadState.PAUSED)
  }

  // MARK: - Helpers

  private fun claimRunLocked(record: PersistedUploadRecord): TransferWorkDescriptor? {
    if (runTokens.containsKey(record.id)) return null
    runTokens[record.id] = UUID.randomUUID().toString()
    return buildDescriptor(record)
  }

  private fun resetForRestartLocked(record: PersistedUploadRecord) {
    // A part upload keeps its accepted parts and restarts at the first part not yet accepted.
    record.bytesUploaded = 0L
    dropPartInFlightLocked(record)
    record.error = null
    record.errorCode = null
    record.responseCode = null
    record.responseBody = null
    record.responseHeaders = null
    record.finishedAt = null
  }

  private fun buildDescriptor(record: PersistedUploadRecord): TransferWorkDescriptor =
    TransferWorkDescriptor(
      key = TransferKey(TransferKind.UPLOAD, record.id),
      estimatedDownloadBytes = 0L,
      estimatedUploadBytes = if (record.bytesTotal > 0L) record.bytesTotal else TransferWorkDescriptor.DEFAULT_ESTIMATED_BYTES,
      isAllowedOverMetered = record.isAllowedOverMetered,
      isAllowedOverRoaming = record.isAllowedOverRoaming,
    )

  private fun snapshotFor(
    key: TransferKey,
    title: String,
    sent: Long,
    total: Long,
    state: TransferNotificationState,
  ) = TransferNotificationSnapshot(key = key, title = title, bytesTransferred = sent, bytesTotal = total, state = state)

  private fun notificationSnapshot(record: PersistedUploadRecord, state: TransferNotificationState) =
    snapshotFor(TransferKey(TransferKind.UPLOAD, record.id), File(record.source).name, record.bytesUploaded, record.bytesTotal, state)

  /** Tells the notification provider about a pause, which ends the run without a final snapshot. */
  private fun notifyRecord(id: String, state: TransferNotificationState) {
    val snapshot = synchronized(lock) { records[id]?.let { notificationSnapshot(it, state) } } ?: return
    TransferNotificationProvider.notifyTransferUpdate(appContext, snapshot)
  }

  private fun buildMultipartFraming(record: PersistedUploadRecord): MultipartFraming {
    val boundary = "NitroBoundary-${UUID.randomUUID()}"
    val preamble = StringBuilder()
    for ((name, value) in (record.parameters ?: emptyMap()).toSortedMap()) {
      preamble.append("--").append(boundary).append("\r\n")
      preamble.append("Content-Disposition: form-data; name=\"").append(escapeDisposition(name)).append("\"\r\n\r\n")
      preamble.append(value).append("\r\n")
    }
    val fileName = File(record.source).name
    preamble.append("--").append(boundary).append("\r\n")
    preamble
      .append("Content-Disposition: form-data; name=\"")
      .append(escapeDisposition(record.fieldName ?: "file"))
      .append("\"; filename=\"")
      .append(escapeDisposition(fileName))
      .append("\"\r\n")
    preamble.append("Content-Type: ").append(record.mimeType ?: "application/octet-stream").append("\r\n\r\n")
    return MultipartFraming(
      boundary = boundary,
      preamble = preamble.toString().toByteArray(Charsets.UTF_8),
      epilogue = "\r\n--$boundary--\r\n".toByteArray(Charsets.UTF_8),
    )
  }

  private fun escapeDisposition(raw: String): String =
    raw.replace("\r", "").replace("\n", "").replace("\"", "%22")

  private suspend fun copyBody(
    input: InputStream,
    output: OutputStream,
    checkInterrupted: suspend () -> Unit,
    onBytes: (Long) -> Unit,
  ) {
    val buffer = ByteArray(BUFFER_SIZE)
    while (true) {
      checkInterrupted()
      val read = input.read(buffer)
      if (read == -1) break
      output.write(buffer, 0, read)
      onBytes(read.toLong())
    }
  }

  private fun readResponseBody(stream: InputStream?): String {
    if (stream == null) return ""
    return stream.use { input ->
      val out = ByteArrayOutputStream()
      val buffer = ByteArray(8 * 1024)
      while (out.size() < MAX_RESPONSE_BODY_BYTES) {
        val read = input.read(buffer)
        if (read == -1) break
        out.write(buffer, 0, minOf(read, MAX_RESPONSE_BODY_BYTES - out.size()))
      }
      out.toString(Charsets.UTF_8.name())
    }
  }

  private fun failTask(
    id: String,
    message: String,
    errorCode: Int?,
    responseCode: Int? = null,
    responseBody: String? = null,
    responseHeaders: Map<String, String>? = null,
  ) {
    synchronized(lock) {
      records[id]?.let {
        it.state = UploadState.FAILED
        it.error = message
        it.errorCode = errorCode
        it.responseCode = responseCode
        it.responseBody = responseBody
        it.responseHeaders = responseHeaders
        it.pauseReason = null
        it.finishedAt = System.currentTimeMillis()
        // A part upload keeps its accepted parts; only the part in flight is lost.
        dropPartInFlightLocked(it)
        pruneTerminalRecordsLocked()
        savePersistedRecordsLocked()
      }
    }
    emitStateChange(id, UploadState.FAILED)
    emitError(
      UploadErrorEvent(
        id = id,
        error = message,
        errorCode = errorCode?.toDouble(),
        responseCode = responseCode?.toDouble(),
        responseBody = responseBody,
      )
    )
  }

  /** Records progress; returns false for a part upload that is no longer running, whose bytes stay at its accepted parts. */
  private fun updateBytes(id: String, sent: Long): Boolean =
    synchronized(lock) {
      val record = records[id] ?: return false
      if (record.uploadType == UploadType.PARTS && record.state != UploadState.UPLOADING) return false
      record.bytesUploaded = sent
      true
    }

  /** A part upload that is not running counts only its accepted parts: the part in flight is sent again. */
  private fun dropPartInFlightLocked(record: PersistedUploadRecord) {
    if (record.uploadType == UploadType.PARTS) record.bytesUploaded = record.parts.sumOf { it.bytes.toLong() }
  }

  private fun pruneTerminalRecordsLocked() {
    val terminal = records.values.filter { it.state == UploadState.DONE || it.state == UploadState.FAILED }
    val overflow = terminal.size - MAX_RETAINED_TERMINAL_RECORDS
    if (overflow <= 0) return
    terminal.sortedBy { it.finishedAt ?: 0L }.take(overflow).forEach { records.remove(it.id) }
  }

  private fun disconnectConnectionAsync(id: String) {
    val conn = activeConnections.remove(id) ?: return
    cleanupScope.launch { runCatching { conn.disconnect() } }
  }

  private fun normalizeFilePath(raw: String): String {
    val trimmed = raw.trim()
    return if (trimmed.startsWith("file://", ignoreCase = true)) {
      val stripped = trimmed.substring(7).trim()
      runCatching { java.net.URLDecoder.decode(stripped.replace("+", "%2B"), "UTF-8") }.getOrDefault(stripped)
    } else {
      trimmed
    }
  }

  private fun extractHeaders(connection: HttpURLConnection): Map<String, String> {
    val result = LinkedHashMap<String, String>()
    for ((name, values) in connection.headerFields) {
      if (name != null && !values.isNullOrEmpty()) {
        result[name.lowercase()] = values.joinToString(", ")
      }
    }
    return result
  }

  private fun toSnapshot(record: PersistedUploadRecord): NativeUploadTaskSnapshot =
    NativeUploadTaskSnapshot(
      id = record.id,
      url = record.url,
      source = record.source,
      method = record.method,
      uploadType = record.uploadType,
      state = record.state,
      bytesUploaded = record.bytesUploaded.toDouble(),
      bytesTotal = record.bytesTotal.toDouble(),
      responseCode = record.responseCode?.toDouble(),
      responseBody = record.responseBody,
      responseHeaders = record.responseHeaders,
      parts = if (record.uploadType == UploadType.PARTS) record.parts.toTypedArray() else null,
      metadata = record.metadata,
      error = record.error,
      errorCode = record.errorCode?.toDouble(),
    )

  // MARK: - Atomic JSON persistence (ADR 0001)

  private fun recordsFile(): File {
    val dir = File(appContext.filesDir, "nitro-background-downloader").apply { mkdirs() }
    return File(dir, "uploads.json")
  }

  private fun JSONObject.optStringOrNull(name: String): String? = if (isNull(name)) null else optString(name)

  private fun JSONObject.optIntOrNull(name: String): Int? = if (isNull(name)) null else optInt(name)

  private fun JSONObject.toStringMap(): Map<String, String> {
    val map = LinkedHashMap<String, String>()
    val keys = keys()
    while (keys.hasNext()) {
      val k = keys.next()
      map[k] = optString(k, "")
    }
    return map
  }

  private fun Map<String, String>.toJson(): JSONObject {
    val obj = JSONObject()
    for ((k, v) in this) obj.put(k, v)
    return obj
  }

  private fun UploadPartResult.toJson(): JSONObject =
    JSONObject()
      .put("partNumber", partNumber.toInt())
      .put("responseCode", responseCode.toInt())
      .put("responseBody", responseBody)
      .put("responseHeaders", responseHeaders.toJson())
      .put("bytes", bytes.toLong())

  private fun JSONArray.toPartResults(): List<UploadPartResult> =
    List(length()) { index ->
      val part = getJSONObject(index)
      UploadPartResult(
        partNumber = part.getInt("partNumber").toDouble(),
        responseCode = part.getInt("responseCode").toDouble(),
        responseBody = part.optString("responseBody", ""),
        responseHeaders = part.optJSONObject("responseHeaders")?.toStringMap() ?: emptyMap(),
        bytes = part.getLong("bytes").toDouble(),
      )
    }

  private fun loadPersistedRecordsLocked() {
    val file = runCatching { recordsFile() }.getOrNull() ?: return
    if (!file.exists()) return
    runCatching {
      val array = JSONArray(file.readText())
      for (i in 0 until array.length()) {
        val obj = array.getJSONObject(i)
        val id = obj.getString("id")
        records[id] =
          PersistedUploadRecord(
            id = id,
            url = obj.getString("url"),
            source = obj.getString("source"),
            method = UploadMethod.fromString(obj.optString("method", "POST")) ?: UploadMethod.POST,
            uploadType = UploadType.fromString(obj.optString("uploadType", "raw")) ?: UploadType.RAW,
            headers = obj.optJSONObject("headers")?.toStringMap() ?: emptyMap(),
            mimeType = obj.optStringOrNull("mimeType"),
            fieldName = obj.optStringOrNull("fieldName"),
            parameters = obj.optJSONObject("parameters")?.toStringMap(),
            partUrls = obj.optJSONArray("partUrls")?.let { arr -> List(arr.length()) { arr.getString(it) } },
            partSize = if (obj.isNull("partSize")) null else obj.optLong("partSize"),
            metadata = obj.optStringOrNull("metadata"),
            isAllowedOverMetered = obj.optBoolean("isAllowedOverMetered", true),
            isAllowedOverRoaming = obj.optBoolean("isAllowedOverRoaming", true),
            state = UploadState.fromString(obj.optString("state", "PAUSED")) ?: UploadState.PAUSED,
            bytesUploaded = obj.optLong("bytesUploaded", 0L),
            bytesTotal = obj.optLong("bytesTotal", -1L),
            responseCode = obj.optIntOrNull("responseCode"),
            responseBody = obj.optStringOrNull("responseBody"),
            responseHeaders = obj.optJSONObject("responseHeaders")?.toStringMap(),
            parts = obj.optJSONArray("parts")?.toPartResults() ?: emptyList(),
            error = obj.optStringOrNull("error"),
            errorCode = obj.optIntOrNull("errorCode"),
            hasBegun = obj.optBoolean("hasBegun", false),
            pauseReason =
              obj.optStringOrNull("pauseReason")?.let { raw ->
                runCatching { UploadPauseReason.valueOf(raw) }.getOrNull()
              },
            finishedAt = if (obj.isNull("finishedAt")) null else obj.optLong("finishedAt"),
          )
      }
    }
  }

  private fun savePersistedRecordsLocked() {
    val result = runCatching {
      val array = JSONArray()
      for (record in records.values) {
        array.put(
          JSONObject()
            .put("id", record.id)
            .put("url", record.url)
            .put("source", record.source)
            .put("method", record.method.stringValue)
            .put("uploadType", record.uploadType.stringValue)
            .put("headers", record.headers.toJson())
            .put("mimeType", record.mimeType ?: JSONObject.NULL)
            .put("fieldName", record.fieldName ?: JSONObject.NULL)
            .put("parameters", record.parameters?.toJson() ?: JSONObject.NULL)
            .put("partUrls", record.partUrls?.let { JSONArray(it) } ?: JSONObject.NULL)
            .put("partSize", record.partSize ?: JSONObject.NULL)
            .put("parts", JSONArray(record.parts.map { it.toJson() }))
            .put("metadata", record.metadata ?: JSONObject.NULL)
            .put("isAllowedOverMetered", record.isAllowedOverMetered)
            .put("isAllowedOverRoaming", record.isAllowedOverRoaming)
            .put("state", record.state.stringValue)
            .put("bytesUploaded", record.bytesUploaded)
            .put("bytesTotal", record.bytesTotal)
            .put("responseCode", record.responseCode ?: JSONObject.NULL)
            .put("responseBody", record.responseBody ?: JSONObject.NULL)
            .put("responseHeaders", record.responseHeaders?.toJson() ?: JSONObject.NULL)
            .put("error", record.error ?: JSONObject.NULL)
            .put("errorCode", record.errorCode ?: JSONObject.NULL)
            .put("hasBegun", record.hasBegun)
            .put("pauseReason", record.pauseReason?.name ?: JSONObject.NULL)
            .put("finishedAt", record.finishedAt ?: JSONObject.NULL)
        )
      }
      val file = recordsFile()
      val tmp = File(file.parentFile, "uploads.json.tmp")
      val text = array.toString()
      tmp.writeText(text)
      if (!tmp.renameTo(file)) {
        file.writeText(text)
        tmp.delete()
      }
    }
    // uploads.json is untouched when the temp write fails, so the in-memory records stay the source
    // of truth until a retry succeeds. Drop the partial temp file so it doesn't hold space.
    persistPending = result.isFailure
    if (result.isFailure) {
      runCatching { File(recordsFile().parentFile, "uploads.json.tmp").delete() }
    }
  }

  // MARK: - Event emission (always callAndForget for background-thread safety)

  private fun emitBegin(event: UploadBeginEvent) {
    for (listener in beginListeners.values.toList()) runCatching { listener.callAndForget(event) }
  }

  private fun emitProgress(id: String, sent: Long, total: Long) {
    val percent = if (total > 0L) (sent.toDouble() / total.toDouble()).coerceIn(0.0, 1.0) else -1.0
    val event = UploadProgressEvent(id = id, bytesUploaded = sent.toDouble(), bytesTotal = total.toDouble(), percent = percent)
    for (listener in progressListeners.values.toList()) runCatching { listener.callAndForget(event) }
  }

  private fun emitComplete(event: UploadCompleteEvent) {
    for (listener in completeListeners.values.toList()) runCatching { listener.callAndForget(event) }
  }

  private fun emitError(event: UploadErrorEvent) {
    for (listener in errorListeners.values.toList()) runCatching { listener.callAndForget(event) }
  }

  private fun emitStateChange(id: String, state: UploadState) {
    val event = UploadStateChangeEvent(id = id, state = state)
    for (listener in stateChangeListeners.values.toList()) runCatching { listener.callAndForget(event) }
  }
}
