internal import Foundation
internal import NitroModules

/// One accepted part of a part upload, saved as soon as the server accepts it.
private struct PersistedUploadPart: Codable {
  let partNumber: Int
  let responseCode: Int
  let responseBody: String
  let responseHeaders: [String: String]
  let bytes: Int64
}

private struct PersistedUploadRecord: Codable {
  let id: String
  let url: String
  let source: String
  let method: String
  let uploadType: String
  var headers: [String: String]
  var mimeType: String?
  var fieldName: String?
  var parameters: [String: String]?
  /// Presigned part URLs of a part upload, in part order.
  var partUrls: [String]?
  /// Resolved bytes per part of a part upload (validated against the file size at start).
  var partSize: Int64?
  /// Accepted parts of a part upload, a prefix of `partUrls`; the next part is the first one missing.
  var parts: [PersistedUploadPart]?
  var metadata: String?
  var allowsCellularAccess: Bool
  var state: String
  var bytesUploaded: Int64
  var bytesTotal: Int64
  var responseCode: Int?
  var responseBody: String?
  var responseHeaders: [String: String]?
  var error: String?
  var errorCode: Int?
  /// Staged multipart body or part file (deleted on completion, failure, stop, or acknowledgement).
  var bodyFile: String?
  var hasBegun: Bool
  var finishedAt: Double?

  var isParts: Bool { uploadType == UploadType.parts.stringValue }
  /// File bytes of the accepted parts of a part upload.
  var acceptedBytes: Int64 { (parts ?? []).reduce(0) { $0 + $1.bytes } }
}

private enum UploaderError: LocalizedError {
  case invalidURL(String)
  case sourceNotFound(String)
  case taskNotFound(String)
  case invalidState(String)

  var errorDescription: String? {
    switch self {
    case .invalidURL(let url):
      return "Invalid upload URL: \(url)"
    case .sourceNotFound(let path):
      return "Upload source file not found: \(path)"
    case .taskNotFound(let id):
      return "Upload task not found: \(id)"
    case .invalidState(let message):
      return message
    }
  }
}

/// Background uploads (raw, multipart form-data, and part uploads) on the shared background
/// `URLSession` owned by [BackgroundDownloaderEngine], which forwards upload-task delegate
/// callbacks here. Background sessions only accept file-based uploads, so multipart bodies are
/// staged to a temporary file on disk first. A part upload copies one byte range at a time to a
/// temporary part file and uploads the parts one after another, saving each accepted part before
/// the next one starts.
final class BackgroundUploaderEngine {
  static let shared = BackgroundUploaderEngine()

  private static let maxRetainedTerminalRecords = 100
  private static let maxResponseBodyBytes = 1_048_576
  private static let stagingChunkSize = 256 * 1024

  private let lock = NSRecursiveLock()
  private let stagingQueue = DispatchQueue(
    label: "com.margelo.nitro.backgrounddownloader.upload-staging",
    qos: .utility
  )

  private var records: [String: PersistedUploadRecord] = [:]
  private var activeTasks: [String: URLSessionUploadTask] = [:]
  private var responseData: [String: Data] = [:]
  /// Launch token per upload; a pause/stop/restart invalidates any in-flight staging or launch.
  private var launchTokens: [String: UUID] = [:]
  private var stoppingTasks: Set<Int> = []
  private var suspendedIds: Set<String> = []
  private var resumedFromSuspendIds: Set<String> = []
  private var lastProgressEmitTime: [String: TimeInterval] = [:]
  private var lastProgressEmitBytes: [String: Int64] = [:]
  /// Set when the last uploads.json write failed (e.g. a full disk); the next engine call retries it.
  private var persistPending = false

  private var beginListeners: [UUID: (UploadBeginEvent) -> Void] = [:]
  private var progressListeners: [UUID: (UploadProgressEvent) -> Void] = [:]
  private var completeListeners: [UUID: (UploadCompleteEvent) -> Void] = [:]
  private var errorListeners: [UUID: (UploadErrorEvent) -> Void] = [:]
  private var stateChangeListeners: [UUID: (UploadStateChangeEvent) -> Void] = [:]

  private init() {
    loadPersistedRecords()
  }

  /// `true` when JS registered listeners that will acknowledge terminal upload events.
  var hasTerminalListeners: Bool {
    lock.lock()
    defer { lock.unlock() }
    return !completeListeners.isEmpty || !errorListeners.isEmpty || !stateChangeListeners.isEmpty
  }

  // MARK: - Public API

  func startUpload(_ request: NativeUploadRequest) throws -> NativeUploadTaskSnapshot {
    retryPendingSave()
    let trimmedUrl = request.url.trimmingCharacters(in: .whitespacesAndNewlines)
    guard let url = URL(string: trimmedUrl),
      let scheme = url.scheme?.lowercased(),
      scheme == "http" || scheme == "https"
    else {
      throw UploaderError.invalidURL(request.url)
    }
    let source = normalizeFilePath(request.source)
    var isDirectory: ObjCBool = false
    guard !source.isEmpty, FileManager.default.fileExists(atPath: source, isDirectory: &isDirectory),
      !isDirectory.boolValue
    else {
      throw UploaderError.sourceNotFound(source)
    }
    let fileSize = fileSizeOf(source)
    var partUrls: [String]?
    var partSize: Int64?
    if request.uploadType == .parts {
      let urls = (request.partUrls ?? []).map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
      guard !urls.isEmpty else {
        throw UploaderError.invalidState("Part upload \(request.id) needs at least one part URL")
      }
      for partUrl in urls {
        guard let parsed = URL(string: partUrl), let partScheme = parsed.scheme?.lowercased(),
          partScheme == "http" || partScheme == "https"
        else {
          throw UploaderError.invalidURL(partUrl)
        }
      }
      partUrls = urls
      partSize = try resolvePartSize(fileSize: fileSize, partCount: urls.count, requested: request.partSize)
    }
    let defaults = BackgroundDownloaderEngine.shared.uploadSessionDefaults()

    lock.lock()
    let previousTask = activeTasks.removeValue(forKey: request.id)
    if let previousTask {
      stoppingTasks.insert(previousTask.taskIdentifier)
    }
    if let previousBody = records[request.id]?.bodyFile {
      deleteFile(previousBody)
    }
    clearTransientStateLocked(request.id)

    let record = PersistedUploadRecord(
      id: request.id,
      url: trimmedUrl,
      source: source,
      method: request.method.stringValue,
      uploadType: request.uploadType.stringValue,
      headers: request.headers ?? defaults.headers,
      mimeType: request.mimeType,
      fieldName: request.fieldName,
      parameters: request.parameters,
      partUrls: partUrls,
      partSize: partSize,
      parts: partUrls == nil ? nil : [],
      metadata: request.metadata,
      allowsCellularAccess: request.allowsCellularAccess ?? defaults.allowsCellularAccess,
      state: UploadState.pending.stringValue,
      bytesUploaded: 0,
      bytesTotal: fileSize,
      responseCode: nil,
      responseBody: nil,
      responseHeaders: nil,
      error: nil,
      errorCode: nil,
      bodyFile: nil,
      hasBegun: false,
      finishedAt: nil
    )
    records[request.id] = record
    let token = UUID()
    launchTokens[request.id] = token
    savePersistedRecordsLocked()
    let snapshot = makeSnapshot(record)
    lock.unlock()

    previousTask?.cancel()
    scheduleLaunch(id: request.id, token: token)
    return snapshot
  }

  func pauseUpload(id: String, completion: @escaping (Result<Void, Error>) -> Void) {
    retryPendingSave()
    lock.lock()
    guard var record = records[id] else {
      lock.unlock()
      completion(.failure(UploaderError.taskNotFound(id)))
      return
    }
    let state = parseUploadState(record.state)
    if state == .paused || state == .done || state == .failed || state == .stopped {
      lock.unlock()
      completion(.success(()))
      return
    }
    // Invalidate any staging/launch still in flight; it restarts on resume.
    launchTokens.removeValue(forKey: id)
    var cancelledPart: URLSessionUploadTask?
    var partFile: String?
    if record.isParts {
      // A part upload stops only the part in flight; resume() sends it again from its first byte.
      cancelledPart = activeTasks.removeValue(forKey: id)
      if let cancelledPart { stoppingTasks.insert(cancelledPart.taskIdentifier) }
      partFile = record.bodyFile
      record.bodyFile = nil
      record.bytesUploaded = record.acceptedBytes
      clearTransientStateLocked(id)
    } else if let task = activeTasks[id] {
      suspendedIds.insert(id)
      resumedFromSuspendIds.remove(id)
      task.suspend()
    }
    record.state = UploadState.paused.stringValue
    record.error = nil
    records[id] = record
    savePersistedRecordsLocked()
    lock.unlock()

    cancelledPart?.cancel()
    if let partFile { deleteFile(partFile) }

    emitStateChange(id: id, state: .paused)
    completion(.success(()))
  }

  func resumeUpload(id: String, completion: @escaping (Result<Void, Error>) -> Void) {
    retryPendingSave()
    lock.lock()
    guard var record = records[id] else {
      lock.unlock()
      completion(.failure(UploaderError.taskNotFound(id)))
      return
    }
    let state = parseUploadState(record.state)
    if state == .done || state == .stopped {
      lock.unlock()
      completion(.failure(UploaderError.invalidState("Cannot resume upload \(id) in state \(record.state).")))
      return
    }
    if state == .uploading || (state == .pending && launchTokens[id] != nil) {
      lock.unlock()
      completion(.success(()))
      return
    }

    // Live resume: the suspended URLSessionUploadTask is still connected to this process.
    if let task = activeTasks[id], task.state == .suspended, state == .paused {
      suspendedIds.remove(id)
      resumedFromSuspendIds.insert(id)
      record.state = UploadState.uploading.stringValue
      record.error = nil
      records[id] = record
      savePersistedRecordsLocked()
      lock.unlock()

      task.resume()
      emitStateChange(id: id, state: .uploading)
      completion(.success(()))
      return
    }

    // The request was dropped (app relaunch, connection loss, or failure): restart from byte 0.
    let stale = activeTasks.removeValue(forKey: id)
    if let stale {
      stoppingTasks.insert(stale.taskIdentifier)
    }
    clearTransientStateLocked(id)
    record.state = UploadState.pending.stringValue
    // A part upload keeps its accepted parts and restarts at the first part not yet accepted.
    record.bytesUploaded = record.acceptedBytes
    record.error = nil
    record.errorCode = nil
    record.responseCode = nil
    record.responseBody = nil
    record.responseHeaders = nil
    record.finishedAt = nil
    records[id] = record
    let token = UUID()
    launchTokens[id] = token
    savePersistedRecordsLocked()
    lock.unlock()

    stale?.cancel()
    emitStateChange(id: id, state: .pending)
    scheduleLaunch(id: id, token: token)
    completion(.success(()))
  }

  func stopUpload(id: String, completion: @escaping (Result<Void, Error>) -> Void) {
    retryPendingSave()
    lock.lock()
    let task = activeTasks.removeValue(forKey: id)
    if let task {
      stoppingTasks.insert(task.taskIdentifier)
    }
    let removed = records.removeValue(forKey: id)
    clearTransientStateLocked(id)
    if removed != nil {
      savePersistedRecordsLocked()
    }
    lock.unlock()

    task?.cancel()
    if let bodyFile = removed?.bodyFile {
      deleteFile(bodyFile)
    }
    deleteFile(stagedBodyURL(for: id).path)
    deleteFile(stagedPartURL(for: id).path)
    emitStateChange(id: id, state: .stopped)
    completion(.success(()))
  }

  func getUpload(id: String) -> NativeUploadTaskSnapshot? {
    lock.lock()
    defer { lock.unlock() }
    return records[id].map(makeSnapshot)
  }

  func getExistingUploadTasks(completion: @escaping ([NativeUploadTaskSnapshot]) -> Void) {
    retryPendingSave()
    let session = BackgroundDownloaderEngine.shared.sharedBackgroundSession()
    session.getAllTasks { [weak self] tasks in
      guard let self else {
        completion([])
        return
      }
      self.lock.lock()
      var liveIds = Set<String>()
      for task in tasks {
        guard let uploadTask = task as? URLSessionUploadTask,
          let id = uploadTask.taskDescription, !id.isEmpty,
          var record = self.records[id]
        else { continue }
        if self.stoppingTasks.contains(uploadTask.taskIdentifier) { continue }
        if let current = self.activeTasks[id], current !== uploadTask { continue }

        switch uploadTask.state {
        case .running:
          liveIds.insert(id)
          self.activeTasks[id] = uploadTask
          record.state = UploadState.uploading.stringValue
        case .suspended:
          liveIds.insert(id)
          self.activeTasks[id] = uploadTask
          self.suspendedIds.insert(id)
          record.state = UploadState.paused.stringValue
        case .canceling, .completed:
          // The completion delegate callback delivers the terminal result.
          liveIds.insert(id)
          self.activeTasks[id] = uploadTask
        @unknown default:
          continue
        }
        if record.isParts {
          // The live task sends one part; progress counts the accepted parts too.
          record.bytesUploaded = record.acceptedBytes + max(0, uploadTask.countOfBytesSent)
        } else {
          if uploadTask.countOfBytesSent > 0 {
            record.bytesUploaded = uploadTask.countOfBytesSent
          }
          if uploadTask.countOfBytesExpectedToSend > 0 {
            record.bytesTotal = uploadTask.countOfBytesExpectedToSend
          }
        }
        self.records[id] = record
      }

      // Active records without a live task or pending launch were dropped by the OS: they become
      // PAUSED and restart from byte 0 on resume().
      for (id, var record) in self.records where !liveIds.contains(id) && self.launchTokens[id] == nil {
        let state = self.parseUploadState(record.state)
        if state == .uploading || state == .pending {
          record.state = UploadState.paused.stringValue
          if record.isParts { record.bytesUploaded = record.acceptedBytes }
          self.records[id] = record
        }
      }
      self.savePersistedRecordsLocked()
      let snapshots = self.records.values
        .filter { self.parseUploadState($0.state) != .stopped }
        .sorted { $0.id < $1.id }
        .map(self.makeSnapshot)
      self.lock.unlock()
      completion(snapshots)
    }
  }

  /// Completion acknowledgement: clears a finished upload's persisted response and staged files, then
  /// releases the pending iOS background-session completion handler.
  func completeUploadHandler(id: String) {
    retryPendingSave()
    lock.lock()
    var bodyFile: String?
    if let record = records[id] {
      let state = parseUploadState(record.state)
      if state == .done || state == .failed || state == .stopped {
        records.removeValue(forKey: id)
        clearTransientStateLocked(id)
        bodyFile = record.bodyFile
        savePersistedRecordsLocked()
      }
    }
    lock.unlock()

    if let bodyFile {
      deleteFile(bodyFile)
    }
    BackgroundDownloaderEngine.shared.completeHandler(jobId: id)
  }

  // MARK: - Listener Registration

  func addBeginListener(_ listener: any Callback<UploadBeginEvent, Void>) -> ListenerSubscription {
    let token = UUID()
    lock.lock()
    beginListeners[token] = { event in listener.callAndForget(event) }
    lock.unlock()
    return ListenerSubscription(remove: .native { [weak self] in
      self?.lock.lock()
      self?.beginListeners.removeValue(forKey: token)
      self?.lock.unlock()
    })
  }

  func addProgressListener(_ listener: any Callback<UploadProgressEvent, Void>) -> ListenerSubscription {
    let token = UUID()
    lock.lock()
    progressListeners[token] = { event in listener.callAndForget(event) }
    lock.unlock()
    return ListenerSubscription(remove: .native { [weak self] in
      self?.lock.lock()
      self?.progressListeners.removeValue(forKey: token)
      self?.lock.unlock()
    })
  }

  func addCompleteListener(_ listener: any Callback<UploadCompleteEvent, Void>) -> ListenerSubscription {
    let token = UUID()
    lock.lock()
    completeListeners[token] = { event in listener.callAndForget(event) }
    lock.unlock()
    return ListenerSubscription(remove: .native { [weak self] in
      self?.lock.lock()
      self?.completeListeners.removeValue(forKey: token)
      self?.lock.unlock()
    })
  }

  func addErrorListener(_ listener: any Callback<UploadErrorEvent, Void>) -> ListenerSubscription {
    let token = UUID()
    lock.lock()
    errorListeners[token] = { event in listener.callAndForget(event) }
    lock.unlock()
    return ListenerSubscription(remove: .native { [weak self] in
      self?.lock.lock()
      self?.errorListeners.removeValue(forKey: token)
      self?.lock.unlock()
    })
  }

  func addStateChangeListener(_ listener: any Callback<UploadStateChangeEvent, Void>) -> ListenerSubscription {
    let token = UUID()
    lock.lock()
    stateChangeListeners[token] = { event in listener.callAndForget(event) }
    lock.unlock()
    return ListenerSubscription(remove: .native { [weak self] in
      self?.lock.lock()
      self?.stateChangeListeners.removeValue(forKey: token)
      self?.lock.unlock()
    })
  }

  // MARK: - URLSession delegate callbacks (forwarded by BackgroundDownloaderEngine)

  func handleDidSendBodyData(
    task: URLSessionUploadTask,
    totalBytesSent requestBytesSent: Int64,
    totalBytesExpectedToSend: Int64
  ) {
    guard let id = task.taskDescription, !id.isEmpty else { return }
    let defaults = BackgroundDownloaderEngine.shared.uploadSessionDefaults()

    var beginEvent: UploadBeginEvent?
    var progressEvent: UploadProgressEvent?

    lock.lock()
    guard var record = records[id], isCurrentTaskLocked(task, id: id) else {
      lock.unlock()
      return
    }
    // A part upload reports combined progress: the accepted parts plus the part in flight.
    let total = record.isParts ? record.bytesTotal : (totalBytesExpectedToSend > 0 ? totalBytesExpectedToSend : record.bytesTotal)
    let totalBytesSent = record.isParts ? record.acceptedBytes + requestBytesSent : requestBytesSent
    if !record.hasBegun {
      record.hasBegun = true
      beginEvent = UploadBeginEvent(id: id, expectedBytes: Double(total))
    }
    record.bytesUploaded = totalBytesSent
    record.bytesTotal = total
    if parseUploadState(record.state) == .pending {
      record.state = UploadState.uploading.stringValue
    }

    let now = Date().timeIntervalSinceReferenceDate
    let lastTime = lastProgressEmitTime[id]
    let lastBytes = lastProgressEmitBytes[id] ?? 0
    let elapsedOk = lastTime.map { (now - $0) >= defaults.progressIntervalMs / 1000.0 } ?? true
    let bytesOk = (totalBytesSent - lastBytes) >= defaults.progressMinBytes
    let isFinished = total > 0 && totalBytesSent >= total
    if (isFinished && lastBytes != totalBytesSent) || (elapsedOk && bytesOk) {
      lastProgressEmitTime[id] = now
      lastProgressEmitBytes[id] = totalBytesSent
      progressEvent = makeProgressEvent(id: id, sent: totalBytesSent, total: total)
    }
    records[id] = record
    if beginEvent != nil {
      savePersistedRecordsLocked()
    }
    lock.unlock()

    if let beginEvent { emitBegin(beginEvent) }
    if let progressEvent { emitProgress(progressEvent) }
  }

  func handleDidReceiveData(task: URLSessionDataTask, data: Data) {
    guard let id = task.taskDescription, !id.isEmpty else { return }
    lock.lock()
    defer { lock.unlock() }
    var buffer = responseData[id] ?? Data()
    let remaining = Self.maxResponseBodyBytes - buffer.count
    if remaining > 0 {
      buffer.append(data.prefix(remaining))
      responseData[id] = buffer
    }
  }

  func handleDidComplete(task: URLSessionTask, error: (any Error)?) {
    guard let uploadTask = task as? URLSessionUploadTask,
      let id = uploadTask.taskDescription, !id.isEmpty
    else { return }

    lock.lock()
    if stoppingTasks.remove(uploadTask.taskIdentifier) != nil {
      lock.unlock()
      return
    }
    guard var record = records[id], isCurrentTaskLocked(uploadTask, id: id) else {
      lock.unlock()
      return
    }
    activeTasks.removeValue(forKey: id)
    let body = responseData.removeValue(forKey: id) ?? Data()
    let wasSuspended = suspendedIds.remove(id) != nil
    let wasResumedFromSuspend = resumedFromSuspendIds.remove(id) != nil

    if let error {
      let nsError = error as NSError
      let isCancel = nsError.domain == NSURLErrorDomain && nsError.code == NSURLErrorCancelled
      if wasSuspended || (wasResumedFromSuspend && nsError.domain == NSURLErrorDomain && !isCancel) {
        // The suspended request was dropped: restart from byte 0 (immediately if the caller had
        // already resumed, otherwise on the next resume()).
        record.bytesUploaded = 0
        if wasResumedFromSuspend {
          record.state = UploadState.pending.stringValue
          let token = UUID()
          launchTokens[id] = token
          records[id] = record
          savePersistedRecordsLocked()
          lock.unlock()
          scheduleLaunch(id: id, token: token)
        } else {
          record.state = UploadState.paused.stringValue
          records[id] = record
          savePersistedRecordsLocked()
          lock.unlock()
        }
        return
      }
      let message = nsError.localizedDescription
      record.state = UploadState.failed.stringValue
      record.error = message
      record.errorCode = nsError.code
      record.finishedAt = Date().timeIntervalSince1970
      // A part upload keeps its accepted parts; only the part in flight is lost.
      if record.isParts { record.bytesUploaded = record.acceptedBytes }
      // A failed upload keeps no staged body. Deleting it before the save also frees the space the
      // FAILED record needs when the failure was a full disk.
      if let bodyFile = record.bodyFile { deleteFile(bodyFile) }
      record.bodyFile = nil
      records[id] = record
      clearTransientStateLocked(id)
      pruneTerminalRecordsLocked()
      savePersistedRecordsLocked()
      lock.unlock()

      emitStateChange(id: id, state: .failed)
      emitError(UploadErrorEvent(id: id, error: message, errorCode: Double(nsError.code), responseCode: nil, responseBody: nil))
      return
    }

    if record.isParts {
      completePartLocked(record: record, task: uploadTask, body: body)
      return
    }

    let httpResponse = uploadTask.response as? HTTPURLResponse
    let statusCode = httpResponse?.statusCode ?? 0
    let responseBody = String(decoding: body, as: UTF8.self)
    let responseHeaders = extractHeaders(httpResponse)
    let sent = max(uploadTask.countOfBytesSent, record.bytesUploaded)
    let total = record.bytesTotal > 0 ? record.bytesTotal : sent
    let bodyFile = record.bodyFile

    record.responseCode = statusCode
    record.responseBody = responseBody
    record.responseHeaders = responseHeaders
    record.bodyFile = nil
    record.finishedAt = Date().timeIntervalSince1970

    if (200..<300).contains(statusCode) {
      let shouldEmitBegin = !record.hasBegun
      let shouldEmitFinalProgress = lastProgressEmitBytes[id] != sent
      record.hasBegun = true
      record.state = UploadState.done.stringValue
      record.bytesUploaded = sent
      record.bytesTotal = total
      record.error = nil
      record.errorCode = nil
      records[id] = record
      clearTransientStateLocked(id)
      pruneTerminalRecordsLocked()
      savePersistedRecordsLocked()
      lock.unlock()

      if let bodyFile { deleteFile(bodyFile) }
      if shouldEmitBegin { emitBegin(UploadBeginEvent(id: id, expectedBytes: Double(total))) }
      if shouldEmitFinalProgress { emitProgress(makeProgressEvent(id: id, sent: sent, total: total)) }
      emitStateChange(id: id, state: .done)
      emitComplete(
        UploadCompleteEvent(
          id: id,
          responseCode: Double(statusCode),
          responseBody: responseBody,
          responseHeaders: responseHeaders,
          bytesUploaded: Double(sent),
          bytesTotal: Double(total),
          parts: nil
        )
      )
    } else {
      let message = "HTTP \(statusCode) error for upload \(id)"
      record.state = UploadState.failed.stringValue
      record.bytesUploaded = sent
      record.error = message
      record.errorCode = statusCode
      if let bodyFile { deleteFile(bodyFile) }
      records[id] = record
      clearTransientStateLocked(id)
      pruneTerminalRecordsLocked()
      savePersistedRecordsLocked()
      lock.unlock()

      emitStateChange(id: id, state: .failed)
      emitError(
        UploadErrorEvent(
          id: id,
          error: message,
          errorCode: Double(statusCode),
          responseCode: Double(statusCode),
          responseBody: responseBody
        )
      )
    }
  }

  // MARK: - Launch & Multipart Staging

  private func scheduleLaunch(id: String, token: UUID) {
    stagingQueue.async { [weak self] in
      self?.launch(id: id, token: token)
    }
  }

  private func launch(id: String, token: UUID) {
    lock.lock()
    guard let snapshot = records[id], launchTokens[id] == token else {
      lock.unlock()
      return
    }
    lock.unlock()

    var bodyPath = snapshot.source
    var stagedBody: String?
    var contentType: String
    var requestUrl = snapshot.url
    let boundary = "NitroBoundary-\(UUID().uuidString)"

    if snapshot.isParts {
      let target = stagedPartURL(for: id)
      do {
        requestUrl = try stagePart(record: snapshot, to: target, token: token)
      } catch {
        deleteFile(target.path)
        lock.lock()
        let stillCurrent = launchTokens[id] == token
        lock.unlock()
        if stillCurrent {
          failBeforeLaunch(id: id, token: token, message: "Failed to stage upload part: \(error.localizedDescription)")
        }
        return
      }
      bodyPath = target.path
      stagedBody = target.path
      contentType = snapshot.mimeType ?? "application/octet-stream"
    } else if snapshot.uploadType == UploadType.multipart.stringValue {
      let target = stagedBodyURL(for: id)
      do {
        try stageMultipartBody(record: snapshot, boundary: boundary, to: target, token: token)
      } catch {
        deleteFile(target.path)
        lock.lock()
        let stillCurrent = launchTokens[id] == token
        lock.unlock()
        if stillCurrent {
          failBeforeLaunch(id: id, token: token, message: "Failed to stage multipart upload body: \(error.localizedDescription)")
        }
        return
      }
      bodyPath = target.path
      stagedBody = target.path
      contentType = "multipart/form-data; boundary=\(boundary)"
    } else {
      contentType = snapshot.mimeType ?? "application/octet-stream"
    }

    guard let url = URL(string: requestUrl) else {
      if let stagedBody { deleteFile(stagedBody) }
      failBeforeLaunch(id: id, token: token, message: UploaderError.invalidURL(requestUrl).localizedDescription)
      return
    }
    var request = URLRequest(url: url)
    request.httpMethod = snapshot.method
    request.allowsCellularAccess = snapshot.allowsCellularAccess
    let isMultipart = snapshot.uploadType == UploadType.multipart.stringValue
    var hasContentType = false
    for (key, value) in snapshot.headers {
      if key.lowercased() == "content-type" {
        if isMultipart { continue }
        hasContentType = true
      }
      request.setValue(value, forHTTPHeaderField: key)
    }
    if isMultipart || !hasContentType {
      request.setValue(contentType, forHTTPHeaderField: "Content-Type")
    }
    let bodySize = fileSizeOf(bodyPath)

    let session = BackgroundDownloaderEngine.shared.sharedBackgroundSession()

    lock.lock()
    guard var record = records[id], launchTokens[id] == token else {
      lock.unlock()
      if let stagedBody { deleteFile(stagedBody) }
      return
    }
    launchTokens.removeValue(forKey: id)
    let task = session.uploadTask(with: request, fromFile: URL(fileURLWithPath: bodyPath))
    task.taskDescription = id
    activeTasks[id] = task
    record.bodyFile = stagedBody
    if record.isParts {
      record.bytesUploaded = record.acceptedBytes
    } else {
      record.bytesTotal = bodySize
      record.bytesUploaded = 0
    }
    record.state = UploadState.uploading.stringValue
    record.error = nil
    records[id] = record
    lastProgressEmitBytes[id] = record.bytesUploaded
    lastProgressEmitTime.removeValue(forKey: id)
    responseData.removeValue(forKey: id)
    savePersistedRecordsLocked()
    lock.unlock()

    task.resume()
    emitStateChange(id: id, state: .uploading)
  }

  private func stageMultipartBody(
    record: PersistedUploadRecord,
    boundary: String,
    to target: URL,
    token: UUID
  ) throws {
    let fm = FileManager.default
    deleteFile(target.path)
    #if os(iOS) || os(tvOS) || os(watchOS) || os(visionOS)
    let attributes: [FileAttributeKey: Any] = [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication]
    #else
    let attributes: [FileAttributeKey: Any] = [:]
    #endif
    guard fm.createFile(atPath: target.path, contents: nil, attributes: attributes) else {
      throw UploaderError.invalidState("Could not create staged upload body at \(target.path)")
    }
    let output = try FileHandle(forWritingTo: target)
    defer { try? output.close() }
    let input = try FileHandle(forReadingFrom: URL(fileURLWithPath: record.source))
    defer { try? input.close() }

    var preamble = ""
    for (key, value) in (record.parameters ?? [:]).sorted(by: { $0.key < $1.key }) {
      preamble += "--\(boundary)\r\n"
      preamble += "Content-Disposition: form-data; name=\"\(escapeDispositionValue(key))\"\r\n\r\n"
      preamble += "\(value)\r\n"
    }
    let fieldName = record.fieldName ?? "file"
    let fileName = URL(fileURLWithPath: record.source).lastPathComponent
    preamble += "--\(boundary)\r\n"
    preamble +=
      "Content-Disposition: form-data; name=\"\(escapeDispositionValue(fieldName))\"; filename=\"\(escapeDispositionValue(fileName))\"\r\n"
    preamble += "Content-Type: \(record.mimeType ?? "application/octet-stream")\r\n\r\n"
    try output.write(contentsOf: Data(preamble.utf8))

    while true {
      lock.lock()
      let cancelled = launchTokens[record.id] != token
      lock.unlock()
      if cancelled {
        throw UploaderError.invalidState("Upload \(record.id) staging cancelled")
      }
      let chunk = try input.read(upToCount: Self.stagingChunkSize) ?? Data()
      if chunk.isEmpty { break }
      try output.write(contentsOf: chunk)
    }
    try output.write(contentsOf: Data("\r\n--\(boundary)--\r\n".utf8))
  }

  // MARK: - Part uploads (#69)

  /// Bytes per part, checked against the file size: the parts must cover the file exactly, every part
  /// non-empty and only the last one shorter. Defaults to the file size over the part count, rounded up.
  private func resolvePartSize(fileSize: Int64, partCount: Int, requested: Double?) throws -> Int64 {
    if let requested, !(requested > 0 && requested.rounded() == requested && requested < Double(Int64.max)) {
      throw UploaderError.invalidState("Upload partSize must be a positive integer (received \(requested))")
    }
    guard fileSize > 0 else {
      throw UploaderError.invalidState("Part upload source file is empty")
    }
    let count = Int64(partCount)
    let size = requested.map { Int64($0) } ?? fileSize / count + (fileSize % count == 0 ? 0 : 1)
    let needed = fileSize / size + (fileSize % size == 0 ? 0 : 1)
    guard needed == count else {
      throw UploaderError.invalidState(
        "Upload parts do not cover the file exactly: \(fileSize) bytes in parts of \(size) bytes need \(needed) part URLs, not \(partCount)"
      )
    }
    return size
  }

  /// Copies the next part's byte range to `target` and returns that part's URL.
  private func stagePart(record: PersistedUploadRecord, to target: URL, token: UUID) throws -> String {
    let index = record.parts?.count ?? 0
    guard let partUrls = record.partUrls, let partSize = record.partSize, index < partUrls.count else {
      throw UploaderError.invalidState("Part upload \(record.id) has no part left to send")
    }
    let fileSize = fileSizeOf(record.source)
    guard fileSize == record.bytesTotal else {
      throw UploaderError.invalidState(
        "Upload source file changed size since the upload started (\(fileSize) bytes, expected \(record.bytesTotal))"
      )
    }
    let offset = Int64(index) * partSize
    var remaining = min(partSize, fileSize - offset)

    deleteFile(target.path)
    #if os(iOS) || os(tvOS) || os(watchOS) || os(visionOS)
    let attributes: [FileAttributeKey: Any] = [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication]
    #else
    let attributes: [FileAttributeKey: Any] = [:]
    #endif
    guard FileManager.default.createFile(atPath: target.path, contents: nil, attributes: attributes) else {
      throw UploaderError.invalidState("Could not create staged upload part at \(target.path)")
    }
    let output = try FileHandle(forWritingTo: target)
    defer { try? output.close() }
    let input = try FileHandle(forReadingFrom: URL(fileURLWithPath: record.source))
    defer { try? input.close() }
    try input.seek(toOffset: UInt64(offset))
    while remaining > 0 {
      lock.lock()
      let cancelled = launchTokens[record.id] != token
      lock.unlock()
      if cancelled {
        throw UploaderError.invalidState("Upload \(record.id) staging cancelled")
      }
      let chunk = try input.read(upToCount: Int(min(Int64(Self.stagingChunkSize), remaining))) ?? Data()
      if chunk.isEmpty {
        throw UploaderError.invalidState("Upload source file ended before part \(index + 1) was staged")
      }
      try output.write(contentsOf: chunk)
      remaining -= Int64(chunk.count)
    }
    return partUrls[index]
  }

  /// Handles the response to the part in flight. Called with `lock` held; releases it.
  private func completePartLocked(record: PersistedUploadRecord, task: URLSessionUploadTask, body: Data) {
    var record = record
    let id = record.id
    let httpResponse = task.response as? HTTPURLResponse
    let statusCode = httpResponse?.statusCode ?? 0
    let responseBody = String(decoding: body, as: UTF8.self)
    let responseHeaders = extractHeaders(httpResponse)
    let partFile = record.bodyFile
    let index = record.parts?.count ?? 0
    let partCount = record.partUrls?.count ?? 0
    let partSize = record.partSize ?? 0
    record.bodyFile = nil

    guard (200..<300).contains(statusCode), index < partCount else {
      let message = "HTTP \(statusCode) error for part \(index + 1) of upload \(id)"
      if let partFile { deleteFile(partFile) }
      record.state = UploadState.failed.stringValue
      record.bytesUploaded = record.acceptedBytes
      record.responseCode = statusCode
      record.responseBody = responseBody
      record.responseHeaders = responseHeaders
      record.error = message
      record.errorCode = statusCode
      record.finishedAt = Date().timeIntervalSince1970
      records[id] = record
      clearTransientStateLocked(id)
      pruneTerminalRecordsLocked()
      savePersistedRecordsLocked()
      lock.unlock()

      emitStateChange(id: id, state: .failed)
      emitError(
        UploadErrorEvent(
          id: id,
          error: message,
          errorCode: Double(statusCode),
          responseCode: Double(statusCode),
          responseBody: responseBody
        )
      )
      return
    }

    // The server accepted the part: save it before anything else, so no restart sends it again.
    let offset = Int64(index) * partSize
    let part = PersistedUploadPart(
      partNumber: index + 1,
      responseCode: statusCode,
      responseBody: responseBody,
      responseHeaders: responseHeaders,
      bytes: min(partSize, record.bytesTotal - offset)
    )
    record.parts = (record.parts ?? []) + [part]
    record.bytesUploaded = record.acceptedBytes
    let shouldEmitBegin = !record.hasBegun
    record.hasBegun = true

    if index + 1 < partCount {
      record.state = UploadState.uploading.stringValue
      records[id] = record
      let token = UUID()
      launchTokens[id] = token
      lastProgressEmitBytes[id] = record.bytesUploaded
      responseData.removeValue(forKey: id)
      savePersistedRecordsLocked()
      let progress = makeProgressEvent(id: id, sent: record.bytesUploaded, total: record.bytesTotal)
      lock.unlock()

      if let partFile { deleteFile(partFile) }
      if shouldEmitBegin { emitBegin(UploadBeginEvent(id: id, expectedBytes: Double(record.bytesTotal))) }
      emitProgress(progress)
      scheduleLaunch(id: id, token: token)
      return
    }

    let shouldEmitFinalProgress = lastProgressEmitBytes[id] != record.bytesUploaded
    let parts = (record.parts ?? []).map(makePartResult)
    record.state = UploadState.done.stringValue
    record.responseCode = statusCode
    record.responseBody = responseBody
    record.responseHeaders = responseHeaders
    record.error = nil
    record.errorCode = nil
    record.finishedAt = Date().timeIntervalSince1970
    records[id] = record
    clearTransientStateLocked(id)
    pruneTerminalRecordsLocked()
    savePersistedRecordsLocked()
    lock.unlock()

    if let partFile { deleteFile(partFile) }
    if shouldEmitBegin { emitBegin(UploadBeginEvent(id: id, expectedBytes: Double(record.bytesTotal))) }
    if shouldEmitFinalProgress {
      emitProgress(makeProgressEvent(id: id, sent: record.bytesUploaded, total: record.bytesTotal))
    }
    emitStateChange(id: id, state: .done)
    emitComplete(
      UploadCompleteEvent(
        id: id,
        responseCode: Double(statusCode),
        responseBody: responseBody,
        responseHeaders: responseHeaders,
        bytesUploaded: Double(record.bytesUploaded),
        bytesTotal: Double(record.bytesTotal),
        parts: parts
      )
    )
  }

  private func makePartResult(_ part: PersistedUploadPart) -> UploadPartResult {
    UploadPartResult(
      partNumber: Double(part.partNumber),
      responseCode: Double(part.responseCode),
      responseBody: part.responseBody,
      responseHeaders: part.responseHeaders,
      bytes: Double(part.bytes)
    )
  }

  private func failBeforeLaunch(id: String, token: UUID, message: String) {
    lock.lock()
    guard var record = records[id], launchTokens[id] == token else {
      lock.unlock()
      return
    }
    launchTokens.removeValue(forKey: id)
    if let bodyFile = record.bodyFile { deleteFile(bodyFile) }
    deleteFile(stagedBodyURL(for: id).path)
    deleteFile(stagedPartURL(for: id).path)
    record.bodyFile = nil
    record.state = UploadState.failed.stringValue
    record.error = message
    record.finishedAt = Date().timeIntervalSince1970
    records[id] = record
    pruneTerminalRecordsLocked()
    savePersistedRecordsLocked()
    lock.unlock()

    emitStateChange(id: id, state: .failed)
    emitError(UploadErrorEvent(id: id, error: message, errorCode: nil, responseCode: nil, responseBody: nil))
  }

  // MARK: - Helpers

  private func isCurrentTaskLocked(_ task: URLSessionUploadTask, id: String) -> Bool {
    if let current = activeTasks[id] {
      return current === task
    }
    // After a relaunch the delegate may report a task before getExistingUploadTasks() adopted it.
    if launchTokens[id] == nil {
      activeTasks[id] = task
      return true
    }
    return false
  }

  private func clearTransientStateLocked(_ id: String) {
    launchTokens.removeValue(forKey: id)
    suspendedIds.remove(id)
    resumedFromSuspendIds.remove(id)
    responseData.removeValue(forKey: id)
    lastProgressEmitTime.removeValue(forKey: id)
    lastProgressEmitBytes.removeValue(forKey: id)
  }

  private func pruneTerminalRecordsLocked() {
    let terminal = records.values.filter {
      let state = parseUploadState($0.state)
      return state == .done || state == .failed
    }
    guard terminal.count > Self.maxRetainedTerminalRecords else { return }
    let overflow = terminal
      .sorted { ($0.finishedAt ?? 0) < ($1.finishedAt ?? 0) }
      .prefix(terminal.count - Self.maxRetainedTerminalRecords)
    for record in overflow {
      records.removeValue(forKey: record.id)
    }
  }

  private func makeProgressEvent(id: String, sent: Int64, total: Int64) -> UploadProgressEvent {
    let percent = total > 0 ? min(1.0, max(0.0, Double(sent) / Double(total))) : -1.0
    return UploadProgressEvent(id: id, bytesUploaded: Double(sent), bytesTotal: Double(total), percent: percent)
  }

  private func escapeDispositionValue(_ raw: String) -> String {
    raw
      .replacingOccurrences(of: "\r", with: "")
      .replacingOccurrences(of: "\n", with: "")
      .replacingOccurrences(of: "\"", with: "%22")
  }

  private func normalizeFilePath(_ raw: String) -> String {
    let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    if trimmed.lowercased().hasPrefix("file://") {
      let stripped = String(trimmed.dropFirst(7)).trimmingCharacters(in: .whitespacesAndNewlines)
      return stripped.removingPercentEncoding ?? stripped
    }
    return trimmed
  }

  private func fileSizeOf(_ path: String) -> Int64 {
    let attrs = try? FileManager.default.attributesOfItem(atPath: path)
    return (attrs?[.size] as? NSNumber)?.int64Value ?? -1
  }

  private func deleteFile(_ path: String) {
    if FileManager.default.fileExists(atPath: path) {
      try? FileManager.default.removeItem(atPath: path)
    }
  }

  private func extractHeaders(_ response: HTTPURLResponse?) -> [String: String] {
    guard let raw = response?.allHeaderFields else { return [:] }
    var result: [String: String] = [:]
    for (key, value) in raw {
      result[String(describing: key).lowercased()] = String(describing: value)
    }
    return result
  }

  private func parseUploadState(_ raw: String) -> UploadState {
    UploadState(fromString: raw) ?? .paused
  }

  private func makeSnapshot(_ record: PersistedUploadRecord) -> NativeUploadTaskSnapshot {
    NativeUploadTaskSnapshot(
      id: record.id,
      url: record.url,
      source: record.source,
      method: UploadMethod(fromString: record.method) ?? .post,
      uploadType: UploadType(fromString: record.uploadType) ?? .raw,
      state: parseUploadState(record.state),
      bytesUploaded: Double(record.bytesUploaded),
      bytesTotal: Double(record.bytesTotal),
      responseCode: record.responseCode.map { Double($0) },
      responseBody: record.responseBody,
      responseHeaders: record.responseHeaders,
      parts: record.isParts ? (record.parts ?? []).map(makePartResult) : nil,
      metadata: record.metadata,
      error: record.error,
      errorCode: record.errorCode.map { Double($0) }
    )
  }

  private func supportDirectoryURL() -> URL {
    let fm = FileManager.default
    let base = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask).first ?? fm.temporaryDirectory
    let dir = base.appendingPathComponent("NitroBackgroundDownloader", isDirectory: true)
    ensureProtectedDirectory(dir)
    return dir
  }

  private func stagedBodyURL(for id: String) -> URL {
    let dir = supportDirectoryURL().appendingPathComponent("uploads", isDirectory: true)
    ensureProtectedDirectory(dir)
    let safeName = Data(id.utf8).base64EncodedString()
      .replacingOccurrences(of: "/", with: "_")
      .replacingOccurrences(of: "+", with: "-")
    return dir.appendingPathComponent("\(safeName).multipart")
  }

  /// Staged byte range of the part in flight (one part at a time per upload).
  private func stagedPartURL(for id: String) -> URL {
    stagedBodyURL(for: id).deletingPathExtension().appendingPathExtension("part")
  }

  private func ensureProtectedDirectory(_ dir: URL) {
    let fm = FileManager.default
    guard !fm.fileExists(atPath: dir.path) else { return }
    #if os(iOS) || os(tvOS) || os(watchOS) || os(visionOS)
    try? fm.createDirectory(
      at: dir,
      withIntermediateDirectories: true,
      attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication]
    )
    #else
    try? fm.createDirectory(at: dir, withIntermediateDirectories: true)
    #endif
  }

  private func recordsFileURL() -> URL {
    supportDirectoryURL().appendingPathComponent("uploads.json")
  }

  private func loadPersistedRecords() {
    guard let data = try? Data(contentsOf: recordsFileURL()),
      let decoded = try? JSONDecoder().decode([String: PersistedUploadRecord].self, from: data)
    else { return }
    records = decoded
  }

  private func savePersistedRecordsLocked() {
    do {
      let data = try JSONEncoder().encode(records)
      #if os(iOS) || os(tvOS) || os(watchOS) || os(visionOS)
      try data.write(to: recordsFileURL(), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
      #else
      try data.write(to: recordsFileURL(), options: .atomic)
      #endif
      persistPending = false
    } catch {
      // uploads.json is untouched when the atomic write fails, so the in-memory records stay the
      // source of truth until a retry succeeds.
      persistPending = true
    }
  }

  /// Retries a uploads.json write that failed earlier (e.g. on a full disk).
  private func retryPendingSave() {
    lock.lock()
    if persistPending { savePersistedRecordsLocked() }
    lock.unlock()
  }

  // MARK: - Event Emission (listeners wrap callAndForget for background-queue safety)

  private func emitBegin(_ event: UploadBeginEvent) {
    lock.lock()
    let listeners = Array(beginListeners.values)
    lock.unlock()
    for listener in listeners { listener(event) }
  }

  private func emitProgress(_ event: UploadProgressEvent) {
    lock.lock()
    let listeners = Array(progressListeners.values)
    lock.unlock()
    for listener in listeners { listener(event) }
  }

  private func emitComplete(_ event: UploadCompleteEvent) {
    lock.lock()
    let listeners = Array(completeListeners.values)
    lock.unlock()
    for listener in listeners { listener(event) }
  }

  private func emitError(_ event: UploadErrorEvent) {
    lock.lock()
    let listeners = Array(errorListeners.values)
    lock.unlock()
    for listener in listeners { listener(event) }
  }

  private func emitStateChange(id: String, state: UploadState) {
    lock.lock()
    let listeners = Array(stateChangeListeners.values)
    lock.unlock()
    let event = UploadStateChangeEvent(id: id, state: state)
    for listener in listeners { listener(event) }
  }
}
