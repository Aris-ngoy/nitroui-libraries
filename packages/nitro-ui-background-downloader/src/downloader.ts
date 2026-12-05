import {
  DEFAULT_NOTIFICATION_TEXTS,
  normalizeOptionalText,
  resolveNotificationsGrouping,
  resolveNotificationTexts,
} from './notifications'
import type {
  DownloadBeginEvent,
  DownloadCompleteEvent,
  DownloadDirectories,
  DownloadErrorEvent,
  DownloadProgressEvent,
  DownloadState,
  DownloadStateChangeEvent,
  IosDataProtection,
  NativeDownloaderConfig,
  NativeDownloadRequest,
  NativeDownloadTaskSnapshot,
  NativeLiveActivityOptions,
  NativeLogEvent,
  NativeNotificationsGrouping,
  NativeNotificationTexts,
} from './specs/BackgroundDownloader.nitro'
import type { ListenerSubscription } from './specs/ListenerSubscription'
import type {
  BackgroundDownloaderConfig,
  DownloadEvent,
  DownloadOptions,
  DownloadTask,
  DownloadTaskSnapshot,
  Headers,
  LiveActivityConfig,
  LiveActivityOptions,
  LogCallback,
  TransferMetadata,
  Unsubscribe,
} from './types'

/** Minimal native interface satisfied by the Nitro `BackgroundDownloader` HybridObject. */
export interface NativeBackgroundDownloaderBridge {
  setConfig(config: NativeDownloaderConfig): void
  getDirectories(): DownloadDirectories
  startDownload(request: NativeDownloadRequest): NativeDownloadTaskSnapshot
  pauseDownload(id: string): Promise<void>
  resumeDownload(id: string): Promise<void>
  stopDownload(id: string): Promise<void>
  getDownload(id: string): Promise<NativeDownloadTaskSnapshot | undefined>
  getExistingDownloadTasks(): Promise<NativeDownloadTaskSnapshot[]>
  completeHandler(jobId: string): void
  addOnBeginListener(listener: (event: DownloadBeginEvent) => void): ListenerSubscription
  addOnProgressListener(listener: (event: DownloadProgressEvent) => void): ListenerSubscription
  addOnCompleteListener(listener: (event: DownloadCompleteEvent) => void): ListenerSubscription
  addOnErrorListener(listener: (event: DownloadErrorEvent) => void): ListenerSubscription
  addOnStateChangeListener(listener: (event: DownloadStateChangeEvent) => void): ListenerSubscription
  /** Optional so bridge fakes without native diagnostics still satisfy the interface. */
  addOnLogListener?(listener: (event: NativeLogEvent) => void): ListenerSubscription
}

const ACTIVE_STATES = new Set<DownloadState>(['PENDING', 'DOWNLOADING', 'PAUSED'])
const DEFAULT_IOS_DATA_PROTECTION: IosDataProtection = 'completeUntilFirstUserAuthentication'
const VALID_IOS_DATA_PROTECTION = new Set<IosDataProtection>([
  'complete',
  'completeUnlessOpen',
  'completeUntilFirstUserAuthentication',
  'none',
])

function validateIosDataProtection(value: IosDataProtection | undefined): void {
  if (value !== undefined && !VALID_IOS_DATA_PROTECTION.has(value)) {
    throw new Error(
      `iosDataProtection must be one of 'complete', 'completeUnlessOpen', 'completeUntilFirstUserAuthentication', or 'none' (received "${String(value)}").`,
    )
  }
}

function validateMaxRedirects(value: number | undefined): void {
  if (value !== undefined && (!Number.isInteger(value) || value < 0)) {
    throw new Error('maxRedirects must be a non-negative integer.')
  }
}

/** Smallest accepted gap between Live Activity progress updates; ActivityKit drops faster ones. */
const MIN_LIVE_ACTIVITY_UPDATE_INTERVAL = 250

function validateLiveActivityOptions(value: unknown, field: string): void {
  if (value === undefined) return
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${field} must be an object.`)
  }
  const options = value as Record<string, unknown>
  if (options.enabled !== undefined && typeof options.enabled !== 'boolean') {
    throw new Error(`${field}.enabled must be a boolean.`)
  }
  for (const key of ['title', 'progressTemplate'] as const) {
    if (options[key] !== undefined && typeof options[key] !== 'string') {
      throw new Error(`${field}.${key} must be a string.`)
    }
  }
}

function validateLiveActivityConfig(value: LiveActivityConfig | undefined): void {
  validateLiveActivityOptions(value, 'liveActivity')
  const interval = value?.updateInterval
  if (
    interval !== undefined &&
    (typeof interval !== 'number' || !Number.isFinite(interval) || interval < MIN_LIVE_ACTIVITY_UPDATE_INTERVAL)
  ) {
    throw new Error(
      `liveActivity.updateInterval must be a finite number of at least ${MIN_LIVE_ACTIVITY_UPDATE_INTERVAL} ms.`,
    )
  }
}

function pickLiveActivityOptions(options: LiveActivityOptions): LiveActivityOptions {
  const picked: LiveActivityOptions = {}
  if (options.enabled !== undefined) picked.enabled = options.enabled
  if (options.title !== undefined) picked.title = options.title
  if (options.progressTemplate !== undefined) picked.progressTemplate = options.progressTemplate
  return picked
}

/** Merges a per-task override over the global defaults; `undefined` means no Live Activity. */
function resolveLiveActivity(
  defaults: LiveActivityOptions,
  override: boolean | LiveActivityOptions | undefined,
): NativeLiveActivityOptions | undefined {
  const merged: LiveActivityOptions =
    typeof override === 'boolean'
      ? { ...defaults, enabled: override }
      : { ...defaults, ...(override ? pickLiveActivityOptions(override) : {}) }
  if (merged.enabled !== true) return undefined
  const resolved: NativeLiveActivityOptions = {}
  if (merged.title !== undefined) resolved.title = merged.title
  if (merged.progressTemplate !== undefined) resolved.progressTemplate = merged.progressTemplate
  return resolved
}

function isHttpUrl(url: string): boolean {
  return /^https?:\/\/.+/i.test(url.trim())
}

function normalizeFilePath(path: string): string {
  return path
    .trim()
    .replace(/^file:\/\//i, '')
    .trim()
}

function normalizeGlobalHeaders(headers: Headers): Record<string, string> {
  const result: Record<string, string> = {}
  for (const [key, value] of Object.entries(headers)) {
    if (value !== null) {
      result[key] = value
    }
  }
  return result
}

function mergeHeaders(defaults: Record<string, string>, overrides?: Headers): Record<string, string> | undefined {
  const hadDefaults = Object.keys(defaults).length > 0
  const merged: Record<string, string> = { ...defaults }
  if (overrides) {
    for (const [key, value] of Object.entries(overrides)) {
      const lower = key.toLowerCase()
      for (const existingKey of Object.keys(merged)) {
        if (existingKey.toLowerCase() === lower && existingKey !== key) {
          delete merged[existingKey]
        }
      }
      if (value === null) {
        delete merged[key]
      } else {
        merged[key] = value
      }
    }
  }
  if (Object.keys(merged).length > 0) return merged
  return hadDefaults ? {} : undefined
}

function serializeMetadata(metadata?: TransferMetadata): string | undefined {
  if (metadata === undefined) return undefined
  return JSON.stringify(metadata)
}

function parseMetadata(raw?: string): TransferMetadata | undefined {
  if (raw === undefined || raw === '') return undefined
  try {
    const parsed: unknown = JSON.parse(raw)
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as TransferMetadata
    }
    return { value: parsed }
  } catch {
    return { raw }
  }
}

function toPublicSnapshot(snapshot: NativeDownloadTaskSnapshot): DownloadTaskSnapshot {
  return {
    id: snapshot.id,
    url: snapshot.url,
    destination: snapshot.destination,
    state: snapshot.state,
    bytesDownloaded: snapshot.bytesDownloaded,
    bytesTotal: snapshot.bytesTotal,
    statusCode: snapshot.statusCode,
    metadata: parseMetadata(snapshot.metadata),
    error: snapshot.error,
  }
}

const LOG_TAG = 'NitroBackgroundDownloader'

function summarizeHeaders(
  headers?: Record<string, string | null>,
): { headerNames: string[]; headerCount: number } | undefined {
  if (!headers) return undefined
  const headerNames = Object.keys(headers).sort()
  return { headerNames, headerCount: headerNames.length }
}

function sanitizeUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl)
    const redactedAuth = parsed.username || parsed.password ? '[REDACTED]@' : ''
    const queryNames = [...parsed.searchParams.keys()]
    const querySuffix = queryNames.length > 0 ? `?${queryNames.map((k) => `${k}=[REDACTED]`).join('&')}` : ''
    return `${parsed.protocol}//${redactedAuth}${parsed.host}${parsed.pathname}${querySuffix}`
  } catch {
    return rawUrl.replace(/\/\/[^/@]+@/g, '//[REDACTED]@').replace(/([?&][^=&]+)=[^&#]*/g, '$1=[REDACTED]')
  }
}

function sanitizeText(text: string): string {
  return text
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, '$1 [REDACTED]')
    .replace(/\b(Authorization|Cookie|Set-Cookie)\s*:\s*[^\r\n;]+/gi, '$1: [REDACTED]')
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

/** Request-normalization and log-sanitizing helpers shared with the upload manager (`./uploader`). */
export const transferHelpers = {
  isHttpUrl,
  normalizeFilePath,
  mergeHeaders,
  serializeMetadata,
  parseMetadata,
  summarizeHeaders,
  sanitizeUrl,
  sanitizeText,
  normalizePercent,
} as const

/** Resolved global defaults from `setConfig` that upload tasks inherit. */
export interface TransferDefaults {
  /** Normalized global headers (no `null` values). */
  headers: Record<string, string>
  /** Global cellular policy used to default `isAllowedOverMetered` / `isAllowedOverRoaming`. */
  allowsCellularAccess: boolean
  /** Whether sanitized diagnostic logging is enabled. */
  isLogsEnabled: boolean
  /** Custom sanitized log sink, if configured. */
  logCallback: LogCallback | undefined
}

interface TaskController {
  start(task: ManagedDownloadTask, options: DownloadOptions): NativeDownloadTaskSnapshot
  pause(id: string): Promise<void>
  resume(id: string): Promise<void>
  stop(task: ManagedDownloadTask): Promise<void>
  refresh(id: string): Promise<DownloadTaskSnapshot | undefined>
}

class ManagedDownloadTask implements DownloadTask {
  readonly id: string
  readonly url: string
  readonly destination: string
  readonly metadata: TransferMetadata | undefined

  private _state: DownloadState
  private _bytesDownloaded: number
  private _bytesTotal: number
  private _statusCode: number | undefined
  private _errorMessage: string | undefined
  private _lastErrorEvent: DownloadErrorEvent | undefined
  private _started: boolean
  private _hasBegun: boolean
  private readonly pendingOptions: DownloadOptions | undefined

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
    private readonly controller: TaskController,
    init: { started: boolean; pendingOptions?: DownloadOptions },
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
    this._started = init.started
    this._hasBegun = init.started && (snapshot.statusCode !== undefined || snapshot.bytesDownloaded > 0)
    this.pendingOptions = init.pendingOptions

    if (snapshot.state === 'DONE') {
      const doneEvent: DownloadCompleteEvent = {
        id: snapshot.id,
        location: snapshot.destination,
        bytesDownloaded: snapshot.bytesDownloaded,
        bytesTotal: snapshot.bytesTotal > 0 ? snapshot.bytesTotal : snapshot.bytesDownloaded,
      }
      this.settledResult = { kind: 'done', event: doneEvent }
    } else if (snapshot.state === 'FAILED') {
      const message = snapshot.error ?? `Download "${snapshot.id}" failed`
      this._lastErrorEvent = { id: snapshot.id, error: message, errorCode: snapshot.statusCode }
      this.settledResult = { kind: 'error', error: new Error(message) }
    } else if (snapshot.state === 'STOPPED') {
      const message = `Download "${snapshot.id}" was stopped`
      this._errorMessage = message
      this.settledResult = { kind: 'error', error: new Error(message) }
    }
  }

  get isStarted(): boolean {
    return this._started
  }

  get hasBegun(): boolean {
    return this._hasBegun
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
    if (this._state === 'FAILED') {
      const event = this._lastErrorEvent ?? {
        id: this.id,
        error: this._errorMessage ?? `Download "${this.id}" failed`,
        errorCode: this._statusCode,
      }
      handler(event)
    }
    return this
  }

  stateChange(handler: (event: DownloadStateChangeEvent) => void): this {
    this.stateChangeHandlers.add(handler)
    return this
  }

  start(): this {
    if (this._started) {
      if (this._state === 'DONE' || this._state === 'FAILED' || this._state === 'STOPPED') {
        throw new Error(`Cannot start download "${this.id}" in state "${this._state}".`)
      }
      return this
    }
    if (this._state === 'STOPPED' || this._state === 'DONE' || this._state === 'FAILED') {
      throw new Error(`Cannot start download "${this.id}" in state "${this._state}".`)
    }
    if (!this.pendingOptions) {
      return this
    }
    const snapshot = this.controller.start(this, this.pendingOptions)
    this._started = true
    this.applySnapshot(toPublicSnapshot(snapshot))
    return this
  }

  async pause(): Promise<void> {
    if (!this._started) {
      throw new Error(`Download "${this.id}" has not been started yet. Call start() first.`)
    }
    await this.controller.pause(this.id)
  }

  async resume(): Promise<void> {
    if (!this._started) {
      throw new Error(`Download "${this.id}" has not been started yet. Call start() first.`)
    }
    await this.controller.resume(this.id)
  }

  async stop(): Promise<void> {
    await this.controller.stop(this)
  }

  async refresh(): Promise<DownloadTaskSnapshot | undefined> {
    if (!this._started) {
      return {
        id: this.id,
        url: this.url,
        destination: this.destination,
        state: this._state,
        bytesDownloaded: this._bytesDownloaded,
        bytesTotal: this._bytesTotal,
        statusCode: this._statusCode,
        metadata: this.metadata,
        error: this._errorMessage,
      }
    }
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

  handleBegin(event: DownloadBeginEvent): boolean {
    if (this._hasBegun) {
      return false
    }
    this._hasBegun = true
    this._statusCode = event.statusCode
    if (event.expectedBytes > 0) {
      this._bytesTotal = event.expectedBytes
    }
    if (this._state === 'PENDING') {
      this._state = 'DOWNLOADING'
    }
    for (const handler of [...this.beginHandlers]) {
      handler(event)
    }
    return true
  }

  handleProgress(event: DownloadProgressEvent): void {
    this._bytesDownloaded = event.bytesDownloaded
    this._bytesTotal = event.bytesTotal
    if (this._state === 'PENDING') {
      this._state = 'DOWNLOADING'
    }
    for (const handler of [...this.progressHandlers]) {
      handler(event)
    }
  }

  handleComplete(event: DownloadCompleteEvent): void {
    this._state = 'DONE'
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
    // A task stopped from its notification cancel action reports `error` with `errorCode = -1`
    // around its `STOPPED` state change; it stays `STOPPED` whichever event arrives first.
    if (this._state !== 'STOPPED') {
      this._state = 'FAILED'
    }
    this._errorMessage = event.error
    this._lastErrorEvent = event
    const err = new Error(event.error)
    this.settledResult = { kind: 'error', error: err }
    this.rejectCompletion?.(err)
    this.resolveCompletion = undefined
    this.rejectCompletion = undefined
    for (const handler of [...this.errorHandlers]) {
      handler(event)
    }
  }

  handleStateChange(event: DownloadStateChangeEvent): boolean {
    if (this._state === event.state) {
      return false
    }
    this._state = event.state
    if (event.state === 'STOPPED' && !this.settledResult) {
      const err = new Error(`Download "${this.id}" was stopped`)
      this._errorMessage = err.message
      this.settledResult = { kind: 'error', error: err }
      this.rejectCompletion?.(err)
      this.resolveCompletion = undefined
      this.rejectCompletion = undefined
    }
    for (const handler of [...this.stateChangeHandlers]) {
      handler(event)
    }
    return true
  }
}

export interface BackgroundDownloaderInstance {
  readonly directories: DownloadDirectories
  setConfig(config: BackgroundDownloaderConfig): void
  getDirectories(): DownloadDirectories
  createDownloadTask(options: DownloadOptions): DownloadTask
  getExistingDownloadTasks(): Promise<DownloadTask[]>
  completeHandler(jobId: string): void
  getDownload(id: string): DownloadTask | undefined
  getActiveDownloads(): DownloadTask[]
  pauseAllDownloads(): Promise<void>
  resumeAllDownloads(): Promise<void>
  stopAllDownloads(): Promise<void>
  onDownloadEvent(listener: (event: DownloadEvent) => void): Unsubscribe
  dispose(): void
  /** Returns the global defaults set via `setConfig` that upload tasks inherit. */
  getTransferDefaults(): TransferDefaults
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
  let globalIosDataProtection: IosDataProtection = DEFAULT_IOS_DATA_PROTECTION
  let globalAllowsCellularAccess = true
  let globalLiveActivity: LiveActivityOptions = {}
  let isLogsEnabled = false
  let logCallback: LogCallback | undefined
  let notificationTexts: NativeNotificationTexts = { ...DEFAULT_NOTIFICATION_TEXTS }
  let notificationsGrouping: NativeNotificationsGrouping | undefined

  const log = (message: string, ...args: unknown[]): void => {
    if (!isLogsEnabled) return
    if (logCallback) {
      logCallback(LOG_TAG, message, ...args)
      return
    }
    console.log(`[${LOG_TAG}] ${message}`, ...args)
  }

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
          const task = tasks.get(event.id)
          if (task) {
            if (!task.handleBegin(event)) return
          }
          log('Download began', {
            id: event.id,
            statusCode: event.statusCode,
            expectedBytes: event.expectedBytes,
            headers: summarizeHeaders(event.headers),
          })
          emitGlobal({ type: 'begin', ...event })
        }),
        native.addOnProgressListener((rawEvent) => {
          const event: DownloadProgressEvent = {
            ...rawEvent,
            percent: normalizePercent(rawEvent.bytesDownloaded, rawEvent.bytesTotal, rawEvent.percent),
          }
          tasks.get(event.id)?.handleProgress(event)
          log('Download progress', {
            id: event.id,
            bytesDownloaded: event.bytesDownloaded,
            bytesTotal: event.bytesTotal,
            percent: event.percent,
          })
          emitGlobal({ type: 'progress', ...event })
        }),
        native.addOnCompleteListener((event) => {
          tasks.get(event.id)?.handleComplete(event)
          log('Download done', {
            id: event.id,
            location: event.location,
            bytesDownloaded: event.bytesDownloaded,
            bytesTotal: event.bytesTotal,
          })
          emitGlobal({ type: 'done', ...event })
        }),
        native.addOnErrorListener((event) => {
          tasks.get(event.id)?.handleError(event)
          log('Download failed', {
            id: event.id,
            error: sanitizeText(event.error),
            errorCode: event.errorCode,
          })
          emitGlobal({ type: 'error', ...event })
        }),
        native.addOnStateChangeListener((event) => {
          const task = tasks.get(event.id)
          if (task && !task.handleStateChange(event)) {
            return
          }
          log('Download state changed', { id: event.id, state: event.state })
          emitGlobal({ type: 'stateChange', ...event })
        }),
      ]
      const logSubscription = native.addOnLogListener?.((event) => {
        log(event.message, event.error === undefined ? {} : { error: sanitizeText(event.error) })
      })
      if (logSubscription) nativeSubscriptions.push(logSubscription)
    }
    return native
  }

  const taskController: TaskController = {
    start(_task: ManagedDownloadTask, options: DownloadOptions): NativeDownloadTaskSnapshot {
      const native = ensureSubscribed()
      const mergedHeaders = mergeHeaders(globalHeaders, options.headers)
      const serializedMetadata = serializeMetadata(options.metadata)
      const effectiveCellular = options.allowsCellularAccess ?? globalAllowsCellularAccess
      const isAllowedOverMetered = options.isAllowedOverMetered ?? effectiveCellular
      const isAllowedOverRoaming = options.isAllowedOverRoaming ?? effectiveCellular
      const request: NativeDownloadRequest = {
        id: options.id,
        url: options.url,
        destination: options.destination,
        headers: mergedHeaders,
        metadata: serializedMetadata,
        allowsCellularAccess: options.allowsCellularAccess,
        isAllowedOverMetered,
        isAllowedOverRoaming,
        priority: options.priority,
        iosDataProtection: options.iosDataProtection ?? globalIosDataProtection,
        maxRedirects: options.maxRedirects,
        notificationTitle: options.notificationTitle,
        groupId: options.groupId,
        groupName: options.groupName,
      }
      const liveActivity = resolveLiveActivity(globalLiveActivity, options.liveActivity)
      if (liveActivity !== undefined) {
        request.liveActivity = liveActivity
      }
      log('Starting download task', {
        id: request.id,
        url: sanitizeUrl(request.url),
        destination: request.destination,
        headers: summarizeHeaders(request.headers),
        metadataBytes: serializedMetadata?.length ?? 0,
        allowsCellularAccess: request.allowsCellularAccess,
        isAllowedOverMetered: request.isAllowedOverMetered,
        isAllowedOverRoaming: request.isAllowedOverRoaming,
        priority: request.priority,
        iosDataProtection: request.iosDataProtection,
        maxRedirects: request.maxRedirects,
        groupId: request.groupId,
        liveActivity: liveActivity !== undefined,
      })
      return native.startDownload(request)
    },
    async pause(id: string): Promise<void> {
      log('Pausing download task', { id })
      const native = ensureSubscribed()
      await native.pauseDownload(id)
      const task = tasks.get(id)
      if (task && task.state !== 'PAUSED') {
        const event: DownloadStateChangeEvent = { id, state: 'PAUSED' }
        if (task.handleStateChange(event)) {
          log('Download state changed', { id, state: 'PAUSED' })
          emitGlobal({ type: 'stateChange', ...event })
        }
      }
    },
    async resume(id: string): Promise<void> {
      log('Resuming download task', { id })
      const native = ensureSubscribed()
      await native.resumeDownload(id)
    },
    async stop(task: ManagedDownloadTask): Promise<void> {
      log('Stopping download task', { id: task.id, started: task.isStarted })
      if (!task.isStarted) {
        if (task.state !== 'STOPPED') {
          const event: DownloadStateChangeEvent = { id: task.id, state: 'STOPPED' }
          if (task.handleStateChange(event)) {
            emitGlobal({ type: 'stateChange', ...event })
          }
        }
        return
      }
      const native = ensureSubscribed()
      await native.stopDownload(task.id)
      if (task.state !== 'STOPPED') {
        const event: DownloadStateChangeEvent = { id: task.id, state: 'STOPPED' }
        if (task.handleStateChange(event)) {
          log('Download state changed', { id: task.id, state: 'STOPPED' })
          emitGlobal({ type: 'stateChange', ...event })
        }
      }
    },
    async refresh(id: string): Promise<DownloadTaskSnapshot | undefined> {
      const native = ensureSubscribed()
      const snapshot = await native.getDownload(id)
      return snapshot ? toPublicSnapshot(snapshot) : undefined
    },
  }

  const upsertTask = (rawSnapshot: NativeDownloadTaskSnapshot): ManagedDownloadTask => {
    const snapshot = toPublicSnapshot(rawSnapshot)
    const existing = tasks.get(snapshot.id)
    if (existing) {
      existing.applySnapshot(snapshot)
      return existing
    }
    const created = new ManagedDownloadTask(snapshot, taskController, { started: true })
    tasks.set(snapshot.id, created)
    return created
  }

  const directories: DownloadDirectories = {
    get documents(): string {
      return getNative().getDirectories().documents
    },
    get caches(): string {
      return getNative().getDirectories().caches
    },
    get temporary(): string {
      return getNative().getDirectories().temporary
    },
  }

  return {
    directories,

    setConfig(config: BackgroundDownloaderConfig): void {
      if (
        config.progressInterval !== undefined &&
        (!Number.isFinite(config.progressInterval) || config.progressInterval < 0)
      ) {
        throw new Error('progressInterval must be a non-negative finite number.')
      }
      if (
        config.progressMinBytes !== undefined &&
        (!Number.isFinite(config.progressMinBytes) || config.progressMinBytes < 0)
      ) {
        throw new Error('progressMinBytes must be a non-negative finite number.')
      }
      if (
        config.maxParallelDownloads !== undefined &&
        (!Number.isFinite(config.maxParallelDownloads) || config.maxParallelDownloads < 1)
      ) {
        throw new Error('maxParallelDownloads must be at least 1.')
      }
      validateIosDataProtection(config.iosDataProtection)
      // Resolve notification texts and grouping before mutating any state so a throwing
      // pluralization callback leaves the previous configuration intact.
      const resolvedTexts =
        config.notificationTexts !== undefined
          ? resolveNotificationTexts(notificationTexts, config.notificationTexts)
          : undefined
      const resolvedGrouping =
        config.notificationsGrouping !== undefined
          ? resolveNotificationsGrouping(notificationsGrouping, config.notificationsGrouping)
          : undefined
      validateLiveActivityConfig(config.liveActivity)

      if (config.liveActivity !== undefined) {
        globalLiveActivity = { ...globalLiveActivity, ...pickLiveActivityOptions(config.liveActivity) }
      }
      if (config.iosDataProtection !== undefined) {
        globalIosDataProtection = config.iosDataProtection
      }
      if (config.allowsCellularAccess !== undefined) {
        globalAllowsCellularAccess = config.allowsCellularAccess
      }
      if (config.isLogsEnabled !== undefined) {
        isLogsEnabled = config.isLogsEnabled
      }
      if ('logCallback' in config) {
        logCallback = config.logCallback
      }

      let normalizedHeaders: Record<string, string> | undefined
      if (config.headers !== undefined) {
        normalizedHeaders = normalizeGlobalHeaders(config.headers)
        globalHeaders = { ...normalizedHeaders }
      }

      const nativeConfig: NativeDownloaderConfig = {}
      if (config.sessionIdentifier !== undefined) nativeConfig.sessionIdentifier = config.sessionIdentifier
      if (config.allowsCellularAccess !== undefined) nativeConfig.allowsCellularAccess = config.allowsCellularAccess
      if (config.isDiscretionary !== undefined) nativeConfig.isDiscretionary = config.isDiscretionary
      if (config.progressInterval !== undefined) nativeConfig.progressInterval = config.progressInterval
      if (config.progressMinBytes !== undefined) nativeConfig.progressMinBytes = config.progressMinBytes
      if (config.maxParallelDownloads !== undefined) nativeConfig.maxParallelDownloads = config.maxParallelDownloads
      if (normalizedHeaders !== undefined) nativeConfig.headers = normalizedHeaders
      if (config.iosDataProtection !== undefined) nativeConfig.iosDataProtection = config.iosDataProtection
      if (config.showNotificationsEnabled !== undefined) {
        nativeConfig.showNotificationsEnabled = config.showNotificationsEnabled
      }
      if (config.showCancelAction !== undefined) nativeConfig.showCancelAction = config.showCancelAction
      if (config.showCompletionNotification !== undefined) {
        nativeConfig.showCompletionNotification = config.showCompletionNotification
      }
      if (resolvedTexts !== undefined) {
        notificationTexts = resolvedTexts
        nativeConfig.notificationTexts = { ...resolvedTexts }
      }
      if (resolvedGrouping !== undefined) {
        notificationsGrouping = resolvedGrouping
        nativeConfig.notificationsGrouping = resolvedGrouping
      }
      if (config.liveActivity?.updateInterval !== undefined) {
        nativeConfig.liveActivityUpdateInterval = config.liveActivity.updateInterval
      }

      getNative().setConfig(nativeConfig)
      log('Updated configuration', {
        sessionIdentifier: nativeConfig.sessionIdentifier,
        allowsCellularAccess: nativeConfig.allowsCellularAccess,
        isDiscretionary: nativeConfig.isDiscretionary,
        progressInterval: nativeConfig.progressInterval,
        progressMinBytes: nativeConfig.progressMinBytes,
        maxParallelDownloads: nativeConfig.maxParallelDownloads,
        iosDataProtection: nativeConfig.iosDataProtection,
        headers: summarizeHeaders(config.headers),
        showNotificationsEnabled: nativeConfig.showNotificationsEnabled,
        showCancelAction: nativeConfig.showCancelAction,
        showCompletionNotification: nativeConfig.showCompletionNotification,
        notificationsGrouping: resolvedGrouping
          ? { enabled: resolvedGrouping.enabled, mode: resolvedGrouping.mode }
          : undefined,
        liveActivityEnabled: globalLiveActivity.enabled === true,
        liveActivityUpdateInterval: nativeConfig.liveActivityUpdateInterval,
        isLogsEnabled,
        hasCustomLogCallback: logCallback !== undefined,
      })
    },

    getDirectories(): DownloadDirectories {
      return getNative().getDirectories()
    },

    createDownloadTask(options: DownloadOptions): DownloadTask {
      const id = options.id.trim()
      if (!id) {
        throw new Error('Download id must be a non-empty string.')
      }
      const url = options.url.trim()
      if (!isHttpUrl(url)) {
        throw new Error(`Download url must be an http:// or https:// URL (received "${options.url}").`)
      }
      const destination = normalizeFilePath(options.destination)
      if (!destination) {
        throw new Error('Download destination must be a non-empty file path.')
      }
      validateIosDataProtection(options.iosDataProtection)
      validateMaxRedirects(options.maxRedirects)
      const notificationTitle = normalizeOptionalText(options.notificationTitle, 'notificationTitle')
      const groupId = normalizeOptionalText(options.groupId, 'groupId')
      const groupName = normalizeOptionalText(options.groupName, 'groupName')
      if (typeof options.liveActivity !== 'boolean') {
        validateLiveActivityOptions(options.liveActivity, 'liveActivity')
      }

      const existing = tasks.get(id)
      if (existing && ACTIVE_STATES.has(existing.state)) {
        throw new Error(`A download with id "${id}" is already ${existing.state}. Stop or reuse it first.`)
      }

      const normalizedOptions: DownloadOptions = {
        ...options,
        id,
        url,
        destination,
        notificationTitle,
        groupId,
        groupName,
      }
      const initialSnapshot: DownloadTaskSnapshot = {
        id,
        url,
        destination,
        state: 'PENDING',
        bytesDownloaded: 0,
        bytesTotal: -1,
        metadata: options.metadata,
      }
      const task = new ManagedDownloadTask(initialSnapshot, taskController, {
        started: false,
        pendingOptions: normalizedOptions,
      })
      tasks.set(id, task)
      log('Created pending download task', {
        id,
        url: sanitizeUrl(url),
        destination,
        headers: summarizeHeaders(options.headers),
        metadataBytes: serializeMetadata(options.metadata)?.length ?? 0,
      })
      return task
    },

    async getExistingDownloadTasks(): Promise<DownloadTask[]> {
      const native = ensureSubscribed()
      const snapshots = await native.getExistingDownloadTasks()
      const reattached = snapshots.map(upsertTask)
      log('Reattached existing download tasks', {
        count: reattached.length,
        taskIds: reattached.map((task) => task.id),
      })
      return reattached
    },

    completeHandler(jobId: string): void {
      if (!jobId.trim()) return
      log('Acknowledging background completion handler', { jobId })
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

    async pauseAllDownloads(): Promise<void> {
      const pausable = [...tasks.values()].filter(
        (task) => task.isStarted && (task.state === 'DOWNLOADING' || task.state === 'PENDING'),
      )
      await Promise.all(pausable.map((task) => task.pause()))
    },

    async resumeAllDownloads(): Promise<void> {
      const paused = [...tasks.values()].filter((task) => task.isStarted && task.state === 'PAUSED')
      await Promise.all(paused.map((task) => task.resume()))
    },

    async stopAllDownloads(): Promise<void> {
      const active = [...tasks.values()].filter((task) => ACTIVE_STATES.has(task.state))
      await Promise.all(active.map((task) => task.stop()))
    },

    onDownloadEvent(listener: (event: DownloadEvent) => void): Unsubscribe {
      ensureSubscribed()
      globalListeners.add(listener)
      return () => {
        globalListeners.delete(listener)
      }
    },

    getTransferDefaults(): TransferDefaults {
      return {
        headers: { ...globalHeaders },
        allowsCellularAccess: globalAllowsCellularAccess,
        isLogsEnabled,
        logCallback,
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
      isLogsEnabled = false
      logCallback = undefined
      notificationTexts = { ...DEFAULT_NOTIFICATION_TEXTS }
      notificationsGrouping = undefined
    },
  }
}
