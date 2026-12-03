package com.margelo.nitro.backgrounddownloader

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.SystemClock
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callAndForget
import com.margelo.nitro.renderer.AndroidHost
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import org.json.JSONArray
import org.json.JSONObject

private data class PersistedDownloadRecord(
  val id: String,
  val url: String,
  val destination: String,
  var headers: Map<String, String>,
  var metadata: String?,
  var allowsCellularAccess: Boolean,
  var priority: DownloadPriority,
  var state: DownloadState,
  var bytesDownloaded: Long,
  var bytesTotal: Long,
  var statusCode: Int?,
  var error: String?,
)

private enum class StopReason {
  PAUSE,
  CANCEL,
}

object BackgroundDownloaderEngine {
  private const val BUFFER_SIZE = 32 * 1024
  private const val CONNECT_TIMEOUT_MS = 30_000
  private const val READ_TIMEOUT_MS = 60_000
  private const val PART_SUFFIX = ".nitrodownload.part"

  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  private val lock = Any()
  private val loaded = AtomicBoolean(false)

  private var allowsCellularAccess: Boolean = true
  private var progressIntervalMs: Long = 250L
  private var maxConcurrentDownloads: Int = 4
  private var defaultHeaders: Map<String, String> = emptyMap()
  @Volatile private var concurrencyGate = Semaphore(4)

  private val records = LinkedHashMap<String, PersistedDownloadRecord>()
  private val activeJobs = ConcurrentHashMap<String, Job>()
  private val stopReasons = ConcurrentHashMap<String, StopReason>()

  private val beginListeners = ConcurrentHashMap<String, Callback<(DownloadBeginEvent) -> Unit>>()
  private val progressListeners = ConcurrentHashMap<String, Callback<(DownloadProgressEvent) -> Unit>>()
  private val completeListeners = ConcurrentHashMap<String, Callback<(DownloadCompleteEvent) -> Unit>>()
  private val errorListeners = ConcurrentHashMap<String, Callback<(DownloadErrorEvent) -> Unit>>()
  private val stateChangeListeners = ConcurrentHashMap<String, Callback<(DownloadStateChangeEvent) -> Unit>>()

  private val appContext: Context
    get() = AndroidHost.context.applicationContext

  private fun ensureLoaded() {
    if (loaded.compareAndSet(false, true)) {
      synchronized(lock) {
        loadPersistedRecordsLocked()
      }
    }
  }

  fun configure(config: NativeDownloaderConfig) {
    ensureLoaded()
    synchronized(lock) {
      config.allowsCellularAccess?.let { allowsCellularAccess = it }
      config.progressIntervalMs?.let { interval ->
        if (interval >= 0.0) progressIntervalMs = interval.toLong()
      }
      config.maxConcurrentDownloads?.let { maxConcurrent ->
        val permits = maxConcurrent.toInt().coerceAtLeast(1)
        if (permits != maxConcurrentDownloads) {
          maxConcurrentDownloads = permits
          if (activeJobs.isEmpty()) {
            concurrencyGate = Semaphore(permits)
          }
        }
      }
      config.headers?.let { defaultHeaders = HashMap(it) }
    }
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

  fun startDownload(request: NativeDownloadRequest): DownloadTaskSnapshot {
    ensureLoaded()
    val trimmedUrl = request.url.trim()
    if (!trimmedUrl.startsWith("http://", ignoreCase = true) && !trimmedUrl.startsWith("https://", ignoreCase = true)) {
      throw IllegalArgumentException("Invalid download URL: ${request.url}")
    }

    val snapshot: DownloadTaskSnapshot
    synchronized(lock) {
      activeJobs.remove(request.id)?.let { existingJob ->
        stopReasons[request.id] = StopReason.CANCEL
        existingJob.cancel()
      }
      stopReasons.remove(request.id)

      val mergedHeaders = LinkedHashMap<String, String>()
      mergedHeaders.putAll(defaultHeaders)
      request.headers?.let { mergedHeaders.putAll(it) }

      val record =
        PersistedDownloadRecord(
          id = request.id,
          url = trimmedUrl,
          destination = request.destination,
          headers = mergedHeaders,
          metadata = request.metadata,
          allowsCellularAccess = request.allowsCellularAccess ?: allowsCellularAccess,
          priority = request.priority ?: DownloadPriority.NORMAL,
          state = DownloadState.PENDING,
          bytesDownloaded = 0L,
          bytesTotal = -1L,
          statusCode = null,
          error = null,
        )
      partFileFor(record.destination).delete()
      records[request.id] = record
      savePersistedRecordsLocked()
      snapshot = toSnapshot(record)
    }

    emitStateChange(request.id, DownloadState.PENDING)
    launchTransfer(request.id)
    return snapshot
  }

  fun pauseDownload(id: String) {
    ensureLoaded()
    val jobToCancel: Job?
    var shouldEmit = false
    synchronized(lock) {
      val record = records[id] ?: throw IllegalArgumentException("Download task not found: $id")
      if (record.state == DownloadState.PAUSED) {
        return
      }
      stopReasons[id] = StopReason.PAUSE
      jobToCancel = activeJobs.remove(id)
      val part = partFileFor(record.destination)
      if (part.exists()) {
        record.bytesDownloaded = part.length()
      }
      record.state = DownloadState.PAUSED
      record.error = null
      savePersistedRecordsLocked()
      shouldEmit = true
    }
    jobToCancel?.cancel()
    if (shouldEmit) {
      emitStateChange(id, DownloadState.PAUSED)
    }
  }

  fun resumeDownload(id: String) {
    ensureLoaded()
    synchronized(lock) {
      val record = records[id] ?: throw IllegalArgumentException("Download task not found: $id")
      if (activeJobs[id]?.isActive == true) {
        return
      }
      stopReasons.remove(id)
      record.state = DownloadState.PENDING
      record.error = null
      savePersistedRecordsLocked()
    }
    emitStateChange(id, DownloadState.PENDING)
    launchTransfer(id)
  }

  fun cancelDownload(id: String) {
    ensureLoaded()
    val jobToCancel: Job?
    var destinationToClean: String? = null
    synchronized(lock) {
      stopReasons[id] = StopReason.CANCEL
      jobToCancel = activeJobs.remove(id)
      val removed = records.remove(id)
      destinationToClean = removed?.destination
      savePersistedRecordsLocked()
    }
    jobToCancel?.cancel()
    destinationToClean?.let { dest ->
      runCatching { partFileFor(dest).delete() }
    }
    emitStateChange(id, DownloadState.CANCELLED)
  }

  fun getDownload(id: String): DownloadTaskSnapshot? {
    ensureLoaded()
    synchronized(lock) {
      return records[id]?.let(::toSnapshot)
    }
  }

  fun checkForExistingDownloads(): Array<DownloadTaskSnapshot> {
    ensureLoaded()
    synchronized(lock) {
      var dirty = false
      for (record in records.values) {
        val hasLiveJob = activeJobs[record.id]?.isActive == true
        if (!hasLiveJob && (record.state == DownloadState.RUNNING || record.state == DownloadState.PENDING)) {
          val part = partFileFor(record.destination)
          record.bytesDownloaded = if (part.exists()) part.length() else 0L
          record.state = DownloadState.PAUSED
          dirty = true
        }
      }
      if (dirty) {
        savePersistedRecordsLocked()
      }
      return records.values
        .filter { it.state != DownloadState.CANCELLED }
        .map(::toSnapshot)
        .toTypedArray()
    }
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

  // MARK: - Transfer Execution

  private fun launchTransfer(id: String) {
    val job =
      scope.launch {
        concurrencyGate.withPermit {
          executeTransfer(id)
        }
      }
    activeJobs[id] = job
  }

  private fun executeTransfer(id: String) {
    val recordCopy =
      synchronized(lock) {
        val current = records[id] ?: return
        current.state = DownloadState.RUNNING
        current.error = null
        savePersistedRecordsLocked()
        current.copy()
      }

    emitStateChange(id, DownloadState.RUNNING)

    if (!recordCopy.allowsCellularAccess && isCellularActive()) {
      failTask(id, "Cellular downloads are disabled for download $id", null)
      return
    }

    val destinationFile = File(recordCopy.destination)
    val partFile = partFileFor(recordCopy.destination)
    destinationFile.parentFile?.mkdirs()

    var connection: HttpURLConnection? = null
    try {
      var resumeOffset = if (partFile.exists()) partFile.length() else 0L
      connection = openConnection(recordCopy, resumeOffset)
      var responseCode = connection.responseCode

      // If server rejects the Range offset (416), restart cleanly from byte 0.
      if (responseCode == HttpURLConnection.HTTP_ENTITY_TOO_LARGE || responseCode == 416) {
        connection.disconnect()
        partFile.delete()
        resumeOffset = 0L
        connection = openConnection(recordCopy, 0L)
        responseCode = connection.responseCode
      }

      if (responseCode !in 200..299) {
        failTask(id, "HTTP $responseCode error for download $id", responseCode)
        return
      }

      val isPartial = responseCode == HttpURLConnection.HTTP_PARTIAL && resumeOffset > 0L
      val append = isPartial
      if (!append) {
        resumeOffset = 0L
      }

      val responseHeaders = extractHeaders(connection)
      val contentLength = connection.contentLengthLong
      val totalBytes = resolveTotalBytes(responseHeaders["content-range"], contentLength, resumeOffset, isPartial)

      synchronized(lock) {
        records[id]?.let {
          it.statusCode = responseCode
          it.bytesDownloaded = resumeOffset
          it.bytesTotal = totalBytes
          savePersistedRecordsLocked()
        }
      }

      emitBegin(
        DownloadBeginEvent(
          id = id,
          expectedBytes = totalBytes.toDouble(),
          statusCode = responseCode.toDouble(),
          headers = responseHeaders,
        )
      )

      var bytesWritten = resumeOffset
      var lastEmitTime = 0L
      val buffer = ByteArray(BUFFER_SIZE)

      connection.inputStream.use { input ->
        FileOutputStream(partFile, append).use { output ->
          while (true) {
            if (!scope.isActive || stopReasons.containsKey(id)) {
              throw CancellationException("Transfer stopped: ${stopReasons[id]}")
            }
            val read = input.read(buffer)
            if (read == -1) break
            output.write(buffer, 0, read)
            bytesWritten += read

            val now = SystemClock.elapsedRealtime()
            val interval = progressIntervalMs
            if (now - lastEmitTime >= interval) {
              lastEmitTime = now
              updateBytes(id, bytesWritten, totalBytes)
              emitProgress(id, bytesWritten, totalBytes)
            }
          }
          output.flush()
        }
      }

      if (stopReasons.containsKey(id)) {
        throw CancellationException("Transfer stopped before finalize")
      }

      val finalTotal = if (totalBytes > 0L) totalBytes else bytesWritten
      emitProgress(id, bytesWritten, finalTotal)

      if (destinationFile.exists() && !destinationFile.delete()) {
        throw IOException("Could not replace existing destination file: ${destinationFile.absolutePath}")
      }
      if (!partFile.renameTo(destinationFile)) {
        partFile.copyTo(destinationFile, overwrite = true)
        partFile.delete()
      }

      synchronized(lock) {
        activeJobs.remove(id)
        records[id]?.let {
          it.state = DownloadState.COMPLETED
          it.bytesDownloaded = bytesWritten
          it.bytesTotal = finalTotal
          it.statusCode = responseCode
          it.error = null
          savePersistedRecordsLocked()
        }
      }

      emitComplete(
        DownloadCompleteEvent(
          id = id,
          location = destinationFile.absolutePath,
          bytesDownloaded = bytesWritten.toDouble(),
          bytesTotal = finalTotal.toDouble(),
        )
      )
      emitStateChange(id, DownloadState.COMPLETED)
    } catch (_: CancellationException) {
      val reason = stopReasons.remove(id)
      activeJobs.remove(id)
      if (reason == StopReason.CANCEL) {
        runCatching { partFile.delete() }
      } else if (reason == StopReason.PAUSE) {
        synchronized(lock) {
          records[id]?.let {
            it.bytesDownloaded = if (partFile.exists()) partFile.length() else it.bytesDownloaded
            it.state = DownloadState.PAUSED
            savePersistedRecordsLocked()
          }
        }
      }
    } catch (t: Throwable) {
      val reason = stopReasons.remove(id)
      activeJobs.remove(id)
      if (reason == StopReason.PAUSE || reason == StopReason.CANCEL) {
        if (reason == StopReason.CANCEL) {
          runCatching { partFile.delete() }
        }
      } else {
        failTask(id, t.message ?: t.javaClass.simpleName, null)
      }
    } finally {
      connection?.disconnect()
    }
  }

  private fun openConnection(record: PersistedDownloadRecord, resumeOffset: Long): HttpURLConnection {
    val connection = (URL(record.url).openConnection() as HttpURLConnection).apply {
      requestMethod = "GET"
      instanceFollowRedirects = true
      connectTimeout = CONNECT_TIMEOUT_MS
      readTimeout = READ_TIMEOUT_MS
      doInput = true
      for ((key, value) in record.headers) {
        setRequestProperty(key, value)
      }
      if (resumeOffset > 0L) {
        setRequestProperty("Range", "bytes=$resumeOffset-")
      }
    }
    connection.connect()
    return connection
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

  private fun isCellularActive(): Boolean {
    return runCatching {
      val cm = appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return false
      val network = cm.activeNetwork ?: return false
      val caps = cm.getNetworkCapabilities(network) ?: return false
      caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) &&
        !caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) &&
        !caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)
    }.getOrDefault(false)
  }

  private fun failTask(id: String, message: String, errorCode: Int?) {
    synchronized(lock) {
      activeJobs.remove(id)
      records[id]?.let {
        it.state = DownloadState.FAILED
        it.error = message
        if (errorCode != null) it.statusCode = errorCode
        savePersistedRecordsLocked()
      }
    }
    emitError(DownloadErrorEvent(id = id, error = message, errorCode = errorCode?.toDouble()))
    emitStateChange(id, DownloadState.FAILED)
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

  private fun partFileFor(destination: String): File = File("$destination$PART_SUFFIX")

  private fun metadataFile(): File {
    val dir = File(appContext.filesDir, "nitro-background-downloader").apply { mkdirs() }
    return File(dir, "tasks.json")
  }

  private fun toSnapshot(record: PersistedDownloadRecord): DownloadTaskSnapshot =
    DownloadTaskSnapshot(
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
        records[id] =
          PersistedDownloadRecord(
            id = id,
            url = obj.getString("url"),
            destination = obj.getString("destination"),
            headers = headersMap,
            metadata = if (obj.isNull("metadata")) null else obj.optString("metadata"),
            allowsCellularAccess = obj.optBoolean("allowsCellularAccess", true),
            priority = DownloadPriority.fromString(obj.optString("priority", "normal")) ?: DownloadPriority.NORMAL,
            state = DownloadState.fromString(obj.optString("state", "paused")) ?: DownloadState.PAUSED,
            bytesDownloaded = obj.optLong("bytesDownloaded", 0L),
            bytesTotal = obj.optLong("bytesTotal", -1L),
            statusCode = if (obj.isNull("statusCode")) null else obj.optInt("statusCode"),
            error = if (obj.isNull("error")) null else obj.optString("error"),
          )
      }
    }
  }

  private fun savePersistedRecordsLocked() {
    runCatching {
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
            .put("priority", record.priority.stringValue)
            .put("state", record.state.stringValue)
            .put("bytesDownloaded", record.bytesDownloaded)
            .put("bytesTotal", record.bytesTotal)
            .put("statusCode", record.statusCode ?: JSONObject.NULL)
            .put("error", record.error ?: JSONObject.NULL)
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
  }

  // MARK: - Event Emission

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

  private fun emitStateChange(id: String, state: DownloadState) {
    val event = DownloadStateChangeEvent(id = id, state = state)
    for (listener in stateChangeListeners.values.toList()) {
      runCatching { listener.callAndForget(event) }
    }
  }
}
