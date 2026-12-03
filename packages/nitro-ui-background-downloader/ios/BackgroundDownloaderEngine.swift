internal import Foundation
internal import NitroModules

private struct PersistedDownloadRecord: Codable {
  let id: String
  let url: String
  let destination: String
  var headers: [String: String]
  var metadata: String?
  var allowsCellularAccess: Bool
  var priority: String
  var state: String
  var bytesDownloaded: Int64
  var bytesTotal: Int64
  var statusCode: Int?
  var error: String?
  var resumeDataFile: String?
}

private struct EngineConfig {
  var sessionIdentifier: String
  var allowsCellularAccess: Bool = true
  var isDiscretionary: Bool = false
  var progressIntervalMs: Double = 250
  var maxConcurrentDownloads: Int = 4
  var headers: [String: String] = [:]
}

private enum DownloaderError: LocalizedError {
  case invalidURL(String)
  case taskNotFound(String)
  case invalidState(String)

  var errorDescription: String? {
    switch self {
    case .invalidURL(let url):
      return "Invalid download URL: \(url)"
    case .taskNotFound(let id):
      return "Download task not found: \(id)"
    case .invalidState(let message):
      return message
    }
  }
}

final class BackgroundDownloaderEngine: NSObject, URLSessionDownloadDelegate {
  static let shared = BackgroundDownloaderEngine()

  private let lock = NSRecursiveLock()
  private let delegateQueue: OperationQueue = {
    let queue = OperationQueue()
    queue.maxConcurrentOperationCount = 1
    queue.name = "com.margelo.nitro.backgrounddownloader.delegate"
    return queue
  }()

  private var config: EngineConfig
  private var urlSession: URLSession?
  private var records: [String: PersistedDownloadRecord] = [:]
  private var activeTasks: [String: URLSessionDownloadTask] = [:]
  private var begunIds: Set<String> = []
  private var pausingIds: Set<String> = []
  private var cancellingIds: Set<String> = []
  private var lastProgressEmit: [String: TimeInterval] = [:]
  private var backgroundCompletionHandlers: [String: () -> Void] = [:]

  private var beginListeners: [UUID: (DownloadBeginEvent) -> Void] = [:]
  private var progressListeners: [UUID: (DownloadProgressEvent) -> Void] = [:]
  private var completeListeners: [UUID: (DownloadCompleteEvent) -> Void] = [:]
  private var errorListeners: [UUID: (DownloadErrorEvent) -> Void] = [:]
  private var stateChangeListeners: [UUID: (DownloadStateChangeEvent) -> Void] = [:]

  private override init() {
    let bundleId = Bundle.main.bundleIdentifier ?? "com.margelo.nitroui"
    self.config = EngineConfig(sessionIdentifier: "\(bundleId).nitro.background-downloader")
    super.init()
    loadPersistedRecords()
  }

  // MARK: - Public API

  func configure(_ next: NativeDownloaderConfig) {
    lock.lock()
    defer { lock.unlock() }

    if let identifier = next.sessionIdentifier, !identifier.isEmpty {
      if urlSession == nil {
        config.sessionIdentifier = identifier
      }
    }
    if let allowsCellular = next.allowsCellularAccess {
      config.allowsCellularAccess = allowsCellular
    }
    if let isDiscretionary = next.isDiscretionary {
      config.isDiscretionary = isDiscretionary
    }
    if let interval = next.progressIntervalMs, interval >= 0 {
      config.progressIntervalMs = interval
    }
    if let maxConcurrent = next.maxConcurrentDownloads, maxConcurrent >= 1 {
      config.maxConcurrentDownloads = Int(maxConcurrent)
    }
    if let headers = next.headers {
      config.headers = headers
    }
  }

  func getDirectories() -> DownloadDirectories {
    let fm = FileManager.default
    let documents =
      fm.urls(for: .documentDirectory, in: .userDomainMask).first?.path
      ?? NSHomeDirectory().appending("/Documents")
    let caches =
      fm.urls(for: .cachesDirectory, in: .userDomainMask).first?.path
      ?? NSTemporaryDirectory()
    let temporary = fm.temporaryDirectory.path
    return DownloadDirectories(documents: documents, caches: caches, temporary: temporary)
  }

  func startDownload(_ request: NativeDownloadRequest) throws -> DownloadTaskSnapshot {
    guard let url = URL(string: request.url),
      let scheme = url.scheme?.lowercased(),
      scheme == "http" || scheme == "https"
    else {
      throw DownloaderError.invalidURL(request.url)
    }

    lock.lock()
    defer { lock.unlock() }

    if let existingTask = activeTasks[request.id] {
      cancellingIds.insert(request.id)
      existingTask.cancel()
      activeTasks.removeValue(forKey: request.id)
    }

    deleteResumeData(for: request.id)
    begunIds.remove(request.id)
    pausingIds.remove(request.id)
    cancellingIds.remove(request.id)
    lastProgressEmit.removeValue(forKey: request.id)

    var mergedHeaders = config.headers
    if let requestHeaders = request.headers {
      for (key, value) in requestHeaders {
        mergedHeaders[key] = value
      }
    }

    let allowsCellular = request.allowsCellularAccess ?? config.allowsCellularAccess
    let priority = request.priority ?? .normal

    let urlRequest = buildURLRequest(
      url: url,
      headers: mergedHeaders,
      allowsCellularAccess: allowsCellular
    )

    let session = getOrCreateSessionLocked()
    let task = session.downloadTask(with: urlRequest)
    task.taskDescription = request.id
    task.priority = mapPriority(priority)

    let record = PersistedDownloadRecord(
      id: request.id,
      url: request.url,
      destination: request.destination,
      headers: mergedHeaders,
      metadata: request.metadata,
      allowsCellularAccess: allowsCellular,
      priority: priority.stringValue,
      state: DownloadState.running.stringValue,
      bytesDownloaded: 0,
      bytesTotal: -1,
      statusCode: nil,
      error: nil,
      resumeDataFile: nil
    )

    records[request.id] = record
    activeTasks[request.id] = task
    savePersistedRecordsLocked()

    task.resume()
    let snapshot = makeSnapshot(record)
    emitStateChange(id: request.id, state: .running)
    return snapshot
  }

  func pauseDownload(id: String, completion: @escaping (Result<Void, Error>) -> Void) {
    lock.lock()
    guard var record = records[id] else {
      lock.unlock()
      completion(.failure(DownloaderError.taskNotFound(id)))
      return
    }
    if record.state == DownloadState.paused.stringValue {
      lock.unlock()
      completion(.success(()))
      return
    }
    guard let task = activeTasks[id] else {
      record.state = DownloadState.paused.stringValue
      records[id] = record
      savePersistedRecordsLocked()
      lock.unlock()
      emitStateChange(id: id, state: .paused)
      completion(.success(()))
      return
    }

    pausingIds.insert(id)
    activeTasks.removeValue(forKey: id)
    lock.unlock()

    task.cancel { [weak self] resumeData in
      guard let self else {
        completion(.success(()))
        return
      }
      self.lock.lock()
      if var updated = self.records[id] {
        if let resumeData, !resumeData.isEmpty {
          updated.resumeDataFile = self.writeResumeDataLocked(resumeData, for: id)
        }
        updated.state = DownloadState.paused.stringValue
        updated.error = nil
        self.records[id] = updated
        self.savePersistedRecordsLocked()
      }
      self.lock.unlock()
      self.emitStateChange(id: id, state: .paused)
      completion(.success(()))
    }
  }

  func resumeDownload(id: String, completion: @escaping (Result<Void, Error>) -> Void) {
    lock.lock()
    guard var record = records[id] else {
      lock.unlock()
      completion(.failure(DownloaderError.taskNotFound(id)))
      return
    }

    if let existing = activeTasks[id] {
      existing.resume()
      record.state = DownloadState.running.stringValue
      record.error = nil
      records[id] = record
      savePersistedRecordsLocked()
      lock.unlock()
      emitStateChange(id: id, state: .running)
      completion(.success(()))
      return
    }

    let session = getOrCreateSessionLocked()
    let task: URLSessionDownloadTask
    if let resumeData = readResumeDataLocked(for: record) {
      deleteResumeData(for: id)
      record.resumeDataFile = nil
      task = session.downloadTask(withResumeData: resumeData)
    } else if let url = URL(string: record.url) {
      let urlRequest = buildURLRequest(
        url: url,
        headers: record.headers,
        allowsCellularAccess: record.allowsCellularAccess
      )
      task = session.downloadTask(with: urlRequest)
    } else {
      lock.unlock()
      completion(.failure(DownloaderError.invalidURL(record.url)))
      return
    }

    task.taskDescription = id
    if let priority = DownloadPriority(fromString: record.priority) {
      task.priority = mapPriority(priority)
    }

    pausingIds.remove(id)
    cancellingIds.remove(id)
    begunIds.remove(id)
    record.state = DownloadState.running.stringValue
    record.error = nil
    records[id] = record
    activeTasks[id] = task
    savePersistedRecordsLocked()
    lock.unlock()

    task.resume()
    emitStateChange(id: id, state: .running)
    completion(.success(()))
  }

  func cancelDownload(id: String, completion: @escaping (Result<Void, Error>) -> Void) {
    lock.lock()
    let task = activeTasks.removeValue(forKey: id)
    if task != nil {
      cancellingIds.insert(id)
    }
    pausingIds.remove(id)
    begunIds.remove(id)
    lastProgressEmit.removeValue(forKey: id)
    deleteResumeData(for: id)

    if var record = records[id] {
      record.state = DownloadState.cancelled.stringValue
      record.resumeDataFile = nil
      records.removeValue(forKey: id)
      savePersistedRecordsLocked()
    }
    lock.unlock()

    task?.cancel()
    emitStateChange(id: id, state: .cancelled)
    completion(.success(()))
  }

  func getDownload(id: String) -> DownloadTaskSnapshot? {
    lock.lock()
    defer { lock.unlock() }
    guard let record = records[id] else { return nil }
    return makeSnapshot(record)
  }

  func checkForExistingDownloads(completion: @escaping ([DownloadTaskSnapshot]) -> Void) {
    lock.lock()
    let session = getOrCreateSessionLocked()
    lock.unlock()

    session.getAllTasks { [weak self] tasks in
      guard let self else {
        completion([])
        return
      }

      self.lock.lock()
      var seenIds = Set<String>()

      for task in tasks {
        guard let downloadTask = task as? URLSessionDownloadTask,
          let id = downloadTask.taskDescription,
          !id.isEmpty
        else { continue }

        seenIds.insert(id)
        self.activeTasks[id] = downloadTask

        let mappedState: DownloadState
        switch downloadTask.state {
        case .running:
          mappedState = .running
        case .suspended:
          mappedState = .paused
        case .canceling:
          mappedState = .cancelled
        case .completed:
          mappedState = downloadTask.error == nil ? .completed : .failed
        @unknown default:
          mappedState = .running
        }

        if var existing = self.records[id] {
          existing.state = mappedState.stringValue
          if downloadTask.countOfBytesReceived > 0 {
            existing.bytesDownloaded = downloadTask.countOfBytesReceived
          }
          if downloadTask.countOfBytesExpectedToReceive > 0 {
            existing.bytesTotal = downloadTask.countOfBytesExpectedToReceive
          }
          self.records[id] = existing
        } else if let urlString = downloadTask.originalRequest?.url?.absoluteString {
          let fallbackDest = self.getDirectories().caches.appending("/\(id)")
          self.records[id] = PersistedDownloadRecord(
            id: id,
            url: urlString,
            destination: fallbackDest,
            headers: downloadTask.originalRequest?.allHTTPHeaderFields ?? [:],
            metadata: nil,
            allowsCellularAccess: self.config.allowsCellularAccess,
            priority: DownloadPriority.normal.stringValue,
            state: mappedState.stringValue,
            bytesDownloaded: downloadTask.countOfBytesReceived,
            bytesTotal: downloadTask.countOfBytesExpectedToReceive,
            statusCode: (downloadTask.response as? HTTPURLResponse)?.statusCode,
            error: downloadTask.error?.localizedDescription,
            resumeDataFile: nil
          )
        }
      }

      // Any previously "running" record without a live URLSessionTask is paused (if resumable) or failed.
      for (id, var record) in self.records where !seenIds.contains(id) {
        if record.state == DownloadState.running.stringValue || record.state == DownloadState.pending.stringValue {
          if record.resumeDataFile != nil {
            record.state = DownloadState.paused.stringValue
          } else {
            record.state = DownloadState.paused.stringValue
          }
          self.records[id] = record
        }
      }

      self.savePersistedRecordsLocked()
      let snapshots = self.records.values
        .filter { $0.state != DownloadState.cancelled.stringValue }
        .map { self.makeSnapshot($0) }
      self.lock.unlock()

      completion(snapshots)
    }
  }

  func registerBackgroundCompletionHandler(identifier: String, completionHandler: @escaping () -> Void) {
    lock.lock()
    backgroundCompletionHandlers[identifier] = completionHandler
    if urlSession == nil {
      config.sessionIdentifier = identifier
      _ = getOrCreateSessionLocked()
    }
    lock.unlock()
  }

  func completeHandler(jobId: String) {
    lock.lock()
    let handler =
      backgroundCompletionHandlers.removeValue(forKey: jobId)
      ?? backgroundCompletionHandlers.removeValue(forKey: config.sessionIdentifier)
    lock.unlock()

    if let handler {
      DispatchQueue.main.async {
        handler()
      }
    }
  }

  // MARK: - Listener Registration

  func addBeginListener(_ listener: any Callback<DownloadBeginEvent, Void>) -> ListenerSubscription {
    let token = UUID()
    lock.lock()
    beginListeners[token] = { event in
      listener.callAndForget(event)
    }
    lock.unlock()
    return ListenerSubscription(remove: .native { [weak self] in
      self?.lock.lock()
      self?.beginListeners.removeValue(forKey: token)
      self?.lock.unlock()
    })
  }

  func addProgressListener(_ listener: any Callback<DownloadProgressEvent, Void>) -> ListenerSubscription {
    let token = UUID()
    lock.lock()
    progressListeners[token] = { event in
      listener.callAndForget(event)
    }
    lock.unlock()
    return ListenerSubscription(remove: .native { [weak self] in
      self?.lock.lock()
      self?.progressListeners.removeValue(forKey: token)
      self?.lock.unlock()
    })
  }

  func addCompleteListener(_ listener: any Callback<DownloadCompleteEvent, Void>) -> ListenerSubscription {
    let token = UUID()
    lock.lock()
    completeListeners[token] = { event in
      listener.callAndForget(event)
    }
    lock.unlock()
    return ListenerSubscription(remove: .native { [weak self] in
      self?.lock.lock()
      self?.completeListeners.removeValue(forKey: token)
      self?.lock.unlock()
    })
  }

  func addErrorListener(_ listener: any Callback<DownloadErrorEvent, Void>) -> ListenerSubscription {
    let token = UUID()
    lock.lock()
    errorListeners[token] = { event in
      listener.callAndForget(event)
    }
    lock.unlock()
    return ListenerSubscription(remove: .native { [weak self] in
      self?.lock.lock()
      self?.errorListeners.removeValue(forKey: token)
      self?.lock.unlock()
    })
  }

  func addStateChangeListener(_ listener: any Callback<DownloadStateChangeEvent, Void>) -> ListenerSubscription {
    let token = UUID()
    lock.lock()
    stateChangeListeners[token] = { event in
      listener.callAndForget(event)
    }
    lock.unlock()
    return ListenerSubscription(remove: .native { [weak self] in
      self?.lock.lock()
      self?.stateChangeListeners.removeValue(forKey: token)
      self?.lock.unlock()
    })
  }

  // MARK: - URLSessionDownloadDelegate

  func urlSession(
    _ session: URLSession,
    downloadTask: URLSessionDownloadTask,
    didWriteData bytesWritten: Int64,
    totalBytesWritten: Int64,
    totalBytesExpectedToWrite: Int64
  ) {
    guard let id = downloadTask.taskDescription, !id.isEmpty else { return }

    var beginEventToEmit: DownloadBeginEvent?
    var progressEventToEmit: DownloadProgressEvent?
    var httpFailure: (statusCode: Int, message: String)?

    lock.lock()
    if !begunIds.contains(id) {
      begunIds.insert(id)
      let httpResponse = downloadTask.response as? HTTPURLResponse
      let statusCode = httpResponse?.statusCode ?? 200
      let responseHeaders = extractHeaders(httpResponse)

      if var record = records[id] {
        record.statusCode = statusCode
        record.bytesTotal = totalBytesExpectedToWrite
        records[id] = record
      }

      if statusCode < 200 || statusCode >= 300 {
        httpFailure = (statusCode, "HTTP \(statusCode) error for download \(id)")
      } else {
        beginEventToEmit = DownloadBeginEvent(
          id: id,
          expectedBytes: Double(totalBytesExpectedToWrite),
          statusCode: Double(statusCode),
          headers: responseHeaders
        )
      }
    }

    if httpFailure == nil {
      if var record = records[id] {
        record.bytesDownloaded = totalBytesWritten
        record.bytesTotal = totalBytesExpectedToWrite
        record.state = DownloadState.running.stringValue
        records[id] = record
      }

      let now = Date().timeIntervalSinceReferenceDate
      let minInterval = config.progressIntervalMs / 1000.0
      let lastEmit = lastProgressEmit[id] ?? 0
      let isFinished = totalBytesExpectedToWrite > 0 && totalBytesWritten >= totalBytesExpectedToWrite
      if isFinished || (now - lastEmit) >= minInterval {
        lastProgressEmit[id] = now
        let percent =
          totalBytesExpectedToWrite > 0
          ? min(1.0, max(0.0, Double(totalBytesWritten) / Double(totalBytesExpectedToWrite)))
          : -1.0
        progressEventToEmit = DownloadProgressEvent(
          id: id,
          bytesDownloaded: Double(totalBytesWritten),
          bytesTotal: Double(totalBytesExpectedToWrite),
          percent: percent
        )
      }
    }
    lock.unlock()

    if let failure = httpFailure {
      lock.lock()
      cancellingIds.insert(id)
      if var record = records[id] {
        record.state = DownloadState.failed.stringValue
        record.statusCode = failure.statusCode
        record.error = failure.message
        records[id] = record
        savePersistedRecordsLocked()
      }
      activeTasks.removeValue(forKey: id)
      lock.unlock()
      downloadTask.cancel()
      emitError(DownloadErrorEvent(id: id, error: failure.message, errorCode: Double(failure.statusCode)))
      emitStateChange(id: id, state: .failed)
      return
    }

    if let beginEventToEmit {
      emitBegin(beginEventToEmit)
    }
    if let progressEventToEmit {
      emitProgress(progressEventToEmit)
    }
  }

  func urlSession(
    _ session: URLSession,
    downloadTask: URLSessionDownloadTask,
    didFinishDownloadingTo location: URL
  ) {
    guard let id = downloadTask.taskDescription, !id.isEmpty else { return }

    let httpResponse = downloadTask.response as? HTTPURLResponse
    let statusCode = httpResponse?.statusCode ?? 200

    lock.lock()
    let shouldEmitBegin = !begunIds.contains(id)
    if shouldEmitBegin {
      begunIds.insert(id)
    }
    guard var record = records[id] else {
      lock.unlock()
      return
    }
    let destination = record.destination
    lock.unlock()

    if statusCode < 200 || statusCode >= 300 {
      let message = "HTTP \(statusCode) error for download \(id)"
      lock.lock()
      record.state = DownloadState.failed.stringValue
      record.statusCode = statusCode
      record.error = message
      records[id] = record
      activeTasks.removeValue(forKey: id)
      savePersistedRecordsLocked()
      lock.unlock()
      emitError(DownloadErrorEvent(id: id, error: message, errorCode: Double(statusCode)))
      emitStateChange(id: id, state: .failed)
      return
    }

    if shouldEmitBegin {
      let expected = downloadTask.countOfBytesExpectedToReceive
      emitBegin(
        DownloadBeginEvent(
          id: id,
          expectedBytes: Double(expected),
          statusCode: Double(statusCode),
          headers: extractHeaders(httpResponse)
        )
      )
    }

    let destinationURL = URL(fileURLWithPath: destination)
    let fm = FileManager.default
    do {
      let parentDir = destinationURL.deletingLastPathComponent()
      if !fm.fileExists(atPath: parentDir.path) {
        try fm.createDirectory(at: parentDir, withIntermediateDirectories: true)
      }
      if fm.fileExists(atPath: destinationURL.path) {
        try fm.removeItem(at: destinationURL)
      }
      try fm.moveItem(at: location, to: destinationURL)

      let attrs = try? fm.attributesOfItem(atPath: destinationURL.path)
      let finalSize = (attrs?[.size] as? NSNumber)?.int64Value ?? downloadTask.countOfBytesReceived
      let totalBytes = max(finalSize, downloadTask.countOfBytesExpectedToReceive)

      lock.lock()
      record.state = DownloadState.completed.stringValue
      record.bytesDownloaded = finalSize
      record.bytesTotal = totalBytes
      record.statusCode = statusCode
      record.error = nil
      record.resumeDataFile = nil
      records[id] = record
      activeTasks.removeValue(forKey: id)
      begunIds.remove(id)
      lastProgressEmit.removeValue(forKey: id)
      deleteResumeData(for: id)
      savePersistedRecordsLocked()
      lock.unlock()

      emitComplete(
        DownloadCompleteEvent(
          id: id,
          location: destinationURL.path,
          bytesDownloaded: Double(finalSize),
          bytesTotal: Double(totalBytes)
        )
      )
      emitStateChange(id: id, state: .completed)
    } catch {
      let message = "Failed to move downloaded file to \(destination): \(error.localizedDescription)"
      lock.lock()
      record.state = DownloadState.failed.stringValue
      record.error = message
      records[id] = record
      activeTasks.removeValue(forKey: id)
      savePersistedRecordsLocked()
      lock.unlock()
      emitError(DownloadErrorEvent(id: id, error: message, errorCode: Double((error as NSError).code)))
      emitStateChange(id: id, state: .failed)
    }
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: (any Error)?) {
    guard let id = task.taskDescription, !id.isEmpty else { return }
    guard let error else { return }

    let nsError = error as NSError

    lock.lock()
    let wasPausing = pausingIds.remove(id) != nil
    let wasCancelling = cancellingIds.remove(id) != nil
    activeTasks.removeValue(forKey: id)
    begunIds.remove(id)
    lastProgressEmit.removeValue(forKey: id)

    if wasPausing || wasCancelling {
      lock.unlock()
      return
    }

    let resumeData = nsError.userInfo[NSURLSessionDownloadTaskResumeData] as? Data
    if var record = records[id] {
      if let resumeData, !resumeData.isEmpty {
        record.resumeDataFile = writeResumeDataLocked(resumeData, for: id)
      }
      record.state = DownloadState.failed.stringValue
      record.error = nsError.localizedDescription
      records[id] = record
      savePersistedRecordsLocked()
    }
    lock.unlock()

    emitError(DownloadErrorEvent(id: id, error: nsError.localizedDescription, errorCode: Double(nsError.code)))
    emitStateChange(id: id, state: .failed)
  }

  func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
    guard let identifier = session.configuration.identifier else { return }
    lock.lock()
    let hasListeners =
      !completeListeners.isEmpty || !errorListeners.isEmpty || !stateChangeListeners.isEmpty
    lock.unlock()

    // If no JS listeners are registered yet, release iOS's background completion handler immediately
    // so the system doesn't penalize the app for timing out.
    if !hasListeners {
      completeHandler(jobId: identifier)
    }
  }

  // MARK: - Helpers

  private func getOrCreateSessionLocked() -> URLSession {
    if let existing = urlSession {
      return existing
    }
    let sessionConfig = URLSessionConfiguration.background(withIdentifier: config.sessionIdentifier)
    sessionConfig.sessionSendsLaunchEvents = true
    sessionConfig.isDiscretionary = config.isDiscretionary
    sessionConfig.allowsCellularAccess = config.allowsCellularAccess
    sessionConfig.httpMaximumConnectionsPerHost = max(1, config.maxConcurrentDownloads)
    let session = URLSession(configuration: sessionConfig, delegate: self, delegateQueue: delegateQueue)
    urlSession = session
    return session
  }

  private func buildURLRequest(url: URL, headers: [String: String], allowsCellularAccess: Bool) -> URLRequest {
    var urlRequest = URLRequest(url: url)
    urlRequest.allowsCellularAccess = allowsCellularAccess
    for (key, value) in headers {
      urlRequest.setValue(value, forHTTPHeaderField: key)
    }
    return urlRequest
  }

  private func mapPriority(_ priority: DownloadPriority) -> Float {
    switch priority {
    case .low:
      return URLSessionTask.lowPriority
    case .normal:
      return URLSessionTask.defaultPriority
    case .high:
      return URLSessionTask.highPriority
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

  private func makeSnapshot(_ record: PersistedDownloadRecord) -> DownloadTaskSnapshot {
    let state = DownloadState(fromString: record.state) ?? .pending
    return DownloadTaskSnapshot(
      id: record.id,
      url: record.url,
      destination: record.destination,
      state: state,
      bytesDownloaded: Double(record.bytesDownloaded),
      bytesTotal: Double(record.bytesTotal),
      statusCode: record.statusCode.map { Double($0) },
      metadata: record.metadata,
      error: record.error
    )
  }

  private func supportDirectoryURL() -> URL {
    let fm = FileManager.default
    let base =
      fm.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
      ?? fm.temporaryDirectory
    let dir = base.appendingPathComponent("NitroBackgroundDownloader", isDirectory: true)
    if !fm.fileExists(atPath: dir.path) {
      try? fm.createDirectory(at: dir, withIntermediateDirectories: true)
    }
    return dir
  }

  private func metadataFileURL() -> URL {
    supportDirectoryURL().appendingPathComponent("tasks.json")
  }

  private func resumeDataURL(for id: String) -> URL {
    let dir = supportDirectoryURL().appendingPathComponent("resume", isDirectory: true)
    let fm = FileManager.default
    if !fm.fileExists(atPath: dir.path) {
      try? fm.createDirectory(at: dir, withIntermediateDirectories: true)
    }
    let safeName = Data(id.utf8).base64EncodedString()
      .replacingOccurrences(of: "/", with: "_")
      .replacingOccurrences(of: "+", with: "-")
    return dir.appendingPathComponent("\(safeName).resume")
  }

  private func writeResumeDataLocked(_ data: Data, for id: String) -> String? {
    let url = resumeDataURL(for: id)
    do {
      try data.write(to: url, options: .atomic)
      return url.path
    } catch {
      return nil
    }
  }

  private func readResumeDataLocked(for record: PersistedDownloadRecord) -> Data? {
    let path = record.resumeDataFile ?? resumeDataURL(for: record.id).path
    return FileManager.default.contents(atPath: path)
  }

  private func deleteResumeData(for id: String) {
    let url = resumeDataURL(for: id)
    if FileManager.default.fileExists(atPath: url.path) {
      try? FileManager.default.removeItem(at: url)
    }
  }

  private func loadPersistedRecords() {
    let url = metadataFileURL()
    guard let data = try? Data(contentsOf: url),
      let decoded = try? JSONDecoder().decode([String: PersistedDownloadRecord].self, from: data)
    else { return }
    records = decoded
  }

  private func savePersistedRecordsLocked() {
    guard let data = try? JSONEncoder().encode(records) else { return }
    try? data.write(to: metadataFileURL(), options: .atomic)
  }

  // MARK: - Event Emission

  private func emitBegin(_ event: DownloadBeginEvent) {
    lock.lock()
    let listeners = Array(beginListeners.values)
    lock.unlock()
    for listener in listeners { listener(event) }
  }

  private func emitProgress(_ event: DownloadProgressEvent) {
    lock.lock()
    let listeners = Array(progressListeners.values)
    lock.unlock()
    for listener in listeners { listener(event) }
  }

  private func emitComplete(_ event: DownloadCompleteEvent) {
    lock.lock()
    let listeners = Array(completeListeners.values)
    lock.unlock()
    for listener in listeners { listener(event) }
  }

  private func emitError(_ event: DownloadErrorEvent) {
    lock.lock()
    let listeners = Array(errorListeners.values)
    lock.unlock()
    for listener in listeners { listener(event) }
  }

  private func emitStateChange(id: String, state: DownloadState) {
    lock.lock()
    let listeners = Array(stateChangeListeners.values)
    lock.unlock()
    let event = DownloadStateChangeEvent(id: id, state: state)
    for listener in listeners { listener(event) }
  }
}
