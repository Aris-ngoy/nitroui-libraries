import { describe, expect, it } from 'bun:test'
import { createBackgroundDownloader, type NativeBackgroundDownloaderBridge } from '../src/downloader'
import type {
  DownloadBeginEvent,
  DownloadCompleteEvent,
  DownloadDirectories,
  DownloadErrorEvent,
  DownloadProgressEvent,
  DownloadStateChangeEvent,
  DownloadTaskSnapshot,
  NativeDownloaderConfig,
  NativeDownloadRequest,
} from '../src/specs/BackgroundDownloader.nitro'
import type { DownloadEvent } from '../src/types'

class FakeNativeDownloader implements NativeBackgroundDownloaderBridge {
  readonly configs: NativeDownloaderConfig[] = []
  readonly startedRequests: NativeDownloadRequest[] = []
  readonly pausedIds: string[] = []
  readonly resumedIds: string[] = []
  readonly cancelledIds: string[] = []
  readonly completedHandlers: string[] = []

  readonly snapshots = new Map<string, DownloadTaskSnapshot>()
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

  configure(config: NativeDownloaderConfig): void {
    this.configs.push(config)
  }

  getDirectories(): DownloadDirectories {
    return this.directories
  }

  startDownload(request: NativeDownloadRequest): DownloadTaskSnapshot {
    this.startedRequests.push(request)
    const snapshot: DownloadTaskSnapshot = {
      id: request.id,
      url: request.url,
      destination: request.destination,
      state: 'running',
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
    this.snapshots.set(id, { ...current, state: 'paused' })
    this.emitStateChange({ id, state: 'paused' })
  }

  async resumeDownload(id: string): Promise<void> {
    this.resumedIds.push(id)
    const current = this.snapshots.get(id)
    if (!current) throw new Error(`Missing task ${id}`)
    this.snapshots.set(id, { ...current, state: 'running' })
    this.emitStateChange({ id, state: 'running' })
  }

  async cancelDownload(id: string): Promise<void> {
    this.cancelledIds.push(id)
    this.snapshots.delete(id)
    this.emitStateChange({ id, state: 'cancelled' })
  }

  async getDownload(id: string): Promise<DownloadTaskSnapshot | undefined> {
    return this.snapshots.get(id)
  }

  async checkForExistingDownloads(): Promise<DownloadTaskSnapshot[]> {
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
        state: 'completed',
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
        state: 'failed',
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
  it('validates configuration and merges global headers with per-download headers', () => {
    const native = new FakeNativeDownloader()
    const manager = createBackgroundDownloader(() => native)

    expect(() => manager.configure({ progressIntervalMs: -1 })).toThrow('progressIntervalMs')
    expect(() => manager.configure({ maxConcurrentDownloads: 0 })).toThrow('maxConcurrentDownloads')

    manager.configure({
      sessionIdentifier: 'com.example.downloads',
      allowsCellularAccess: false,
      progressIntervalMs: 100,
      maxConcurrentDownloads: 2,
      headers: {
        Authorization: 'Bearer global-token',
        'X-Client': 'nitroui',
      },
    })

    expect(native.configs).toHaveLength(1)
    expect(manager.getDirectories()).toEqual(native.directories)

    manager.download({
      id: 'asset-1',
      url: 'https://example.com/archive.zip',
      destination: '/app/Documents/archive.zip',
      headers: {
        Authorization: 'Bearer override-token',
        'X-Custom': '1',
      },
    })

    expect(native.startedRequests[0]?.headers).toEqual({
      Authorization: 'Bearer override-token',
      'X-Client': 'nitroui',
      'X-Custom': '1',
    })
  })

  it('validates download request fields and prevents duplicate active IDs', async () => {
    const native = new FakeNativeDownloader()
    const manager = createBackgroundDownloader(() => native)

    expect(() => manager.download({ id: '   ', url: 'https://example.com/a', destination: '/tmp/a' })).toThrow(
      'non-empty string',
    )
    expect(() => manager.download({ id: 'a', url: 'ftp://example.com/a', destination: '/tmp/a' })).toThrow('http://')
    expect(() => manager.download({ id: 'a', url: 'https://example.com/a', destination: '' })).toThrow('destination')

    const first = manager.download({
      id: 'job-1',
      url: 'https://example.com/file.bin',
      destination: '/app/Documents/file.bin',
    })

    expect(() =>
      manager.download({
        id: 'job-1',
        url: 'https://example.com/file.bin',
        destination: '/app/Documents/file.bin',
      }),
    ).toThrow('already running')

    await first.cancel()

    // Reusing an ID after cancellation succeeds.
    const second = manager.download({
      id: 'job-1',
      url: 'https://example.com/file.bin',
      destination: '/app/Documents/file.bin',
    })
    expect(second.state).toBe('running')
  })

  it('delivers begin, progress, done, and stateChange events and resolves completion', async () => {
    const native = new FakeNativeDownloader()
    const manager = createBackgroundDownloader(() => native)

    const beginEvents: DownloadBeginEvent[] = []
    const progressEvents: DownloadProgressEvent[] = []
    const doneEvents: DownloadCompleteEvent[] = []
    const globalEvents: DownloadEvent[] = []

    const unsubscribe = manager.onDownloadEvent((event) => globalEvents.push(event))

    const task = manager
      .download({
        id: 'video-1',
        url: 'https://cdn.example.com/clip.mp4',
        destination: '/app/Documents/clip.mp4',
        metadata: JSON.stringify({ episode: 3 }),
      })
      .begin((event) => beginEvents.push(event))
      .progress((event) => progressEvents.push(event))
      .done((event) => doneEvents.push(event))

    expect(task.metadata).toBe('{"episode":3}')

    native.emitBegin({
      id: 'video-1',
      expectedBytes: 1000,
      statusCode: 200,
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
    expect(task.state).toBe('completed')
    expect(task.statusCode).toBe(200)
    expect(task.bytesDownloaded).toBe(1000)
    expect(task.bytesTotal).toBe(1000)

    expect(beginEvents).toHaveLength(1)
    expect(progressEvents.map((e) => e.percent)).toEqual([0.5, -1])
    expect(doneEvents).toHaveLength(1)
    expect(globalEvents.map((e) => e.type)).toEqual(['begin', 'progress', 'progress', 'done'])

    // Late done() listener receives the completed event immediately.
    let lateDone: DownloadCompleteEvent | undefined
    task.done((event) => {
      lateDone = event
    })
    expect(lateDone).toEqual(completed)

    unsubscribe()
    native.emitStateChange({ id: 'video-1', state: 'completed' })
    expect(globalEvents).toHaveLength(4)
  })

  it('supports pause, resume, refresh, and batch operations', async () => {
    const native = new FakeNativeDownloader()
    const manager = createBackgroundDownloader(() => native)

    const t1 = manager.download({ id: 'd1', url: 'https://example.com/1', destination: '/app/1' })
    const t2 = manager.download({ id: 'd2', url: 'https://example.com/2', destination: '/app/2' })

    expect(manager.getActiveDownloads().map((t) => t.id)).toEqual(['d1', 'd2'])

    await manager.pauseAll()
    expect(t1.state).toBe('paused')
    expect(t2.state).toBe('paused')
    expect(native.pausedIds).toEqual(['d1', 'd2'])

    await manager.resumeAll()
    expect(t1.state).toBe('running')
    expect(t2.state).toBe('running')
    expect(native.resumedIds).toEqual(['d1', 'd2'])

    native.snapshots.set('d1', {
      ...native.snapshots.get('d1')!,
      bytesDownloaded: 420,
      bytesTotal: 840,
    })
    const refreshed = await t1.refresh()
    expect(refreshed?.bytesDownloaded).toBe(420)
    expect(t1.bytesDownloaded).toBe(420)

    await manager.cancelAll()
    expect(t1.state).toBe('cancelled')
    expect(t2.state).toBe('cancelled')
    expect(manager.getActiveDownloads()).toHaveLength(0)
  })

  it('rejects completion on error or cancel and does not leak unhandled rejections when unawaited', async () => {
    const native = new FakeNativeDownloader()
    const manager = createBackgroundDownloader(() => native)

    const errorEvents: DownloadErrorEvent[] = []
    const unawaitedTask = manager
      .download({ id: 'fail-unawaited', url: 'https://example.com/404', destination: '/app/404' })
      .error((event) => errorEvents.push(event))

    native.emitError({ id: 'fail-unawaited', error: 'HTTP 404 error', errorCode: 404 })
    expect(unawaitedTask.state).toBe('failed')
    expect(unawaitedTask.errorMessage).toBe('HTTP 404 error')
    expect(errorEvents).toHaveLength(1)

    // Accessing completion after failure returns a rejected promise.
    await expect(unawaitedTask.completion).rejects.toThrow('HTTP 404 error')

    const awaitedTask = manager.download({ id: 'cancel-awaited', url: 'https://example.com/c', destination: '/app/c' })
    const completion = awaitedTask.completion
    await awaitedTask.cancel()
    await expect(completion).rejects.toThrow('cancelled')
  })

  it('reattaches persisted downloads via checkForExistingDownloads without duplicating live handles', async () => {
    const native = new FakeNativeDownloader()
    const manager = createBackgroundDownloader(() => native)

    native.snapshots.set('persisted-1', {
      id: 'persisted-1',
      url: 'https://example.com/model.bin',
      destination: '/app/Documents/model.bin',
      state: 'paused',
      bytesDownloaded: 1024,
      bytesTotal: 4096,
      metadata: 'model-v2',
    })

    const live = manager.download({
      id: 'live-1',
      url: 'https://example.com/live.bin',
      destination: '/app/Documents/live.bin',
    })

    const reattached = await manager.checkForExistingDownloads()
    expect(reattached.map((t) => t.id).sort()).toEqual(['live-1', 'persisted-1'])
    expect(manager.getDownload('live-1')).toBe(live)

    const persisted = manager.getDownload('persisted-1')!
    expect(persisted.state).toBe('paused')
    expect(persisted.bytesDownloaded).toBe(1024)
    expect(persisted.metadata).toBe('model-v2')

    await persisted.resume()
    expect(persisted.state).toBe('running')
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
})
