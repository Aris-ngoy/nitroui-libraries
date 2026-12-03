import type {
  DownloadBeginEvent,
  DownloadCompleteEvent,
  DownloadDirectories,
  DownloadErrorEvent,
  DownloadProgressEvent,
  DownloadState,
  DownloadStateChangeEvent,
  DownloadTaskSnapshot,
  NativeDownloaderConfig,
  NativeDownloadRequest,
} from './specs/BackgroundDownloader.nitro'
import type { ListenerSubscription } from './specs/ListenerSubscription'
import type { BackgroundDownloaderConfig, DownloadEvent, DownloadOptions, DownloadTask, Unsubscribe } from './types'

/** Minimal native interface satisfied by the Nitro `BackgroundDownloader` HybridObject. */
export interface NativeBackgroundDownloaderBridge {
  configure(config: NativeDownloaderConfig): void
  getDirectories(): DownloadDirectories
  startDownload(request: NativeDownloadRequest): DownloadTaskSnapshot
  pauseDownload(id: string): Promise<void>
  resumeDownload(id: string): Promise<void>
  cancelDownload(id: string): Promise<void>
  getDownload(id: string): Promise<DownloadTaskSnapshot | undefined>
  checkForExistingDownloads(): Promise<DownloadTaskSnapshot[]>
  completeHandler(jobId: string): void
  addOnBeginListener(listener: (event: DownloadBeginEvent) => void): ListenerSubscription
  addOnProgressListener(listener: (event: DownloadProgressEvent) => void): ListenerSubscription
  addOnCompleteListener(listener: (event: DownloadCompleteEvent) => void): ListenerSubscription
  addOnErrorListener(listener: (event: DownloadErrorEvent) => void): ListenerSubscription
  addOnStateChangeListener(listener: (event: DownloadStateChangeEvent) => void): ListenerSubscription
}

const ACTIVE_STATES = new Set<DownloadState>(['pending', 'running', 'paused'])

function isHttpUrl(url: string): boolean {
  return /^https?:\/\/.+/i.test(url.trim())
}

function normalizePercent(bytesDownloaded: number, bytesTotal: number, nativePercent?: number): number {
  if (bytesTotal > 0) {
    return Math.min(1, Math.max(0, bytesDownloaded / bytesTotal))
  }
  if (nativePercent !== undefined && Number.isFinite(nativePercent) && nativePercent >= 0) {
    return Math.min(1, nativePercent)
  }
  return -1
}

class ManagedDownloadTask implements DownloadTask {
  readonly id: string
  readonly url: string
  readonly destination: string
  readonly metadata: string | undefined

  private _state: DownloadState
  private _bytesDownloaded: number
  private _bytesTotal: number
  private _statusCode: number | undefined
  private _errorMessage: string | undefined

  private readonly beginHandlers = new Set<(event: DownloadBeginEvent) => void>()
  private readonly progressHandlers = new Set<(event: DownloadProgressEvent) => void>()
  private readonly doneHandlers = new Set<(event: DownloadCompleteEvent) => void>()
  private readonly errorHandlers = new Set<(event: DownloadErrorEvent) => void>()
  private readonly stateChangeHandlers = new Set<(event: DownloadStateChangeEvent) => void>()

  private completionPromise: Promise<DownloadCompleteEvent> | undefined
  private resolveCompletion: ((event: DownloadCompleteEvent) => void) | undefined
  private rejectCompletion: ((reason: Error) => void) | undefined
  private settledResult: { kind: 'done'; event: DownloadCompleteEvent } | { kind: 'error'; error: Error } | undefined

  constructor(
    snapshot: DownloadTaskSnapshot,
    private readonly controller: {
      pause(id: string): Promise<void>
      resume(id: string): Promise<void>
      cancel(id: string): Promise<void>
      refresh(id: string): Promise<DownloadTaskSnapshot | undefined>
    },
  ) {
    this.id = snapshot.id
    this.url = snapshot.url
    this.destination = snapshot.destination
    this.metadata = snapshot.metadata
    this._state = snapshot.state
    this._bytesDownloaded = snapshot.bytesDownloaded
    this._bytesTotal = snapshot.bytesTotal
    this._statusCode = snapshot.statusCode
    this._errorMessage = snapshot.error
  }

  get state(): DownloadState {
    return this._state
  }

  get bytesDownloaded(): number {
    return this._bytesDownloaded
  }

  get bytesTotal(): number {
    return this._bytesTotal
  }

  get statusCode(): number | undefined {
    return this._statusCode
  }

  get errorMessage(): string | undefined {
    return this._errorMessage
  }

  get completion(): Promise<DownloadCompleteEvent> {
    if (this.completionPromise) return this.completionPromise
    if (this.settledResult) {
      this.completionPromise =
        this.settledResult.kind === 'done'
          ? Promise.resolve(this.settledResult.event)
          : Promise.reject(this.settledResult.error)
      return this.completionPromise
    }
    this.completionPromise = new Promise<DownloadCompleteEvent>((resolve, reject) => {
      this.resolveCompletion = resolve
      this.rejectCompletion = reject
    })
    return this.completionPromise
  }

  begin(handler: (event: DownloadBeginEvent) => void): this {
    this.beginHandlers.add(handler)
    return this
  }

  progress(handler: (event: DownloadProgressEvent) => void): this {
    this.progressHandlers.add(handler)
    return this
  }

  done(handler: (event: DownloadCompleteEvent) => void): this {
    this.doneHandlers.add(handler)
    if (this.settledResult?.kind === 'done') {
      handler(this.settledResult.event)
    }
    return this
  }

  error(handler: (event: DownloadErrorEvent) => void): this {
    this.errorHandlers.add(handler)
    if (this._state === 'failed' && this._errorMessage !== undefined) {
      handler({ id: this.id, error: this._errorMessage })
    }
    return this
  }

  stateChange(handler: (event: DownloadStateChangeEvent) => void): this {
    this.stateChangeHandlers.add(handler)
    return this
  }

  async pause(): Promise<void> {
    await this.controller.pause(this.id)
  }

  async resume(): Promise<void> {
    await this.controller.resume(this.id)
  }

  async cancel(): Promise<void> {
    await this.controller.cancel(this.id)
  }

  async refresh(): Promise<DownloadTaskSnapshot | undefined> {
    const snapshot = await this.controller.refresh(this.id)
    if (snapshot) {
      this.applySnapshot(snapshot)
    }
    return snapshot
  }

  applySnapshot(snapshot: DownloadTaskSnapshot): void {
    this._state = snapshot.state
    this._bytesDownloaded = snapshot.bytesDownloaded
    this._bytesTotal = snapshot.bytesTotal
    this._statusCode = snapshot.statusCode
    this._errorMessage = snapshot.error
  }

  handleBegin(event: DownloadBeginEvent): void {
    this._statusCode = event.statusCode
    if (event.expectedBytes > 0) {
      this._bytesTotal = event.expectedBytes
    }
    if (this._state === 'pending') {
      this._state = 'running'
    }
    for (const handler of [...this.beginHandlers]) {
      handler(event)
    }
  }

  handleProgress(event: DownloadProgressEvent): void {
    this._bytesDownloaded = event.bytesDownloaded
    this._bytesTotal = event.bytesTotal
    if (this._state === 'pending') {
      this._state = 'running'
    }
    for (const handler of [...this.progressHandlers]) {
      handler(event)
    }
  }

  handleComplete(event: DownloadCompleteEvent): void {
    this._state = 'completed'
    this._bytesDownloaded = event.bytesDownloaded
    this._bytesTotal = event.bytesTotal > 0 ? event.bytesTotal : event.bytesDownloaded
    this._errorMessage = undefined
    this.settledResult = { kind: 'done', event }
    this.resolveCompletion?.(event)
    this.resolveCompletion = undefined
    this.rejectCompletion = undefined
    for (const handler of [...this.doneHandlers]) {
      handler(event)
    }
  }

  handleError(event: DownloadErrorEvent): void {
    this._state = 'failed'
    this._errorMessage = event.error
    const err = new Error(event.error)
    this.settledResult = { kind: 'error', error: err }
    this.rejectCompletion?.(err)
    this.resolveCompletion = undefined
    this.rejectCompletion = undefined
    for (const handler of [...this.errorHandlers]) {
      handler(event)
    }
  }

  handleStateChange(event: DownloadStateChangeEvent): void {
    this._state = event.state
    if (event.state === 'cancelled' && !this.settledResult) {
      const err = new Error(`Download "${this.id}" was cancelled`)
      this._errorMessage = err.message
      this.settledResult = { kind: 'error', error: err }
      this.rejectCompletion?.(err)
      this.resolveCompletion = undefined
      this.rejectCompletion = undefined
    }
    for (const handler of [...this.stateChangeHandlers]) {
      handler(event)
    }
  }
}

export interface BackgroundDownloaderInstance {
  configure(config: BackgroundDownloaderConfig): void
  getDirectories(): DownloadDirectories
  download(options: DownloadOptions): DownloadTask
  checkForExistingDownloads(): Promise<DownloadTask[]>
  completeHandler(jobId: string): void
  getDownload(id: string): DownloadTask | undefined
  getActiveDownloads(): DownloadTask[]
  pauseAll(): Promise<void>
  resumeAll(): Promise<void>
  cancelAll(): Promise<void>
  onDownloadEvent(listener: (event: DownloadEvent) => void): Unsubscribe
  dispose(): void
}

/**
 * Creates a background downloader manager wired to a native bridge implementation.
 * Useful for testing or isolating downloader instances.
 */
export function createBackgroundDownloader(
  getNative: () => NativeBackgroundDownloaderBridge,
): BackgroundDownloaderInstance {
  const tasks = new Map<string, ManagedDownloadTask>()
  const globalListeners = new Set<(event: DownloadEvent) => void>()
  let nativeSubscriptions: ListenerSubscription[] | undefined
  let globalHeaders: Record<string, string> = {}

  const emitGlobal = (event: DownloadEvent): void => {
    for (const listener of [...globalListeners]) {
      listener(event)
    }
  }

  const ensureSubscribed = (): NativeBackgroundDownloaderBridge => {
    const native = getNative()
    if (!nativeSubscriptions) {
      nativeSubscriptions = [
        native.addOnBeginListener((event) => {
          tasks.get(event.id)?.handleBegin(event)
          emitGlobal({ type: 'begin', ...event })
        }),
        native.addOnProgressListener((rawEvent) => {
          const event: DownloadProgressEvent = {
            ...rawEvent,
            percent: normalizePercent(rawEvent.bytesDownloaded, rawEvent.bytesTotal, rawEvent.percent),
          }
          tasks.get(event.id)?.handleProgress(event)
          emitGlobal({ type: 'progress', ...event })
        }),
        native.addOnCompleteListener((event) => {
          tasks.get(event.id)?.handleComplete(event)
          emitGlobal({ type: 'done', ...event })
        }),
        native.addOnErrorListener((event) => {
          tasks.get(event.id)?.handleError(event)
          emitGlobal({ type: 'error', ...event })
        }),
        native.addOnStateChangeListener((event) => {
          tasks.get(event.id)?.handleStateChange(event)
          emitGlobal({ type: 'stateChange', ...event })
        }),
      ]
    }
    return native
  }

  const taskController = {
    async pause(id: string): Promise<void> {
      const native = ensureSubscribed()
      await native.pauseDownload(id)
    },
    async resume(id: string): Promise<void> {
      const native = ensureSubscribed()
      await native.resumeDownload(id)
    },
    async cancel(id: string): Promise<void> {
      const native = ensureSubscribed()
      await native.cancelDownload(id)
    },
    async refresh(id: string): Promise<DownloadTaskSnapshot | undefined> {
      const native = ensureSubscribed()
      return native.getDownload(id)
    },
  }

  const upsertTask = (snapshot: DownloadTaskSnapshot): ManagedDownloadTask => {
    const existing = tasks.get(snapshot.id)
    if (existing) {
      existing.applySnapshot(snapshot)
      return existing
    }
    const created = new ManagedDownloadTask(snapshot, taskController)
    tasks.set(snapshot.id, created)
    return created
  }

  return {
    configure(config: BackgroundDownloaderConfig): void {
      if (config.progressIntervalMs !== undefined && config.progressIntervalMs < 0) {
        throw new Error('progressIntervalMs must be a non-negative number.')
      }
      if (config.maxConcurrentDownloads !== undefined && config.maxConcurrentDownloads < 1) {
        throw new Error('maxConcurrentDownloads must be at least 1.')
      }
      if (config.headers !== undefined) {
        globalHeaders = { ...config.headers }
      }
      getNative().configure(config)
    },

    getDirectories(): DownloadDirectories {
      return getNative().getDirectories()
    },

    download(options: DownloadOptions): DownloadTask {
      const id = options.id.trim()
      if (!id) {
        throw new Error('Download id must be a non-empty string.')
      }
      if (!isHttpUrl(options.url)) {
        throw new Error(`Download url must be an http:// or https:// URL (received "${options.url}").`)
      }
      const destination = options.destination.trim()
      if (!destination) {
        throw new Error('Download destination must be a non-empty file path.')
      }

      const existing = tasks.get(id)
      if (existing && ACTIVE_STATES.has(existing.state)) {
        throw new Error(`A download with id "${id}" is already ${existing.state}. Cancel or reuse it first.`)
      }

      const native = ensureSubscribed()
      const mergedHeaders =
        Object.keys(globalHeaders).length > 0 || (options.headers && Object.keys(options.headers).length > 0)
          ? { ...globalHeaders, ...options.headers }
          : undefined

      const request: NativeDownloadRequest = {
        ...options,
        id,
        destination,
        headers: mergedHeaders,
      }

      const snapshot = native.startDownload(request)
      const task = new ManagedDownloadTask(snapshot, taskController)
      tasks.set(id, task)
      return task
    },

    async checkForExistingDownloads(): Promise<DownloadTask[]> {
      const native = ensureSubscribed()
      const snapshots = await native.checkForExistingDownloads()
      return snapshots.map(upsertTask)
    },

    completeHandler(jobId: string): void {
      if (!jobId.trim()) return
      getNative().completeHandler(jobId)
    },

    getDownload(id: string): DownloadTask | undefined {
      return tasks.get(id)
    },

    getActiveDownloads(): DownloadTask[] {
      const active: DownloadTask[] = []
      for (const task of tasks.values()) {
        if (ACTIVE_STATES.has(task.state)) {
          active.push(task)
        }
      }
      return active
    },

    async pauseAll(): Promise<void> {
      const running = [...tasks.values()].filter((task) => task.state === 'running' || task.state === 'pending')
      await Promise.all(running.map((task) => task.pause()))
    },

    async resumeAll(): Promise<void> {
      const paused = [...tasks.values()].filter((task) => task.state === 'paused')
      await Promise.all(paused.map((task) => task.resume()))
    },

    async cancelAll(): Promise<void> {
      const active = [...tasks.values()].filter((task) => ACTIVE_STATES.has(task.state))
      await Promise.all(active.map((task) => task.cancel()))
    },

    onDownloadEvent(listener: (event: DownloadEvent) => void): Unsubscribe {
      ensureSubscribed()
      globalListeners.add(listener)
      return () => {
        globalListeners.delete(listener)
      }
    },

    dispose(): void {
      if (nativeSubscriptions) {
        for (const sub of nativeSubscriptions) {
          sub.remove()
        }
        nativeSubscriptions = undefined
      }
      globalListeners.clear()
      tasks.clear()
      globalHeaders = {}
    },
  }
}
