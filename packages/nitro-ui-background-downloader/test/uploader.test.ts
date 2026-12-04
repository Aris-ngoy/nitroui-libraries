import { describe, expect, it } from 'bun:test'
import { createBackgroundDownloader, type NativeBackgroundDownloaderBridge } from '../src/downloader'
import type {
  DownloadDirectories,
  NativeDownloaderConfig,
  NativeDownloadRequest,
  NativeDownloadTaskSnapshot,
  NativeUploadRequest,
  NativeUploadTaskSnapshot,
  UploadBeginEvent,
  UploadCompleteEvent,
  UploadErrorEvent,
  UploadPartResult,
  UploadProgressEvent,
  UploadStateChangeEvent,
} from '../src/specs/BackgroundDownloader.nitro'
import type { UploadEvent } from '../src/types'
import { createBackgroundUploader, type NativeBackgroundUploaderBridge } from '../src/uploader'

const noopSubscription = { remove: () => {} }

class FakeNativeUploader implements NativeBackgroundUploaderBridge, NativeBackgroundDownloaderBridge {
  readonly startedRequests: NativeUploadRequest[] = []
  readonly pausedIds: string[] = []
  readonly resumedIds: string[] = []
  readonly stoppedIds: string[] = []
  readonly acknowledgedIds: string[] = []
  readonly configs: NativeDownloaderConfig[] = []
  /** Simulated staged multipart body files keyed by upload id. */
  readonly stagedFiles = new Set<string>()
  readonly snapshots = new Map<string, NativeUploadTaskSnapshot>()

  private readonly beginListeners = new Set<(event: UploadBeginEvent) => void>()
  private readonly progressListeners = new Set<(event: UploadProgressEvent) => void>()
  private readonly completeListeners = new Set<(event: UploadCompleteEvent) => void>()
  private readonly errorListeners = new Set<(event: UploadErrorEvent) => void>()
  private readonly stateChangeListeners = new Set<(event: UploadStateChangeEvent) => void>()

  // Download half of the bridge (only setConfig is exercised here).
  setConfig(config: NativeDownloaderConfig): void {
    this.configs.push(config)
  }
  getDirectories(): DownloadDirectories {
    return { documents: '/d', caches: '/c', temporary: '/t' }
  }
  startDownload(request: NativeDownloadRequest): NativeDownloadTaskSnapshot {
    return { ...request, state: 'DOWNLOADING', bytesDownloaded: 0, bytesTotal: -1 }
  }
  async pauseDownload(): Promise<void> {}
  async resumeDownload(): Promise<void> {}
  async stopDownload(): Promise<void> {}
  async getDownload(): Promise<NativeDownloadTaskSnapshot | undefined> {
    return undefined
  }
  async getExistingDownloadTasks(): Promise<NativeDownloadTaskSnapshot[]> {
    return []
  }
  completeHandler(): void {}
  addOnBeginListener() {
    return noopSubscription
  }
  addOnProgressListener() {
    return noopSubscription
  }
  addOnCompleteListener() {
    return noopSubscription
  }
  addOnErrorListener() {
    return noopSubscription
  }
  addOnStateChangeListener() {
    return noopSubscription
  }

  startUpload(request: NativeUploadRequest): NativeUploadTaskSnapshot {
    this.startedRequests.push(request)
    if (request.uploadType === 'multipart' || request.uploadType === 'parts') {
      this.stagedFiles.add(request.id)
    }
    const snapshot: NativeUploadTaskSnapshot = {
      id: request.id,
      url: request.url,
      source: request.source,
      method: request.method,
      uploadType: request.uploadType,
      state: 'PENDING',
      bytesUploaded: 0,
      bytesTotal: 1000,
      parts: request.uploadType === 'parts' ? [] : undefined,
      metadata: request.metadata,
    }
    this.snapshots.set(request.id, snapshot)
    return snapshot
  }

  async pauseUpload(id: string): Promise<void> {
    this.pausedIds.push(id)
    this.patch(id, { state: 'PAUSED' })
    this.emitStateChange({ id, state: 'PAUSED' })
  }

  async resumeUpload(id: string): Promise<void> {
    this.resumedIds.push(id)
    // Single-request uploads restart from byte 0; part uploads keep their accepted parts.
    const parts = this.snapshots.get(id)?.parts
    const accepted = parts?.reduce((sum, part) => sum + part.bytes, 0) ?? 0
    this.patch(id, { state: 'UPLOADING', bytesUploaded: accepted })
    this.emitStateChange({ id, state: 'UPLOADING' })
  }

  async stopUpload(id: string): Promise<void> {
    this.stoppedIds.push(id)
    this.snapshots.delete(id)
    this.stagedFiles.delete(id)
    this.emitStateChange({ id, state: 'STOPPED' })
  }

  async getUpload(id: string): Promise<NativeUploadTaskSnapshot | undefined> {
    return this.snapshots.get(id)
  }

  async getExistingUploadTasks(): Promise<NativeUploadTaskSnapshot[]> {
    return [...this.snapshots.values()]
  }

  completeUploadHandler(id: string): void {
    this.acknowledgedIds.push(id)
    this.snapshots.delete(id)
    this.stagedFiles.delete(id)
  }

  addOnUploadBeginListener(listener: (event: UploadBeginEvent) => void) {
    this.beginListeners.add(listener)
    return { remove: () => void this.beginListeners.delete(listener) }
  }
  addOnUploadProgressListener(listener: (event: UploadProgressEvent) => void) {
    this.progressListeners.add(listener)
    return { remove: () => void this.progressListeners.delete(listener) }
  }
  addOnUploadCompleteListener(listener: (event: UploadCompleteEvent) => void) {
    this.completeListeners.add(listener)
    return { remove: () => void this.completeListeners.delete(listener) }
  }
  addOnUploadErrorListener(listener: (event: UploadErrorEvent) => void) {
    this.errorListeners.add(listener)
    return { remove: () => void this.errorListeners.delete(listener) }
  }
  addOnUploadStateChangeListener(listener: (event: UploadStateChangeEvent) => void) {
    this.stateChangeListeners.add(listener)
    return { remove: () => void this.stateChangeListeners.delete(listener) }
  }

  patch(id: string, patch: Partial<NativeUploadTaskSnapshot>): void {
    const current = this.snapshots.get(id)
    if (current) this.snapshots.set(id, { ...current, ...patch })
  }

  /** Simulates native persisting an accepted part before moving on to the next one. */
  acceptPart(id: string, part: UploadPartResult): void {
    const current = this.snapshots.get(id)
    if (current) this.patch(id, { parts: [...(current.parts ?? []), part] })
  }

  emitBegin(event: UploadBeginEvent): void {
    for (const listener of this.beginListeners) listener(event)
  }
  emitProgress(event: UploadProgressEvent): void {
    this.patch(event.id, { bytesUploaded: event.bytesUploaded, bytesTotal: event.bytesTotal })
    for (const listener of this.progressListeners) listener(event)
  }
  emitComplete(event: UploadCompleteEvent): void {
    this.stagedFiles.delete(event.id)
    this.patch(event.id, {
      state: 'DONE',
      bytesUploaded: event.bytesUploaded,
      bytesTotal: event.bytesTotal,
      responseCode: event.responseCode,
      responseBody: event.responseBody,
      responseHeaders: event.responseHeaders,
      parts: event.parts,
    })
    for (const listener of this.completeListeners) listener(event)
  }
  emitError(event: UploadErrorEvent): void {
    this.stagedFiles.delete(event.id)
    this.patch(event.id, {
      state: 'FAILED',
      error: event.error,
      errorCode: event.errorCode,
      responseCode: event.responseCode,
      responseBody: event.responseBody,
    })
    for (const listener of this.errorListeners) listener(event)
  }
  emitStateChange(event: UploadStateChangeEvent): void {
    for (const listener of this.stateChangeListeners) listener(event)
  }

  get uploadListenerCount(): number {
    return (
      this.beginListeners.size +
      this.progressListeners.size +
      this.completeListeners.size +
      this.errorListeners.size +
      this.stateChangeListeners.size
    )
  }
}

function setup() {
  const native = new FakeNativeUploader()
  const downloader = createBackgroundDownloader(() => native)
  const uploader = createBackgroundUploader(
    () => native,
    () => downloader.getTransferDefaults(),
  )
  return { native, downloader, uploader }
}

function completeEvent(id: string, overrides: Partial<UploadCompleteEvent> = {}): UploadCompleteEvent {
  return {
    id,
    responseCode: 201,
    responseBody: '{"ok":true}',
    responseHeaders: { 'content-type': 'application/json', etag: '"abc"' },
    bytesUploaded: 1000,
    bytesTotal: 1000,
    ...overrides,
  }
}

describe('nitro-ui-background-downloader uploads', () => {
  it('creates PENDING raw uploads without native I/O and normalizes the request on start()', () => {
    const { native, downloader, uploader } = setup()
    downloader.setConfig({ headers: { Authorization: 'Bearer global', 'X-App': 'demo' }, allowsCellularAccess: false })

    const task = uploader.createUploadTask({
      id: '  raw-1  ',
      url: '  https://api.example.com/upload  ',
      source: 'file:///data/photo.jpg',
      method: 'put',
      headers: { Authorization: null, 'Content-Type': 'image/jpeg' },
      mimeType: 'image/jpeg',
      metadata: { albumId: 7 },
      isAllowedOverRoaming: true,
    } as never)

    expect(task.id).toBe('raw-1')
    expect(task.state).toBe('PENDING')
    expect(task.source).toBe('/data/photo.jpg')
    expect(task.method).toBe('PUT')
    expect(task.uploadType).toBe('raw')
    expect(task.metadata).toEqual({ albumId: 7 })
    expect(native.startedRequests).toHaveLength(0)
    expect(native.uploadListenerCount).toBe(0)

    task.start()
    expect(native.uploadListenerCount).toBe(5)
    expect(native.startedRequests).toEqual([
      {
        id: 'raw-1',
        url: 'https://api.example.com/upload',
        source: '/data/photo.jpg',
        method: 'PUT',
        uploadType: 'raw',
        headers: { 'X-App': 'demo', 'Content-Type': 'image/jpeg' },
        mimeType: 'image/jpeg',
        fieldName: undefined,
        parameters: undefined,
        metadata: '{"albumId":7}',
        allowsCellularAccess: undefined,
        isAllowedOverMetered: false,
        isAllowedOverRoaming: true,
      },
    ])
    // start() is idempotent while active.
    task.start()
    expect(native.startedRequests).toHaveLength(1)
  })

  it('infers multipart uploads from fieldName/parameters and defaults the field name', () => {
    const { native, uploader } = setup()

    uploader
      .createUploadTask({
        id: 'mp-1',
        url: 'https://api.example.com/form',
        source: '/data/report.pdf',
        mimeType: 'application/pdf',
        parameters: { title: 'Q3', owner: 'me' },
      })
      .start()
    uploader
      .createUploadTask({
        id: 'mp-2',
        url: 'https://api.example.com/form',
        source: '/data/report.pdf',
        fieldName: ' document ',
        method: 'PATCH',
      })
      .start()
    uploader
      .createUploadTask({ id: 'mp-3', url: 'https://api.example.com/form', source: '/a', uploadType: 'multipart' })
      .start()

    expect(native.startedRequests.map((r) => [r.uploadType, r.fieldName, r.method, r.parameters])).toEqual([
      ['multipart', 'file', 'POST', { title: 'Q3', owner: 'me' }],
      ['multipart', 'document', 'PATCH', undefined],
      ['multipart', 'file', 'POST', undefined],
    ])
  })

  it('validates upload options', () => {
    const { uploader } = setup()
    const base = { id: 'v', url: 'https://example.com/u', source: '/f' }
    expect(() => uploader.createUploadTask({ ...base, id: '  ' })).toThrow('id')
    expect(() => uploader.createUploadTask({ ...base, url: 'ftp://example.com' })).toThrow('url')
    expect(() => uploader.createUploadTask({ ...base, source: 'file://' })).toThrow('source')
    expect(() => uploader.createUploadTask({ ...base, method: 'GET' as never })).toThrow('method')
    expect(() => uploader.createUploadTask({ ...base, uploadType: 'parts' as never })).toThrow('uploadType')
    expect(() => uploader.createUploadTask({ ...base, fieldName: '' })).toThrow('fieldName')
    expect(() => uploader.createUploadTask({ ...base, mimeType: ' ' })).toThrow('mimeType')
    expect(() => uploader.createUploadTask({ ...base, parameters: { n: 1 as never } })).toThrow('parameter "n"')
    expect(() => uploader.createUploadTask({ ...base, parameters: [] as never })).toThrow('parameters')
    expect(() => uploader.createUploadTask({ ...base, uploadType: 'raw', fieldName: 'file' })).toThrow('multipart')

    uploader.createUploadTask(base)
    expect(() => uploader.createUploadTask(base)).toThrow('already PENDING')
  })

  it('runs the full lifecycle: single-fire begin, progress, done, lazy completion, global events', async () => {
    const { native, uploader } = setup()
    const events: UploadEvent[] = []
    const unsubscribe = uploader.onUploadEvent((event) => events.push(event))
    const begins: UploadBeginEvent[] = []
    const progress: number[] = []
    const states: string[] = []
    const done: UploadCompleteEvent[] = []

    const task = uploader
      .createUploadTask({ id: 'life', url: 'https://example.com/u', source: '/f' })
      .begin((event) => begins.push(event))
      .progress((event) => progress.push(event.percent))
      .stateChange((event) => states.push(event.state))
      .done((event) => done.push(event))
      .start()

    native.emitStateChange({ id: 'life', state: 'UPLOADING' })
    native.emitBegin({ id: 'life', expectedBytes: 1000 })
    native.emitBegin({ id: 'life', expectedBytes: 1000 })
    native.emitProgress({ id: 'life', bytesUploaded: 250, bytesTotal: 1000, percent: 0.25 })
    native.emitProgress({ id: 'life', bytesUploaded: 1000, bytesTotal: 1000, percent: 1 })
    expect(task.state).toBe('UPLOADING')
    expect(task.bytesUploaded).toBe(1000)

    native.emitStateChange({ id: 'life', state: 'DONE' })
    native.emitComplete(completeEvent('life'))

    const result = await task.completion
    expect(result.responseCode).toBe(201)
    expect(task.state).toBe('DONE')
    expect(task.responseBody).toBe('{"ok":true}')
    expect(task.responseHeaders).toEqual({ 'content-type': 'application/json', etag: '"abc"' })
    expect(begins).toHaveLength(1)
    expect(progress).toEqual([0.25, 1])
    expect(states).toEqual(['UPLOADING', 'DONE'])
    expect(done).toHaveLength(1)
    expect(events.map((event) => event.type)).toEqual([
      'stateChange',
      'begin',
      'progress',
      'progress',
      'stateChange',
      'done',
    ])

    // done() registered after completion replays immediately.
    let replayed: UploadCompleteEvent | undefined
    task.done((event) => {
      replayed = event
    })
    expect(replayed?.responseCode).toBe(201)

    // Starting a terminal task throws.
    expect(() => task.start()).toThrow('Cannot start')
    unsubscribe()
  })

  it('reconciles a terminal event that arrives before its queued stateChange', async () => {
    const { native, uploader } = setup()
    const states: string[] = []
    const task = uploader
      .createUploadTask({ id: 'race', url: 'https://example.com/u', source: '/f' })
      .stateChange((event) => states.push(event.state))
      .start()

    native.emitComplete(completeEvent('race'))
    // A stale UPLOADING stateChange delivered late must not reopen the task.
    native.emitStateChange({ id: 'race', state: 'UPLOADING' })
    native.emitStateChange({ id: 'race', state: 'DONE' })
    native.emitProgress({ id: 'race', bytesUploaded: 10, bytesTotal: 1000, percent: 0.01 })

    expect(task.state).toBe('DONE')
    expect(task.bytesUploaded).toBe(1000)
    expect(states).toEqual([])
    await expect(task.completion).resolves.toMatchObject({ id: 'race' })
  })

  it('fails with HTTP response details, never leaks unhandled rejections, and can retry from byte 0', async () => {
    const { native, uploader } = setup()
    const errors: UploadErrorEvent[] = []
    const task = uploader
      .createUploadTask({ id: 'fail', url: 'https://example.com/u', source: '/f', fieldName: 'file' })
      .error((event) => errors.push(event))
      .start()
    expect(native.stagedFiles.has('fail')).toBe(true)

    native.emitStateChange({ id: 'fail', state: 'FAILED' })
    native.emitError({
      id: 'fail',
      error: 'HTTP 413 error for upload fail',
      errorCode: 413,
      responseCode: 413,
      responseBody: 'too large',
    })
    expect(task.state).toBe('FAILED')
    expect(task.responseCode).toBe(413)
    expect(task.responseBody).toBe('too large')
    expect(errors).toHaveLength(1)
    expect(native.stagedFiles.has('fail')).toBe(false)
    await expect(task.completion).rejects.toThrow('HTTP 413')

    // Retry: resume() from FAILED re-arms completion for the new attempt.
    await task.resume()
    expect(native.resumedIds).toEqual(['fail'])
    expect(task.state).toBe('UPLOADING')
    native.emitStateChange({ id: 'fail', state: 'DONE' })
    native.emitComplete(completeEvent('fail'))
    await expect(task.completion).resolves.toMatchObject({ responseCode: 201 })
  })

  it('pauses and resumes (restarting from byte 0) and guards unstarted tasks', async () => {
    const { native, uploader } = setup()
    const task = uploader.createUploadTask({ id: 'pr', url: 'https://example.com/u', source: '/f' })

    await expect(task.pause()).rejects.toThrow('has not been started')
    await expect(task.resume()).rejects.toThrow('has not been started')

    task.start()
    native.emitProgress({ id: 'pr', bytesUploaded: 600, bytesTotal: 1000, percent: 0.6 })
    await task.pause()
    expect(task.state).toBe('PAUSED')
    expect(native.pausedIds).toEqual(['pr'])

    await task.resume()
    expect(task.state).toBe('UPLOADING')
    const refreshed = await task.refresh()
    expect(refreshed?.bytesUploaded).toBe(0)
    expect(task.bytesUploaded).toBe(0)
  })

  it('stops tasks, cleans up staged files, and rejects completion', async () => {
    const { native, uploader } = setup()
    const pending = uploader.createUploadTask({ id: 'p', url: 'https://example.com/u', source: '/f' })
    await pending.stop()
    expect(pending.state).toBe('STOPPED')
    expect(native.stoppedIds).toEqual([])
    await expect(pending.completion).rejects.toThrow('was stopped')

    const task = uploader
      .createUploadTask({ id: 's', url: 'https://example.com/u', source: '/f', parameters: { a: 'b' } })
      .start()
    expect(native.stagedFiles.has('s')).toBe(true)
    await task.stop()
    expect(task.state).toBe('STOPPED')
    expect(native.stoppedIds).toEqual(['s'])
    expect(native.stagedFiles.size).toBe(0)
    expect(native.snapshots.has('s')).toBe(false)
    await expect(task.completion).rejects.toThrow('was stopped')
  })

  it('stays STOPPED when stopped from its notification, whichever event arrives first', async () => {
    const { native, uploader } = setup()
    const errors: UploadErrorEvent[] = []
    const stateFirst = uploader
      .createUploadTask({ id: 'n1', url: 'https://example.com/u', source: '/f' })
      .error((event) => errors.push(event))
      .start()
    native.emitStateChange({ id: 'n1', state: 'STOPPED' })
    native.emitError({ id: 'n1', error: 'Upload stopped from its notification', errorCode: -1 })
    expect(stateFirst.state).toBe('STOPPED')
    await expect(stateFirst.completion).rejects.toThrow()

    const errorFirst = uploader
      .createUploadTask({ id: 'n2', url: 'https://example.com/u', source: '/f' })
      .error((event) => errors.push(event))
      .start()
    native.emitError({ id: 'n2', error: 'Upload stopped from its notification', errorCode: -1 })
    native.emitStateChange({ id: 'n2', state: 'STOPPED' })
    expect(errorFirst.state).toBe('STOPPED')
    await expect(errorFirst.completion).rejects.toThrow('stopped from its notification')
    expect(errors.map((event) => event.errorCode)).toEqual([-1, -1])
  })

  it('reattaches in-flight, paused, and background-completed uploads with persisted responses', async () => {
    const { native, uploader } = setup()
    native.snapshots.set('bg-done', {
      id: 'bg-done',
      url: 'https://example.com/u',
      source: '/f',
      method: 'POST',
      uploadType: 'multipart',
      state: 'DONE',
      bytesUploaded: 2048,
      bytesTotal: 2048,
      responseCode: 200,
      responseBody: '{"id":"srv-1"}',
      responseHeaders: { 'x-request-id': 'r1' },
      metadata: '{"screen":"gallery"}',
    })
    native.snapshots.set('bg-failed', {
      id: 'bg-failed',
      url: 'https://example.com/u',
      source: '/f',
      method: 'PUT',
      uploadType: 'raw',
      state: 'FAILED',
      bytesUploaded: 0,
      bytesTotal: 10,
      responseCode: 500,
      responseBody: 'boom',
      error: 'HTTP 500 error for upload bg-failed',
      errorCode: 500,
    })
    native.snapshots.set('bg-paused', {
      id: 'bg-paused',
      url: 'https://example.com/u',
      source: '/f',
      method: 'POST',
      uploadType: 'raw',
      state: 'PAUSED',
      bytesUploaded: 5,
      bytesTotal: 10,
    })

    const tasks = await uploader.getExistingUploadTasks()
    expect(tasks.map((task) => [task.id, task.state])).toEqual([
      ['bg-done', 'DONE'],
      ['bg-failed', 'FAILED'],
      ['bg-paused', 'PAUSED'],
    ])

    const doneTask = tasks[0]
    expect(doneTask?.metadata).toEqual({ screen: 'gallery' })
    expect(doneTask?.responseHeaders).toEqual({ 'x-request-id': 'r1' })
    await expect(doneTask?.completion).resolves.toEqual({
      id: 'bg-done',
      responseCode: 200,
      responseBody: '{"id":"srv-1"}',
      responseHeaders: { 'x-request-id': 'r1' },
      bytesUploaded: 2048,
      bytesTotal: 2048,
    })

    const failedErrors: UploadErrorEvent[] = []
    tasks[1]?.error((event) => failedErrors.push(event))
    expect(failedErrors).toEqual([
      {
        id: 'bg-failed',
        error: 'HTTP 500 error for upload bg-failed',
        errorCode: 500,
        responseCode: 500,
        responseBody: 'boom',
      },
    ])
    await expect(tasks[1]?.completion).rejects.toThrow('HTTP 500')

    // Reattaching again reuses live handles.
    const again = await uploader.getExistingUploadTasks()
    expect(again[0]).toBe(doneTask)
    expect(uploader.getUpload('bg-paused')).toBe(tasks[2])
    expect(uploader.getActiveUploads().map((task) => task.id)).toEqual(['bg-paused'])

    // Live events keep flowing to reattached handles.
    await tasks[2]?.resume()
    native.emitComplete(completeEvent('bg-paused'))
    expect(tasks[2]?.state).toBe('DONE')
  })

  it('acknowledges completions with completeUploadHandler and clears persisted responses', async () => {
    const { native, uploader } = setup()
    const task = uploader.createUploadTask({ id: 'ack', url: 'https://example.com/u', source: '/f' }).start()
    native.emitComplete(completeEvent('ack'))
    expect((await uploader.getExistingUploadTasks()).map((t) => t.id)).toEqual(['ack'])

    uploader.completeUploadHandler('  ')
    expect(native.acknowledgedIds).toEqual([])

    uploader.completeUploadHandler('ack')
    expect(native.acknowledgedIds).toEqual(['ack'])
    expect(uploader.getUpload('ack')).toBeUndefined()
    expect(await uploader.getExistingUploadTasks()).toEqual([])
    expect(task.state).toBe('DONE')

    // An id can be reused after acknowledgement.
    expect(() => uploader.createUploadTask({ id: 'ack', url: 'https://example.com/u', source: '/f' })).not.toThrow()
  })

  it('pauses, resumes, and stops all uploads in batch', async () => {
    const { native, uploader } = setup()
    const a = uploader.createUploadTask({ id: 'a', url: 'https://example.com/u', source: '/a' }).start()
    const b = uploader.createUploadTask({ id: 'b', url: 'https://example.com/u', source: '/b' }).start()
    const notStarted = uploader.createUploadTask({ id: 'c', url: 'https://example.com/u', source: '/c' })
    const finished = uploader.createUploadTask({ id: 'd', url: 'https://example.com/u', source: '/d' }).start()
    native.emitComplete(completeEvent('d'))

    await uploader.pauseAllUploads()
    expect(native.pausedIds.sort()).toEqual(['a', 'b'])
    expect([a.state, b.state, notStarted.state]).toEqual(['PAUSED', 'PAUSED', 'PENDING'])

    await uploader.resumeAllUploads()
    expect(native.resumedIds.sort()).toEqual(['a', 'b'])

    await uploader.stopAllUploads()
    expect(native.stoppedIds.sort()).toEqual(['a', 'b'])
    expect([a.state, b.state, notStarted.state, finished.state]).toEqual(['STOPPED', 'STOPPED', 'STOPPED', 'DONE'])
    expect(uploader.getActiveUploads()).toEqual([])
  })

  it('logs sanitized upload diagnostics through the shared logCallback', () => {
    const { native, downloader, uploader } = setup()
    const logs: Array<{ tag: string; message: string; args: unknown[] }> = []
    downloader.setConfig({
      isLogsEnabled: true,
      headers: { Authorization: 'Bearer secret-token' },
      logCallback: (tag, message, ...args) => logs.push({ tag, message, args }),
    })

    uploader
      .createUploadTask({
        id: 'log',
        url: 'https://user:pass@example.com/u?signature=abc123&expires=1',
        source: '/f',
        headers: { Cookie: 'session=xyz' },
        parameters: { token: 'param-secret' },
      })
      .start()
    native.emitError({ id: 'log', error: 'Authorization: Bearer leaked-token rejected', errorCode: 401 })

    const serialized = JSON.stringify(logs)
    expect(serialized).not.toContain('secret-token')
    expect(serialized).not.toContain('session=xyz')
    expect(serialized).not.toContain('param-secret')
    expect(serialized).not.toContain('abc123')
    expect(serialized).not.toContain('user:pass')
    expect(serialized).not.toContain('leaked-token')
    expect(serialized).toContain('signature=[REDACTED]')
    expect(logs.every((entry) => entry.tag === 'NitroBackgroundDownloader')).toBe(true)
    expect(logs.map((entry) => entry.message)).toEqual([
      'Updated configuration',
      'Created pending upload task',
      'Starting upload task',
      'Upload failed',
    ])
  })

  it('disposes native subscriptions and global listeners', () => {
    const { native, uploader } = setup()
    const events: UploadEvent[] = []
    uploader.onUploadEvent((event) => events.push(event))
    expect(native.uploadListenerCount).toBe(5)
    uploader.dispose()
    expect(native.uploadListenerCount).toBe(0)
    native.emitStateChange({ id: 'x', state: 'UPLOADING' })
    expect(events).toEqual([])
  })

  it('works without shared downloader defaults', () => {
    const native = new FakeNativeUploader()
    const uploader = createBackgroundUploader(() => native)
    uploader.createUploadTask({ id: 'solo', url: 'http://localhost:9/u', source: '/f' }).start()
    expect(native.startedRequests[0]).toMatchObject({
      headers: undefined,
      isAllowedOverMetered: true,
      isAllowedOverRoaming: true,
    })
  })
})

function partResult(partNumber: number, bytes: number): UploadPartResult {
  return {
    partNumber,
    responseCode: 200,
    responseBody: '',
    responseHeaders: { etag: `"etag-${partNumber}"` },
    bytes,
  }
}

describe('nitro-ui-background-downloader part uploads', () => {
  const partUrls = [
    'https://bucket.s3.example.com/k?partNumber=1&X-Amz-Signature=a',
    'https://bucket.s3.example.com/k?partNumber=2&X-Amz-Signature=b',
  ]

  it('infers a part upload from partUrls, defaults the method to PUT and the url to the first part', () => {
    const { native, uploader } = setup()
    const task = uploader
      .createUploadTask({
        id: 'p1',
        source: 'file:///data/video.mp4',
        partUrls: [` ${partUrls[0]} `, partUrls[1] as string],
      })
      .start()

    expect(task.uploadType).toBe('parts')
    expect(task.method).toBe('PUT')
    expect(task.url).toBe(partUrls[0] as string)
    expect(task.parts).toEqual([])
    expect(native.startedRequests[0]).toMatchObject({
      uploadType: 'parts',
      method: 'PUT',
      url: partUrls[0],
      partUrls,
      partSize: undefined,
      fieldName: undefined,
      parameters: undefined,
    })

    uploader
      .createUploadTask({
        id: 'p2',
        url: 'https://api.example.com/uploads/42',
        source: '/f',
        method: 'post',
        partUrls,
        partSize: 5 * 1024 * 1024,
        uploadType: 'parts',
      } as never)
      .start()
    expect(native.startedRequests[1]).toMatchObject({
      url: 'https://api.example.com/uploads/42',
      method: 'POST',
      partSize: 5 * 1024 * 1024,
    })
  })

  it('validates partUrls and partSize', () => {
    const { uploader } = setup()
    const base = { id: 'pv', source: '/f', partUrls }
    expect(() => uploader.createUploadTask({ ...base, partUrls: [] })).toThrow('partUrls must be a non-empty array')
    expect(() => uploader.createUploadTask({ ...base, partUrls: 'https://x' as never })).toThrow('non-empty array')
    expect(() => uploader.createUploadTask({ ...base, partUrls: [partUrls[0] as string, 7 as never] })).toThrow(
      'partUrls[1]',
    )
    expect(() => uploader.createUploadTask({ ...base, partUrls: [' '] })).toThrow('partUrls[0]')
    expect(() => uploader.createUploadTask({ ...base, partUrls: ['ftp://x'] })).toThrow('partUrls[0]')
    expect(() => uploader.createUploadTask({ ...base, fieldName: 'file' })).toThrow(
      'cannot be combined with fieldName or parameters',
    )
    expect(() => uploader.createUploadTask({ ...base, parameters: {} })).toThrow('cannot be combined')
    for (const partSize of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '10' as never]) {
      expect(() => uploader.createUploadTask({ ...base, partSize })).toThrow('partSize must be a positive integer')
    }
    expect(() =>
      uploader.createUploadTask({ id: 'pv', url: 'https://example.com/u', source: '/f', partSize: 10 }),
    ).toThrow('partSize requires partUrls')
    expect(() => uploader.createUploadTask({ ...base, uploadType: 'raw' })).toThrow("requires uploadType 'parts'")
    expect(() =>
      uploader.createUploadTask({ id: 'pv', url: 'https://example.com/u', source: '/f', uploadType: 'parts' }),
    ).toThrow("uploadType 'parts' requires partUrls")
    expect(() => uploader.createUploadTask({ id: 'pv', source: '/f' })).toThrow('url')

    expect(() => uploader.createUploadTask({ ...base, partSize: 1 })).not.toThrow()
  })

  it('surfaces a native coverage rejection from start() and stays PENDING', () => {
    const { native, uploader } = setup()
    native.startUpload = () => {
      throw new Error('Upload parts do not cover the file: 3 parts of 10 bytes for 50 bytes')
    }
    const task = uploader.createUploadTask({ id: 'cov', source: '/f', partUrls: ['https://e.com/1'], partSize: 10 })
    expect(() => task.start()).toThrow('do not cover the file')
    expect(task.state).toBe('PENDING')
    expect(native.snapshots.has('cov')).toBe(false)
  })

  it('returns every part in order on DONE, after pause/resume skips accepted parts', async () => {
    const { native, uploader } = setup()
    const events: UploadEvent[] = []
    uploader.onUploadEvent((event) => events.push(event))
    const task = uploader.createUploadTask({ id: 'pp', source: '/f', partUrls, partSize: 600 }).start()

    native.emitBegin({ id: 'pp', expectedBytes: 1000 })
    native.emitProgress({ id: 'pp', bytesUploaded: 600, bytesTotal: 1000, percent: 0.6 })
    native.acceptPart('pp', partResult(1, 600))
    native.emitProgress({ id: 'pp', bytesUploaded: 700, bytesTotal: 1000, percent: 0.7 })

    await task.pause()
    expect(task.state).toBe('PAUSED')
    const paused = await task.refresh()
    expect(paused?.parts).toEqual([partResult(1, 600)])
    expect(task.parts).toEqual([partResult(1, 600)])

    await task.resume()
    // Resume restarts at the first part not yet accepted, so progress continues from its bytes.
    expect((await task.refresh())?.bytesUploaded).toBe(600)
    native.acceptPart('pp', partResult(2, 400))
    const parts = [partResult(1, 600), partResult(2, 400)]
    native.emitComplete(
      completeEvent('pp', { responseCode: 200, responseBody: '', responseHeaders: { etag: '"etag-2"' }, parts }),
    )

    const done = await task.completion
    expect(done.parts).toEqual(parts)
    expect(task.parts).toEqual(parts)
    expect(task.state).toBe('DONE')
    expect(events.filter((event) => event.type === 'begin')).toHaveLength(1)
    const doneEvent = events.find((event) => event.type === 'done')
    expect(doneEvent?.type === 'done' ? doneEvent.parts?.map((part) => part.partNumber) : undefined).toEqual([1, 2])
  })

  it('reattaches paused and completed part uploads with their persisted parts', async () => {
    const { native, uploader } = setup()
    const base = { url: partUrls[0] as string, source: '/f', method: 'PUT' as const, uploadType: 'parts' as const }
    native.snapshots.set('bg-parts-done', {
      ...base,
      id: 'bg-parts-done',
      state: 'DONE',
      bytesUploaded: 1000,
      bytesTotal: 1000,
      responseCode: 200,
      responseBody: '',
      responseHeaders: { etag: '"etag-2"' },
      parts: [partResult(1, 600), partResult(2, 400)],
      metadata: '{"uploadId":"u-1"}',
    })
    native.snapshots.set('bg-parts-paused', {
      ...base,
      id: 'bg-parts-paused',
      state: 'PAUSED',
      bytesUploaded: 600,
      bytesTotal: 1000,
      parts: [partResult(1, 600)],
    })

    const [done, paused] = await uploader.getExistingUploadTasks()
    expect(done?.metadata).toEqual({ uploadId: 'u-1' })
    expect(done?.parts?.map((part) => part.responseHeaders.etag)).toEqual(['"etag-1"', '"etag-2"'])
    await expect(done?.completion).resolves.toMatchObject({
      id: 'bg-parts-done',
      parts: [partResult(1, 600), partResult(2, 400)],
    })
    expect(paused?.state).toBe('PAUSED')
    expect(paused?.parts).toEqual([partResult(1, 600)])

    await paused?.resume()
    expect(native.resumedIds).toEqual(['bg-parts-paused'])
    expect((await paused?.refresh())?.bytesUploaded).toBe(600)
  })

  it('stops a part upload and clears its staged part file and persisted parts', async () => {
    const { native, uploader } = setup()
    const task = uploader.createUploadTask({ id: 'ps', source: '/f', partUrls }).start()
    native.acceptPart('ps', partResult(1, 500))
    expect(native.stagedFiles.has('ps')).toBe(true)

    await task.stop()
    expect(task.state).toBe('STOPPED')
    expect(native.stagedFiles.has('ps')).toBe(false)
    expect(await uploader.getExistingUploadTasks()).toEqual([])
    await expect(task.completion).rejects.toThrow('stopped')
  })

  it('redacts presigned part URLs in logs', () => {
    const { downloader, uploader } = setup()
    const logs: unknown[][] = []
    downloader.setConfig({ isLogsEnabled: true, logCallback: (...args) => logs.push(args) })
    uploader.createUploadTask({ id: 'pl', source: '/f', partUrls }).start()
    const serialized = JSON.stringify(logs)
    expect(serialized).not.toContain('X-Amz-Signature=a')
    expect(serialized).toContain('"partCount":2')
  })
})
