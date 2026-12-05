import { describe, expect, it } from 'bun:test'
import { createBackgroundDownloader, type NativeBackgroundDownloaderBridge } from '../src/downloader'
import type {
  DownloadBeginEvent,
  DownloadCompleteEvent,
  DownloadDirectories,
  DownloadErrorEvent,
  DownloadProgressEvent,
  DownloadStateChangeEvent,
  NativeDownloaderConfig,
  NativeDownloadRequest,
  NativeDownloadTaskSnapshot,
  NativeLogEvent,
} from '../src/specs/BackgroundDownloader.nitro'
import type { DownloadEvent, LiveActivityOptions, TransferMetadata } from '../src/types'

class FakeNativeDownloader implements NativeBackgroundDownloaderBridge {
  readonly configs: NativeDownloaderConfig[] = []
  readonly startedRequests: NativeDownloadRequest[] = []
  readonly pausedIds: string[] = []
  readonly resumedIds: string[] = []
  readonly stoppedIds: string[] = []
  readonly completedHandlers: string[] = []
  getDirectoriesCalls = 0

  readonly snapshots = new Map<string, NativeDownloadTaskSnapshot>()
  directories: DownloadDirectories = {
    documents: '/app/Documents',
    caches: '/app/Caches',
    temporary: '/app/tmp',
  }

  private readonly beginListeners = new Set<(event: DownloadBeginEvent) => void>()
  private readonly progressListeners = new Set<(event: DownloadProgressEvent) => void>()
  private readonly completeListeners = new Set<(event: DownloadCompleteEvent) => void>()
  private readonly errorListeners = new Set<(event: DownloadErrorEvent) => void>()
  private readonly stateChangeListeners = new Set<(event: DownloadStateChangeEvent) => void>()

  setConfig(config: NativeDownloaderConfig): void {
    this.configs.push(config)
  }

  getDirectories(): DownloadDirectories {
    this.getDirectoriesCalls += 1
    return this.directories
  }

  startDownload(request: NativeDownloadRequest): NativeDownloadTaskSnapshot {
    this.startedRequests.push(request)
    const snapshot: NativeDownloadTaskSnapshot = {
      id: request.id,
      url: request.url,
      destination: request.destination,
      state: 'DOWNLOADING',
      bytesDownloaded: 0,
      bytesTotal: -1,
      metadata: request.metadata,
    }
    this.snapshots.set(request.id, snapshot)
    return snapshot
  }

  async pauseDownload(id: string): Promise<void> {
    this.pausedIds.push(id)
    const current = this.snapshots.get(id)
    if (!current) throw new Error(`Missing task ${id}`)
    this.snapshots.set(id, { ...current, state: 'PAUSED' })
    this.emitStateChange({ id, state: 'PAUSED' })
  }

  async resumeDownload(id: string): Promise<void> {
    this.resumedIds.push(id)
    const current = this.snapshots.get(id)
    if (!current) throw new Error(`Missing task ${id}`)
    this.snapshots.set(id, { ...current, state: 'DOWNLOADING' })
    this.emitStateChange({ id, state: 'DOWNLOADING' })
  }

  async stopDownload(id: string): Promise<void> {
    this.stoppedIds.push(id)
    this.snapshots.delete(id)
    this.emitStateChange({ id, state: 'STOPPED' })
  }

  async getDownload(id: string): Promise<NativeDownloadTaskSnapshot | undefined> {
    return this.snapshots.get(id)
  }

  async getExistingDownloadTasks(): Promise<NativeDownloadTaskSnapshot[]> {
    return [...this.snapshots.values()]
  }

  completeHandler(jobId: string): void {
    this.completedHandlers.push(jobId)
  }

  addOnBeginListener(listener: (event: DownloadBeginEvent) => void) {
    this.beginListeners.add(listener)
    return { remove: () => void this.beginListeners.delete(listener) }
  }

  addOnProgressListener(listener: (event: DownloadProgressEvent) => void) {
    this.progressListeners.add(listener)
    return { remove: () => void this.progressListeners.delete(listener) }
  }

  addOnCompleteListener(listener: (event: DownloadCompleteEvent) => void) {
    this.completeListeners.add(listener)
    return { remove: () => void this.completeListeners.delete(listener) }
  }

  addOnErrorListener(listener: (event: DownloadErrorEvent) => void) {
    this.errorListeners.add(listener)
    return { remove: () => void this.errorListeners.delete(listener) }
  }

  addOnStateChangeListener(listener: (event: DownloadStateChangeEvent) => void) {
    this.stateChangeListeners.add(listener)
    return { remove: () => void this.stateChangeListeners.delete(listener) }
  }

  emitBegin(event: DownloadBeginEvent): void {
    for (const listener of this.beginListeners) listener(event)
  }

  emitProgress(event: DownloadProgressEvent): void {
    const current = this.snapshots.get(event.id)
    if (current) {
      this.snapshots.set(event.id, {
        ...current,
        bytesDownloaded: event.bytesDownloaded,
        bytesTotal: event.bytesTotal,
      })
    }
    for (const listener of this.progressListeners) listener(event)
  }

  emitComplete(event: DownloadCompleteEvent): void {
    const current = this.snapshots.get(event.id)
    if (current) {
      this.snapshots.set(event.id, {
        ...current,
        state: 'DONE',
        bytesDownloaded: event.bytesDownloaded,
        bytesTotal: event.bytesTotal,
      })
    }
    for (const listener of this.completeListeners) listener(event)
  }

  emitError(event: DownloadErrorEvent): void {
    const current = this.snapshots.get(event.id)
    if (current) {
      this.snapshots.set(event.id, {
        ...current,
        state: 'FAILED',
        error: event.error,
      })
    }
    for (const listener of this.errorListeners) listener(event)
  }

  emitStateChange(event: DownloadStateChangeEvent): void {
    for (const listener of this.stateChangeListeners) listener(event)
  }

  get listenerCounts() {
    return {
      begin: this.beginListeners.size,
      progress: this.progressListeners.size,
      complete: this.completeListeners.size,
      error: this.errorListeners.size,
      stateChange: this.stateChangeListeners.size,
    }
  }
}

describe('nitro-ui-background-downloader', () => {
  it('validates setConfig, exposes lazy directories, and strips null header overrides', () => {
    const native = new FakeNativeDownloader()
    let nativeResolved = 0
    const manager = createBackgroundDownloader(() => {
      nativeResolved += 1
      return native
    })

    // Creating the manager and referencing `directories` does not eagerly touch native.
    const dirs = manager.directories
    expect(nativeResolved).toBe(0)
    expect(native.getDirectoriesCalls).toBe(0)

    expect(dirs.documents).toBe('/app/Documents')
    expect(dirs.caches).toBe('/app/Caches')
    expect(dirs.temporary).toBe('/app/tmp')
    expect(manager.getDirectories()).toEqual(native.directories)
    expect(native.getDirectoriesCalls).toBe(4)

    expect(() => manager.setConfig({ progressInterval: -1 })).toThrow('progressInterval')
    expect(() => manager.setConfig({ progressInterval: Number.NaN })).toThrow('progressInterval')
    expect(() => manager.setConfig({ progressMinBytes: -10 })).toThrow('progressMinBytes')
    expect(() => manager.setConfig({ progressMinBytes: Number.POSITIVE_INFINITY })).toThrow('progressMinBytes')
    expect(() => manager.setConfig({ maxParallelDownloads: 0 })).toThrow('maxParallelDownloads')
    expect(() => manager.setConfig({ maxParallelDownloads: Number.NaN })).toThrow('maxParallelDownloads')

    manager.setConfig({
      sessionIdentifier: 'com.example.downloads',
      allowsCellularAccess: false,
      progressInterval: 100,
      progressMinBytes: 65536,
      maxParallelDownloads: 2,
      headers: {
        Authorization: 'Bearer global-token',
        'X-Client': 'nitroui',
        'X-Removed-Default': null,
      },
    })

    expect(native.configs).toEqual([
      {
        sessionIdentifier: 'com.example.downloads',
        allowsCellularAccess: false,
        progressInterval: 100,
        progressMinBytes: 65536,
        maxParallelDownloads: 2,
        headers: {
          Authorization: 'Bearer global-token',
          'X-Client': 'nitroui',
        },
      },
    ])

    // Per-task headers override and strip global defaults via null.
    manager
      .createDownloadTask({
        id: 'asset-1',
        url: 'https://example.com/archive.zip',
        destination: '/app/Documents/archive.zip',
        headers: {
          Authorization: null,
          'X-Custom': '1',
        },
      })
      .start()

    expect(native.startedRequests[0]?.headers).toEqual({
      'X-Client': 'nitroui',
      'X-Custom': '1',
    })

    // Stripping all global headers passes an explicit empty object so native does not re-apply defaults.
    manager
      .createDownloadTask({
        id: 'asset-2',
        url: 'https://example.com/public.zip',
        destination: '/app/Documents/public.zip',
        headers: {
          authorization: null,
          'x-client': null,
        },
      })
      .start()

    expect(native.startedRequests[1]?.headers).toEqual({})
  })

  it('creates PENDING tasks without native I/O until start(), strips file://, validates fields, and supports stop()', async () => {
    const native = new FakeNativeDownloader()
    const manager = createBackgroundDownloader(() => native)

    expect(() =>
      manager.createDownloadTask({ id: '   ', url: 'https://example.com/a', destination: '/tmp/a' }),
    ).toThrow('non-empty string')
    expect(() => manager.createDownloadTask({ id: 'a', url: 'ftp://example.com/a', destination: '/tmp/a' })).toThrow(
      'http://',
    )
    expect(() => manager.createDownloadTask({ id: 'a', url: 'https://example.com/a', destination: 'file://' })).toThrow(
      'destination',
    )

    const pending = manager.createDownloadTask({
      id: 'job-1',
      url: 'https://example.com/file.bin',
      destination: 'file:///app/Documents/file.bin',
      metadata: { track: 4, offline: true },
    })

    // No native I/O or listener registration before start()
    expect(pending.state).toBe('PENDING')
    expect(pending.destination).toBe('/app/Documents/file.bin')
    expect(pending.metadata).toEqual({ track: 4, offline: true })
    expect(native.startedRequests).toHaveLength(0)

    // Duplicate ID is rejected even while PENDING
    expect(() =>
      manager.createDownloadTask({
        id: 'job-1',
        url: 'https://example.com/file.bin',
        destination: '/app/Documents/file.bin',
      }),
    ).toThrow('already PENDING')

    // Stopping before start() transitions locally to STOPPED without invoking native I/O
    await pending.stop()
    expect(pending.state).toBe('STOPPED')
    expect(native.stoppedIds).toHaveLength(0)
    expect(() => pending.start()).toThrow('STOPPED')

    // Reusing an ID after stopping succeeds
    const started = manager
      .createDownloadTask({
        id: 'job-1',
        url: 'https://example.com/file.bin',
        destination: 'FILE:///app/Documents/file.bin',
        metadata: { retry: 1 },
      })
      .start()

    expect(started.state).toBe('DOWNLOADING')
    expect(native.startedRequests).toHaveLength(1)
    expect(native.startedRequests[0]?.destination).toBe('/app/Documents/file.bin')
    expect(native.startedRequests[0]?.metadata).toBe('{"retry":1}')

    // Calling start() again on an active task is a no-op
    expect(started.start()).toBe(started)
    expect(native.startedRequests).toHaveLength(1)

    await started.stop()
    expect(started.state).toBe('STOPPED')
    expect(native.stoppedIds).toEqual(['job-1'])
  })

  it('enforces single-fire begin across pause/resume, delivers events, and resolves completion', async () => {
    const native = new FakeNativeDownloader()
    const manager = createBackgroundDownloader(() => native)

    const beginEvents: DownloadBeginEvent[] = []
    const progressEvents: DownloadProgressEvent[] = []
    const doneEvents: DownloadCompleteEvent[] = []
    const globalEvents: DownloadEvent[] = []

    const unsubscribe = manager.onDownloadEvent((event) => globalEvents.push(event))

    const metadata: TransferMetadata = { episode: 3, quality: '1080p' }
    const task = manager
      .createDownloadTask({
        id: 'video-1',
        url: 'https://cdn.example.com/clip.mp4',
        destination: '/app/Documents/clip.mp4',
        metadata,
      })
      .begin((event) => beginEvents.push(event))
      .progress((event) => progressEvents.push(event))
      .done((event) => doneEvents.push(event))
      .start()

    expect(task.metadata).toEqual({ episode: 3, quality: '1080p' })

    native.emitBegin({
      id: 'video-1',
      expectedBytes: 1000,
      statusCode: 200,
      headers: { 'content-type': 'video/mp4' },
    })

    await task.pause()
    expect(task.state).toBe('PAUSED')
    await task.resume()
    expect(task.state).toBe('DOWNLOADING')

    // Even if native emits a duplicate begin after resume, JS guarantees single-fire.
    native.emitBegin({
      id: 'video-1',
      expectedBytes: 1000,
      statusCode: 206,
      headers: { 'content-type': 'video/mp4' },
    })

    native.emitProgress({
      id: 'video-1',
      bytesDownloaded: 500,
      bytesTotal: 1000,
      percent: 0.5,
    })
    native.emitProgress({
      id: 'video-1',
      bytesDownloaded: 250,
      bytesTotal: -1,
      percent: -1,
    })
    native.emitComplete({
      id: 'video-1',
      location: '/app/Documents/clip.mp4',
      bytesDownloaded: 1000,
      bytesTotal: 1000,
    })

    const completed = await task.completion
    expect(completed.location).toBe('/app/Documents/clip.mp4')
    expect(task.state).toBe('DONE')
    expect(task.statusCode).toBe(200)
    expect(task.bytesDownloaded).toBe(1000)
    expect(task.bytesTotal).toBe(1000)

    expect(beginEvents).toHaveLength(1)
    expect(globalEvents.filter((e) => e.type === 'begin')).toHaveLength(1)
    expect(progressEvents.map((e) => e.percent)).toEqual([0.5, -1])
    expect(doneEvents).toHaveLength(1)

    // Late done() listener receives the completed event immediately.
    let lateDone: DownloadCompleteEvent | undefined
    task.done((event) => {
      lateDone = event
    })
    expect(lateDone).toEqual(completed)

    const countBeforeUnsub = globalEvents.length
    unsubscribe()
    native.emitStateChange({ id: 'video-1', state: 'DONE' })
    expect(globalEvents).toHaveLength(countBeforeUnsub)
  })

  it('waits for the network when a Wi-Fi-only download loses Wi-Fi, then resumes from its offset (#78)', async () => {
    const native = new FakeNativeDownloader()
    const manager = createBackgroundDownloader(() => native)
    const states: string[] = []
    const errors: DownloadErrorEvent[] = []
    const begins: DownloadBeginEvent[] = []

    const task = manager
      .createDownloadTask({
        id: 'wifi-only',
        url: 'https://cdn.example.com/big.bin',
        destination: '/app/Caches/big.bin',
        isAllowedOverMetered: false,
      })
      .begin((event) => begins.push(event))
      .stateChange((event) => states.push(event.state))
      .error((event) => errors.push(event))
      .start()
    expect(native.startedRequests[0]?.isAllowedOverMetered).toBe(false)

    native.emitBegin({ id: 'wifi-only', expectedBytes: 1000, statusCode: 200, headers: {} })
    native.emitProgress({ id: 'wifi-only', bytesDownloaded: 400, bytesTotal: 1000, percent: 0.4 })

    // Wi-Fi drops: Android pauses the task and keeps its .part file instead of failing it.
    native.emitStateChange({ id: 'wifi-only', state: 'PAUSED' })
    expect(task.state).toBe('PAUSED')
    expect(task.bytesDownloaded).toBe(400)

    // Wi-Fi returns: Android re-queues the task, then resumes it with a Range request.
    native.emitStateChange({ id: 'wifi-only', state: 'PENDING' })
    native.emitStateChange({ id: 'wifi-only', state: 'DOWNLOADING' })
    native.emitBegin({ id: 'wifi-only', expectedBytes: 1000, statusCode: 206, headers: {} })
    native.emitProgress({ id: 'wifi-only', bytesDownloaded: 700, bytesTotal: 1000, percent: 0.7 })
    native.emitStateChange({ id: 'wifi-only', state: 'DONE' })
    native.emitComplete({ id: 'wifi-only', location: '/app/Caches/big.bin', bytesDownloaded: 1000, bytesTotal: 1000 })

    const completed = await task.completion
    expect(completed.bytesDownloaded).toBe(1000)
    expect(task.state).toBe('DONE')
    expect(states).toEqual(['PAUSED', 'PENDING', 'DOWNLOADING', 'DONE'])
    expect(begins).toHaveLength(1)
    expect(errors).toHaveLength(0)
  })

  it('supports pause, resume, refresh, and batch download controls', async () => {
    const native = new FakeNativeDownloader()
    const manager = createBackgroundDownloader(() => native)

    const t1 = manager.createDownloadTask({ id: 'd1', url: 'https://example.com/1', destination: '/app/1' }).start()
    const t2 = manager.createDownloadTask({ id: 'd2', url: 'https://example.com/2', destination: '/app/2' }).start()
    const unstarted = manager.createDownloadTask({ id: 'd3', url: 'https://example.com/3', destination: '/app/3' })

    expect(manager.getActiveDownloads().map((t) => t.id)).toEqual(['d1', 'd2', 'd3'])

    // pauseAllDownloads pauses started downloads without failing on unstarted PENDING tasks.
    await manager.pauseAllDownloads()
    expect(t1.state).toBe('PAUSED')
    expect(t2.state).toBe('PAUSED')
    expect(unstarted.state).toBe('PENDING')
    expect(native.pausedIds).toEqual(['d1', 'd2'])

    await manager.resumeAllDownloads()
    expect(t1.state).toBe('DOWNLOADING')
    expect(t2.state).toBe('DOWNLOADING')
    expect(native.resumedIds).toEqual(['d1', 'd2'])

    native.snapshots.set('d1', {
      ...native.snapshots.get('d1')!,
      bytesDownloaded: 420,
      bytesTotal: 840,
      metadata: JSON.stringify({ synced: true }),
    })
    const refreshed = await t1.refresh()
    expect(refreshed?.bytesDownloaded).toBe(420)
    expect(refreshed?.metadata).toEqual({ synced: true })
    expect(t1.bytesDownloaded).toBe(420)

    await manager.stopAllDownloads()
    expect(t1.state).toBe('STOPPED')
    expect(t2.state).toBe('STOPPED')
    expect(unstarted.state).toBe('STOPPED')
    expect(manager.getActiveDownloads()).toHaveLength(0)
  })

  it('rejects completion on error or stop and does not leak unhandled rejections when unawaited', async () => {
    const native = new FakeNativeDownloader()
    const manager = createBackgroundDownloader(() => native)

    const errorEvents: DownloadErrorEvent[] = []
    const unawaitedTask = manager
      .createDownloadTask({ id: 'fail-unawaited', url: 'https://example.com/404', destination: '/app/404' })
      .error((event) => errorEvents.push(event))
      .start()

    native.emitError({ id: 'fail-unawaited', error: 'HTTP 404 error', errorCode: 404 })
    expect(unawaitedTask.state).toBe('FAILED')
    expect(unawaitedTask.errorMessage).toBe('HTTP 404 error')
    expect(errorEvents).toHaveLength(1)

    // Accessing completion after failure returns a rejected promise.
    await expect(unawaitedTask.completion).rejects.toThrow('HTTP 404 error')

    const awaitedTask = manager
      .createDownloadTask({ id: 'stop-awaited', url: 'https://example.com/c', destination: '/app/c' })
      .start()
    const completion = awaitedTask.completion
    await awaitedTask.stop()
    await expect(completion).rejects.toThrow('stopped')
  })

  it('fails on a full disk with the native message and reattaches the persisted FAILED task as settled, not active', async () => {
    const native = new FakeNativeDownloader()
    const manager = createBackgroundDownloader(() => native)
    const order: string[] = []
    const noSpace = 'write failed: ENOSPC (No space left on device)'

    const task = manager
      .createDownloadTask({
        id: 'disk-full',
        url: 'https://example.com/1Gb.dat',
        destination: '/app/Documents/1Gb.dat',
      })
      .stateChange((event) => order.push(`state:${event.state}`))
      .error((event) => order.push(`error:${event.error}`))
      .start()

    // Native emits stateChange(FAILED) before error, as every failure path does.
    native.emitStateChange({ id: 'disk-full', state: 'FAILED' })
    native.emitError({ id: 'disk-full', error: noSpace })
    expect(order).toEqual(['state:FAILED', `error:${noSpace}`])
    expect(task.state).toBe('FAILED')
    await expect(task.completion).rejects.toThrow('No space left on device')

    // After a relaunch, native reports the persisted FAILED record (the engine now persists it even
    // when the first tasks.json write hits ENOSPC).
    const relaunched = new FakeNativeDownloader()
    relaunched.snapshots.set('disk-full', {
      id: 'disk-full',
      url: 'https://example.com/1Gb.dat',
      destination: '/app/Documents/1Gb.dat',
      state: 'FAILED',
      bytesDownloaded: 619_196_416,
      bytesTotal: 1_073_741_824,
      statusCode: 200,
      error: noSpace,
    })
    const restartedManager = createBackgroundDownloader(() => relaunched)
    const [reattached] = await restartedManager.getExistingDownloadTasks()
    expect(reattached?.state).toBe('FAILED')
    expect(reattached?.errorMessage).toBe(noSpace)
    expect(restartedManager.getActiveDownloads()).toHaveLength(0)

    const lateErrors: string[] = []
    reattached?.error((event) => lateErrors.push(event.error))
    expect(lateErrors).toEqual([noSpace])
    await expect(reattached!.completion).rejects.toThrow('No space left on device')

    // A FAILED task is not resumed by resumeAllDownloads.
    await restartedManager.resumeAllDownloads()
    expect(relaunched.resumedIds).toEqual([])
  })

  it('reattaches persisted downloads with parsed transfer metadata without duplicating live handles', async () => {
    const native = new FakeNativeDownloader()
    const manager = createBackgroundDownloader(() => native)

    native.snapshots.set('persisted-paused', {
      id: 'persisted-paused',
      url: 'https://example.com/model.bin',
      destination: '/app/Documents/model.bin',
      state: 'PAUSED',
      bytesDownloaded: 1024,
      bytesTotal: 4096,
      metadata: JSON.stringify({ model: 'v2', shards: [1, 2] }),
    })
    native.snapshots.set('persisted-done', {
      id: 'persisted-done',
      url: 'https://example.com/finished.bin',
      destination: '/app/Documents/finished.bin',
      state: 'DONE',
      bytesDownloaded: 2048,
      bytesTotal: 2048,
      statusCode: 200,
      metadata: JSON.stringify({ finishedInBg: true }),
    })

    const live = manager
      .createDownloadTask({
        id: 'live-1',
        url: 'https://example.com/live.bin',
        destination: '/app/Documents/live.bin',
      })
      .start()

    const reattached = await manager.getExistingDownloadTasks()
    expect(reattached.map((t) => t.id).sort()).toEqual(['live-1', 'persisted-done', 'persisted-paused'])
    expect(manager.getDownload('live-1')).toBe(live)

    const persistedPaused = manager.getDownload('persisted-paused')!
    expect(persistedPaused.state).toBe('PAUSED')
    expect(persistedPaused.bytesDownloaded).toBe(1024)
    expect(persistedPaused.metadata).toEqual({ model: 'v2', shards: [1, 2] })

    await persistedPaused.resume()
    expect(persistedPaused.state).toBe('DOWNLOADING')

    const persistedDone = manager.getDownload('persisted-done')!
    expect(persistedDone.metadata).toEqual({ finishedInBg: true })
    let lateDoneLocation: string | undefined
    persistedDone.done((e) => {
      lateDoneLocation = e.location
    })
    expect(lateDoneLocation).toBe('/app/Documents/finished.bin')
    await expect(persistedDone.completion).resolves.toMatchObject({ location: '/app/Documents/finished.bin' })
  })

  it('forwards completeHandler and cleans up native subscriptions on dispose', () => {
    const native = new FakeNativeDownloader()
    const manager = createBackgroundDownloader(() => native)

    manager.completeHandler('   ')
    expect(native.completedHandlers).toHaveLength(0)

    manager.completeHandler('com.example.session')
    expect(native.completedHandlers).toEqual(['com.example.session'])

    manager.onDownloadEvent(() => {})
    expect(native.listenerCounts).toEqual({ begin: 1, progress: 1, complete: 1, error: 1, stateChange: 1 })

    manager.dispose()
    expect(native.listenerCounts).toEqual({ begin: 0, progress: 0, complete: 0, error: 0, stateChange: 0 })
  })

  it('emits sanitized diagnostic logs via isLogsEnabled and logCallback without leaking secrets', async () => {
    const native = new FakeNativeDownloader()
    const manager = createBackgroundDownloader(() => native)

    const logs: Array<{ tag: string; message: string; args: unknown[] }> = []
    const callback = (tag: string, message: string, ...args: unknown[]) => {
      logs.push({ tag, message, args })
    }

    // Disabled by default: nothing logged.
    manager.setConfig({
      isLogsEnabled: false,
      logCallback: callback,
      headers: { Authorization: 'Bearer super-secret-global-token', Cookie: 'session=abc123' },
    })
    expect(logs).toHaveLength(0)

    // Enable sanitized logging.
    manager.setConfig({
      isLogsEnabled: true,
      logCallback: callback,
      headers: { Authorization: 'Bearer super-secret-global-token', 'X-Api-Key': 'raw-api-key' },
    })

    const task = manager
      .createDownloadTask({
        id: 'secure-1',
        url: 'https://user:pass@cdn.example.com/private.bin?token=url-secret-token&sig=xyz',
        destination: '/app/Documents/private.bin',
        headers: { 'X-Custom-Token': 'custom-secret-value' },
        metadata: { secretNote: 'never-log-raw-metadata' },
      })
      .start()

    native.emitBegin({
      id: 'secure-1',
      expectedBytes: 512,
      statusCode: 200,
      headers: { 'set-cookie': 'sid=very-secret-cookie', 'content-type': 'application/octet-stream' },
    })
    native.emitComplete({
      id: 'secure-1',
      location: '/app/Documents/private.bin',
      bytesDownloaded: 512,
      bytesTotal: 512,
    })
    await task.completion

    expect(logs.length).toBeGreaterThanOrEqual(4)
    expect(logs.every((entry) => entry.tag.length > 0 && entry.message.length > 0)).toBe(true)

    const serializedLogs = JSON.stringify(logs)
    // Header names and payload sizes are logged...
    expect(serializedLogs).toContain('Authorization')
    expect(serializedLogs).toContain('X-Custom-Token')
    expect(serializedLogs).toContain('set-cookie')
    // ...while sensitive header values, tokens, cookies, credentials, and raw metadata values are never leaked.
    expect(serializedLogs).not.toContain('super-secret-global-token')
    expect(serializedLogs).not.toContain('raw-api-key')
    expect(serializedLogs).not.toContain('custom-secret-value')
    expect(serializedLogs).not.toContain('very-secret-cookie')
    expect(serializedLogs).not.toContain('url-secret-token')
    expect(serializedLogs).not.toContain('user:pass')
    expect(serializedLogs).not.toContain('never-log-raw-metadata')
  })

  it('applies default iosDataProtection, respects global setConfig and per-task overrides, and validates values', () => {
    const native = new FakeNativeDownloader()
    const manager = createBackgroundDownloader(() => native)

    // Defaults to 'completeUntilFirstUserAuthentication' without calling setConfig.
    manager
      .createDownloadTask({
        id: 'dp-default',
        url: 'https://example.com/default.bin',
        destination: '/app/Documents/default.bin',
      })
      .start()
    expect(native.startedRequests[0]?.iosDataProtection).toBe('completeUntilFirstUserAuthentication')

    // Rejects invalid runtime values in setConfig and createDownloadTask.
    expect(() => manager.setConfig({ iosDataProtection: 'invalid' as unknown as 'none' })).toThrow('iosDataProtection')
    expect(() =>
      manager.createDownloadTask({
        id: 'dp-invalid',
        url: 'https://example.com/bad.bin',
        destination: '/app/Documents/bad.bin',
        iosDataProtection: 'invalid' as unknown as 'none',
      }),
    ).toThrow('iosDataProtection')

    // Global setConfig value is forwarded to native and inherited by tasks.
    manager.setConfig({ iosDataProtection: 'completeUnlessOpen' })
    expect(native.configs[0]?.iosDataProtection).toBe('completeUnlessOpen')

    manager
      .createDownloadTask({
        id: 'dp-inherited',
        url: 'https://example.com/inherited.bin',
        destination: '/app/Documents/inherited.bin',
      })
      .start()
    expect(native.startedRequests[1]?.iosDataProtection).toBe('completeUnlessOpen')

    // Per-task override takes precedence over global setConfig.
    manager
      .createDownloadTask({
        id: 'dp-override-complete',
        url: 'https://example.com/complete.bin',
        destination: '/app/Documents/complete.bin',
        iosDataProtection: 'complete',
      })
      .start()
    expect(native.startedRequests[2]?.iosDataProtection).toBe('complete')

    manager
      .createDownloadTask({
        id: 'dp-override-none',
        url: 'https://example.com/none.bin',
        destination: '/app/Documents/none.bin',
        iosDataProtection: 'none',
      })
      .start()
    expect(native.startedRequests[3]?.iosDataProtection).toBe('none')
  })

  it('validates maxRedirects as a non-negative integer and forwards it to native', () => {
    const native = new FakeNativeDownloader()
    const manager = createBackgroundDownloader(() => native)

    expect(() =>
      manager.createDownloadTask({
        id: 'redir-neg',
        url: 'https://example.com/a',
        destination: '/app/Documents/a',
        maxRedirects: -1,
      }),
    ).toThrow('maxRedirects')
    expect(() =>
      manager.createDownloadTask({
        id: 'redir-float',
        url: 'https://example.com/a',
        destination: '/app/Documents/a',
        maxRedirects: 1.5,
      }),
    ).toThrow('maxRedirects')
    expect(() =>
      manager.createDownloadTask({
        id: 'redir-nan',
        url: 'https://example.com/a',
        destination: '/app/Documents/a',
        maxRedirects: Number.NaN,
      }),
    ).toThrow('maxRedirects')
    expect(() =>
      manager.createDownloadTask({
        id: 'redir-inf',
        url: 'https://example.com/a',
        destination: '/app/Documents/a',
        maxRedirects: Number.POSITIVE_INFINITY,
      }),
    ).toThrow('maxRedirects')

    // Omitted when not specified
    manager
      .createDownloadTask({
        id: 'redir-unset',
        url: 'https://example.com/unset',
        destination: '/app/Documents/unset',
      })
      .start()
    expect(native.startedRequests[0]?.maxRedirects).toBeUndefined()

    // 0 (no redirects allowed) and positive integers are forwarded cleanly
    manager
      .createDownloadTask({
        id: 'redir-zero',
        url: 'https://example.com/zero',
        destination: '/app/Documents/zero',
        maxRedirects: 0,
      })
      .start()
    expect(native.startedRequests[1]?.maxRedirects).toBe(0)

    manager
      .createDownloadTask({
        id: 'redir-three',
        url: 'https://example.com/three',
        destination: '/app/Documents/three',
        maxRedirects: 3,
      })
      .start()
    expect(native.startedRequests[2]?.maxRedirects).toBe(3)
  })

  it('reconciles PAUSED and STOPPED state immediately and deduplicates delayed native stateChange events', async () => {
    const native = new FakeNativeDownloader()
    // Simulate callAndForget arriving after pauseDownload/stopDownload promises settle.
    native.pauseDownload = async (id: string) => {
      native.pausedIds.push(id)
      const current = native.snapshots.get(id)
      if (!current) throw new Error(`Missing task ${id}`)
      native.snapshots.set(id, { ...current, state: 'PAUSED' })
    }
    native.stopDownload = async (id: string) => {
      native.stoppedIds.push(id)
      native.snapshots.delete(id)
    }

    const manager = createBackgroundDownloader(() => native)
    const observedStates: string[] = []
    manager.onDownloadEvent((event) => {
      if (event.id === 'async-state' && event.type === 'stateChange') {
        observedStates.push(event.state)
      }
    })

    const task = manager
      .createDownloadTask({
        id: 'async-state',
        url: 'https://example.com/async.bin',
        destination: '/app/Documents/async.bin',
      })
      .start()

    await task.pause()
    expect(task.state).toBe('PAUSED')
    // Delayed native callback must not emit a duplicate PAUSED event.
    native.emitStateChange({ id: 'async-state', state: 'PAUSED' })

    await task.stop()
    expect(task.state).toBe('STOPPED')
    // Delayed native callback must not emit a duplicate STOPPED event.
    native.emitStateChange({ id: 'async-state', state: 'STOPPED' })

    expect(observedStates).toEqual(['PAUSED', 'STOPPED'])
  })

  it('forwards showNotificationsEnabled via setConfig and derives metered/roaming defaults from cellular policy', () => {
    const native = new FakeNativeDownloader()
    const manager = createBackgroundDownloader(() => native)

    // Default cellular policy is true -> both metered and roaming default to true.
    manager
      .createDownloadTask({
        id: 'default-policy',
        url: 'https://example.com/default.bin',
        destination: '/app/Documents/default.bin',
      })
      .start()

    expect(native.startedRequests[0]?.isAllowedOverMetered).toBe(true)
    expect(native.startedRequests[0]?.isAllowedOverRoaming).toBe(true)

    // Configuring showNotificationsEnabled and disabling global allowsCellularAccess.
    manager.setConfig({
      showNotificationsEnabled: false,
      allowsCellularAccess: false,
    })

    expect(native.configs[0]).toEqual({
      showNotificationsEnabled: false,
      allowsCellularAccess: false,
    })

    // Inherits false from global allowsCellularAccess when per-task options are omitted.
    manager
      .createDownloadTask({
        id: 'inherit-global-false',
        url: 'https://example.com/global-false.bin',
        destination: '/app/Documents/global-false.bin',
      })
      .start()

    expect(native.startedRequests[1]?.isAllowedOverMetered).toBe(false)
    expect(native.startedRequests[1]?.isAllowedOverRoaming).toBe(false)

    // Per-task allowsCellularAccess overrides global cellular policy for both metered & roaming.
    manager
      .createDownloadTask({
        id: 'override-cellular-true',
        url: 'https://example.com/cellular-true.bin',
        destination: '/app/Documents/cellular-true.bin',
        allowsCellularAccess: true,
      })
      .start()

    expect(native.startedRequests[2]?.allowsCellularAccess).toBe(true)
    expect(native.startedRequests[2]?.isAllowedOverMetered).toBe(true)
    expect(native.startedRequests[2]?.isAllowedOverRoaming).toBe(true)

    // Explicit per-task metered and roaming overrides take precedence independently.
    manager
      .createDownloadTask({
        id: 'explicit-network-overrides',
        url: 'https://example.com/overrides.bin',
        destination: '/app/Documents/overrides.bin',
        allowsCellularAccess: true,
        isAllowedOverMetered: false,
        isAllowedOverRoaming: false,
      })
      .start()

    expect(native.startedRequests[3]?.allowsCellularAccess).toBe(true)
    expect(native.startedRequests[3]?.isAllowedOverMetered).toBe(false)
    expect(native.startedRequests[3]?.isAllowedOverRoaming).toBe(false)

    // Explicit true overrides even when global allowsCellularAccess is false.
    manager
      .createDownloadTask({
        id: 'explicit-metered-only',
        url: 'https://example.com/metered-only.bin',
        destination: '/app/Documents/metered-only.bin',
        isAllowedOverMetered: true,
      })
      .start()

    expect(native.startedRequests[4]?.isAllowedOverMetered).toBe(true)
    expect(native.startedRequests[4]?.isAllowedOverRoaming).toBe(false)

    // Enabling showNotificationsEnabled forwards true.
    manager.setConfig({ showNotificationsEnabled: true })
    expect(native.configs[1]).toEqual({ showNotificationsEnabled: true })
  })

  it('keeps Live Activities off by default and merges global and per-task options into the native request', () => {
    const native = new FakeNativeDownloader()
    const manager = createBackgroundDownloader(() => native)
    const start = (id: string, liveActivity?: boolean | LiveActivityOptions) =>
      manager
        .createDownloadTask({
          id,
          url: `https://example.com/${id}.bin`,
          destination: `/app/Documents/${id}.bin`,
          liveActivity,
        })
        .start()

    // Off by default: the request carries no liveActivity key, so native requests nothing.
    start('default-off')
    expect(native.startedRequests[0]).not.toHaveProperty('liveActivity')

    // A per-task `true` turns it on without any global config.
    start('task-on', true)
    expect(native.startedRequests[1]?.liveActivity).toEqual({})

    // A per-task object without `enabled` doesn't turn it on.
    start('task-object-only', { title: 'Report' })
    expect(native.startedRequests[2]).not.toHaveProperty('liveActivity')

    manager.setConfig({
      liveActivity: { enabled: true, title: 'NitroWind downloads', progressTemplate: '{percent} · {transferred}' },
    })
    // Turning it on globally sends no native config of its own; only updateInterval reaches native.
    expect(native.configs[0]).toEqual({})

    start('global-on')
    expect(native.startedRequests[3]?.liveActivity).toEqual({
      title: 'NitroWind downloads',
      progressTemplate: '{percent} · {transferred}',
    })

    // Per-task fields override the global ones; `false` opts a single task out.
    start('task-title', { title: 'Episode 4' })
    expect(native.startedRequests[4]?.liveActivity).toEqual({
      title: 'Episode 4',
      progressTemplate: '{percent} · {transferred}',
    })
    start('task-off', false)
    expect(native.startedRequests[5]).not.toHaveProperty('liveActivity')
    start('task-disabled-object', { enabled: false })
    expect(native.startedRequests[6]).not.toHaveProperty('liveActivity')

    // setConfig merges partial updates; turning it off globally stops new activities.
    manager.setConfig({ liveActivity: { title: 'Renamed' } })
    start('global-renamed')
    expect(native.startedRequests[7]?.liveActivity).toEqual({
      title: 'Renamed',
      progressTemplate: '{percent} · {transferred}',
    })
    manager.setConfig({ liveActivity: { enabled: false } })
    start('global-off')
    expect(native.startedRequests[8]).not.toHaveProperty('liveActivity')
    start('global-off-task-on', true)
    expect(native.startedRequests[9]?.liveActivity).toEqual({
      title: 'Renamed',
      progressTemplate: '{percent} · {transferred}',
    })
  })

  it('sends notifications, the live progress throttle and per-task Live Update options in one native pass', () => {
    // The Android example turns on #67 notifications and #75 Live Updates in one setConfig call.
    const native = new FakeNativeDownloader()
    const manager = createBackgroundDownloader(() => native)

    manager.setConfig({
      showNotificationsEnabled: true,
      liveActivity: { enabled: true, updateInterval: 1000, progressTemplate: '{percent} · {fileName}' },
    })
    expect(native.configs).toEqual([{ showNotificationsEnabled: true, liveActivityUpdateInterval: 1000 }])

    // The same request shape drives the iOS Live Activity and the Android Live Update.
    manager
      .createDownloadTask({
        id: 'live-update',
        url: 'https://example.com/live-update.bin',
        destination: '/app/Documents/live-update.bin',
        liveActivity: { title: 'Episode 5' },
      })
      .start()
    expect(native.startedRequests[0]?.liveActivity).toEqual({
      title: 'Episode 5',
      progressTemplate: '{percent} · {fileName}',
    })

    // Turning notifications off later sends only that key and keeps the Live Update opt-in for new tasks.
    manager.setConfig({ showNotificationsEnabled: false })
    expect(native.configs[1]).toEqual({ showNotificationsEnabled: false })
    manager
      .createDownloadTask({
        id: 'live-update-2',
        url: 'https://example.com/live-update-2.bin',
        destination: '/app/Documents/live-update-2.bin',
      })
      .start()
    expect(native.startedRequests[1]?.liveActivity).toEqual({ progressTemplate: '{percent} · {fileName}' })
  })

  it('forwards the Live Activity update throttle to native and validates Live Activity options', () => {
    const native = new FakeNativeDownloader()
    const manager = createBackgroundDownloader(() => native)

    manager.setConfig({ liveActivity: { updateInterval: 2000 } })
    expect(native.configs[0]).toEqual({ liveActivityUpdateInterval: 2000 })

    // The floor is ActivityKit's practical limit (faster updates are dropped); Android Live Updates share it.
    manager.setConfig({ liveActivity: { updateInterval: 250 } })
    expect(native.configs[1]).toEqual({ liveActivityUpdateInterval: 250 })

    // Other settings leave the throttle untouched.
    manager.setConfig({ progressInterval: 100 })
    expect(native.configs[2]).toEqual({ progressInterval: 100 })

    for (const updateInterval of [249, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => manager.setConfig({ liveActivity: { updateInterval } })).toThrow(
        'liveActivity.updateInterval must be a finite number of at least 250 ms.',
      )
    }
    expect(native.configs).toHaveLength(3)

    expect(() => manager.setConfig({ liveActivity: { enabled: 'yes' as unknown as boolean } })).toThrow(
      'liveActivity.enabled must be a boolean.',
    )
    expect(() => manager.setConfig({ liveActivity: { title: 42 as unknown as string } })).toThrow(
      'liveActivity.title must be a string.',
    )
    expect(() =>
      manager.createDownloadTask({
        id: 'bad-template',
        url: 'https://example.com/bad.bin',
        destination: '/app/Documents/bad.bin',
        liveActivity: { progressTemplate: 7 as unknown as string },
      }),
    ).toThrow('liveActivity.progressTemplate must be a string.')
    expect(() =>
      manager.createDownloadTask({
        id: 'bad-shape',
        url: 'https://example.com/bad.bin',
        destination: '/app/Documents/bad.bin',
        liveActivity: 'on' as unknown as boolean,
      }),
    ).toThrow('liveActivity must be an object.')
    expect(native.startedRequests).toHaveLength(0)
  })

  it('forwards native diagnostics, such as a failed records save, to logCallback (#74)', async () => {
    class LoggingFakeNativeDownloader extends FakeNativeDownloader {
      readonly logListeners = new Set<(event: NativeLogEvent) => void>()
      addOnLogListener(listener: (event: NativeLogEvent) => void) {
        this.logListeners.add(listener)
        return { remove: () => void this.logListeners.delete(listener) }
      }
      emitLog(event: NativeLogEvent): void {
        for (const listener of this.logListeners) listener(event)
      }
    }
    const native = new LoggingFakeNativeDownloader()
    const manager = createBackgroundDownloader(() => native)
    const logs: Array<{ message: string; args: unknown[] }> = []
    manager.setConfig({ isLogsEnabled: true, logCallback: (_tag, message, ...args) => logs.push({ message, args }) })
    await manager.getExistingDownloadTasks()

    native.emitLog({
      message: 'Failed to save task records; retrying on the next call',
      error: 'NSCocoaErrorDomain 513 / NSPOSIXErrorDomain 13',
    })
    native.emitLog({ message: 'Saved task records after an earlier failed save' })

    expect(logs.filter((entry) => /task records/.test(entry.message))).toEqual([
      {
        message: 'Failed to save task records; retrying on the next call',
        args: [{ error: 'NSCocoaErrorDomain 513 / NSPOSIXErrorDomain 13' }],
      },
      { message: 'Saved task records after an earlier failed save', args: [{}] },
    ])

    manager.dispose()
    expect(native.logListeners.size).toBe(0)
  })
})
