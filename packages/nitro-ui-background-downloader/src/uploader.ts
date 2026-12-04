import { type TransferDefaults, transferHelpers } from './downloader'
import type {
  NativeUploadRequest,
  NativeUploadTaskSnapshot,
  UploadBeginEvent,
  UploadCompleteEvent,
  UploadErrorEvent,
  UploadMethod,
  UploadPartResult,
  UploadProgressEvent,
  UploadState,
  UploadStateChangeEvent,
  UploadType,
} from './specs/BackgroundDownloader.nitro'
import type { ListenerSubscription } from './specs/ListenerSubscription'
import type { Unsubscribe, UploadEvent, UploadOptions, UploadTask, UploadTaskSnapshot } from './types'

const {
  isHttpUrl,
  normalizeFilePath,
  mergeHeaders,
  serializeMetadata,
  parseMetadata,
  summarizeHeaders,
  sanitizeUrl,
  sanitizeText,
  normalizePercent,
} = transferHelpers

/** Minimal native upload interface satisfied by the Nitro `BackgroundDownloader` HybridObject. */
export interface NativeBackgroundUploaderBridge {
  startUpload(request: NativeUploadRequest): NativeUploadTaskSnapshot
  pauseUpload(id: string): Promise<void>
  resumeUpload(id: string): Promise<void>
  stopUpload(id: string): Promise<void>
  getUpload(id: string): Promise<NativeUploadTaskSnapshot | undefined>
  getExistingUploadTasks(): Promise<NativeUploadTaskSnapshot[]>
  completeUploadHandler(id: string): void
  addOnUploadBeginListener(listener: (event: UploadBeginEvent) => void): ListenerSubscription
  addOnUploadProgressListener(listener: (event: UploadProgressEvent) => void): ListenerSubscription
  addOnUploadCompleteListener(listener: (event: UploadCompleteEvent) => void): ListenerSubscription
  addOnUploadErrorListener(listener: (event: UploadErrorEvent) => void): ListenerSubscription
  addOnUploadStateChangeListener(listener: (event: UploadStateChangeEvent) => void): ListenerSubscription
}

const LOG_TAG = 'NitroBackgroundDownloader'
const ACTIVE_STATES = new Set<UploadState>(['PENDING', 'UPLOADING', 'PAUSED'])
const TERMINAL_STATES = new Set<UploadState>(['DONE', 'FAILED', 'STOPPED'])
const VALID_METHODS = new Set<UploadMethod>(['POST', 'PUT', 'PATCH'])
const VALID_UPLOAD_TYPES = new Set<UploadType>(['raw', 'multipart', 'parts'])
const DEFAULT_FIELD_NAME = 'file'

const DEFAULT_TRANSFER_DEFAULTS: TransferDefaults = {
  headers: {},
  allowsCellularAccess: true,
  isLogsEnabled: false,
  logCallback: undefined,
}

function toPublicSnapshot(snapshot: NativeUploadTaskSnapshot): UploadTaskSnapshot {
  return {
    id: snapshot.id,
    url: snapshot.url,
    source: snapshot.source,
    method: snapshot.method,
    uploadType: snapshot.uploadType,
    state: snapshot.state,
    bytesUploaded: snapshot.bytesUploaded,
    bytesTotal: snapshot.bytesTotal,
    responseCode: snapshot.responseCode,
    responseBody: snapshot.responseBody,
    responseHeaders: snapshot.responseHeaders,
    parts: snapshot.parts,
    metadata: parseMetadata(snapshot.metadata),
    error: snapshot.error,
    errorCode: snapshot.errorCode,
  }
}

function completeEventFromSnapshot(snapshot: UploadTaskSnapshot): UploadCompleteEvent {
  return {
    id: snapshot.id,
    responseCode: snapshot.responseCode ?? 200,
    responseBody: snapshot.responseBody ?? '',
    responseHeaders: snapshot.responseHeaders ?? {},
    bytesUploaded: snapshot.bytesUploaded,
    bytesTotal: snapshot.bytesTotal > 0 ? snapshot.bytesTotal : snapshot.bytesUploaded,
    parts: snapshot.parts,
  }
}

function errorEventFromSnapshot(snapshot: UploadTaskSnapshot): UploadErrorEvent {
  return {
    id: snapshot.id,
    error: snapshot.error ?? `Upload "${snapshot.id}" failed`,
    errorCode: snapshot.errorCode ?? snapshot.responseCode,
    responseCode: snapshot.responseCode,
    responseBody: snapshot.responseBody,
  }
}

interface UploadTaskController {
  start(task: ManagedUploadTask, options: NormalizedUploadOptions): NativeUploadTaskSnapshot
  pause(task: ManagedUploadTask): Promise<void>
  resume(id: string): Promise<void>
  stop(task: ManagedUploadTask): Promise<void>
  refresh(id: string): Promise<UploadTaskSnapshot | undefined>
}

interface NormalizedUploadOptions extends UploadOptions {
  url: string
  method: UploadMethod
  uploadType: UploadType
}

class ManagedUploadTask implements UploadTask {
  readonly id: string
  readonly url: string
  readonly source: string
  readonly method: UploadMethod
  readonly uploadType: UploadType
  readonly metadata: UploadTaskSnapshot['metadata']

  private _state: UploadState
  private _bytesUploaded: number
  private _bytesTotal: number
  private _responseCode: number | undefined
  private _responseBody: string | undefined
  private _responseHeaders: Record<string, string> | undefined
  private _parts: UploadPartResult[] | undefined
  private _errorMessage: string | undefined
  private _lastErrorEvent: UploadErrorEvent | undefined
  private _started: boolean
  private _hasBegun: boolean
  private readonly pendingOptions: NormalizedUploadOptions | undefined

  private readonly beginHandlers = new Set<(event: UploadBeginEvent) => void>()
  private readonly progressHandlers = new Set<(event: UploadProgressEvent) => void>()
  private readonly doneHandlers = new Set<(event: UploadCompleteEvent) => void>()
  private readonly errorHandlers = new Set<(event: UploadErrorEvent) => void>()
  private readonly stateChangeHandlers = new Set<(event: UploadStateChangeEvent) => void>()

  private completionPromise: Promise<UploadCompleteEvent> | undefined
  private resolveCompletion: ((event: UploadCompleteEvent) => void) | undefined
  private rejectCompletion: ((reason: Error) => void) | undefined
  private settledResult: { kind: 'done'; event: UploadCompleteEvent } | { kind: 'error'; error: Error } | undefined

  constructor(
    snapshot: UploadTaskSnapshot,
    private readonly controller: UploadTaskController,
    init: { started: boolean; pendingOptions?: NormalizedUploadOptions },
  ) {
    this.id = snapshot.id
    this.url = snapshot.url
    this.source = snapshot.source
    this.method = snapshot.method
    this.uploadType = snapshot.uploadType
    this.metadata = snapshot.metadata
    this._state = snapshot.state
    this._bytesUploaded = snapshot.bytesUploaded
    this._bytesTotal = snapshot.bytesTotal
    this._responseCode = snapshot.responseCode
    this._responseBody = snapshot.responseBody
    this._responseHeaders = snapshot.responseHeaders
    this._parts = snapshot.parts
    this._errorMessage = snapshot.error
    this._started = init.started
    this._hasBegun = init.started && (snapshot.bytesUploaded > 0 || snapshot.responseCode !== undefined)
    this.pendingOptions = init.pendingOptions
    this.settleFromSnapshot(snapshot)
  }

  get isStarted(): boolean {
    return this._started
  }

  get state(): UploadState {
    return this._state
  }

  get bytesUploaded(): number {
    return this._bytesUploaded
  }

  get bytesTotal(): number {
    return this._bytesTotal
  }

  get responseCode(): number | undefined {
    return this._responseCode
  }

  get responseBody(): string | undefined {
    return this._responseBody
  }

  get responseHeaders(): Record<string, string> | undefined {
    return this._responseHeaders
  }

  get parts(): UploadPartResult[] | undefined {
    return this._parts
  }

  get errorMessage(): string | undefined {
    return this._errorMessage
  }

  get completion(): Promise<UploadCompleteEvent> {
    if (this.completionPromise) return this.completionPromise
    if (this.settledResult) {
      this.completionPromise =
        this.settledResult.kind === 'done'
          ? Promise.resolve(this.settledResult.event)
          : Promise.reject(this.settledResult.error)
      return this.completionPromise
    }
    this.completionPromise = new Promise<UploadCompleteEvent>((resolve, reject) => {
      this.resolveCompletion = resolve
      this.rejectCompletion = reject
    })
    return this.completionPromise
  }

  begin(handler: (event: UploadBeginEvent) => void): this {
    this.beginHandlers.add(handler)
    return this
  }

  progress(handler: (event: UploadProgressEvent) => void): this {
    this.progressHandlers.add(handler)
    return this
  }

  done(handler: (event: UploadCompleteEvent) => void): this {
    this.doneHandlers.add(handler)
    if (this.settledResult?.kind === 'done') {
      handler(this.settledResult.event)
    }
    return this
  }

  error(handler: (event: UploadErrorEvent) => void): this {
    this.errorHandlers.add(handler)
    if (this._state === 'FAILED') {
      handler(
        this._lastErrorEvent ?? {
          id: this.id,
          error: this._errorMessage ?? `Upload "${this.id}" failed`,
          errorCode: this._responseCode,
        },
      )
    }
    return this
  }

  stateChange(handler: (event: UploadStateChangeEvent) => void): this {
    this.stateChangeHandlers.add(handler)
    return this
  }

  start(): this {
    if (TERMINAL_STATES.has(this._state)) {
      throw new Error(`Cannot start upload "${this.id}" in state "${this._state}".`)
    }
    if (this._started || !this.pendingOptions) {
      return this
    }
    const snapshot = this.controller.start(this, this.pendingOptions)
    this._started = true
    this.applySnapshot(toPublicSnapshot(snapshot))
    return this
  }

  async pause(): Promise<void> {
    if (!this._started) {
      throw new Error(`Upload "${this.id}" has not been started yet. Call start() first.`)
    }
    await this.controller.pause(this)
  }

  async resume(): Promise<void> {
    if (!this._started) {
      throw new Error(`Upload "${this.id}" has not been started yet. Call start() first.`)
    }
    if (this._state === 'DONE' || this._state === 'STOPPED') {
      throw new Error(`Cannot resume upload "${this.id}" in state "${this._state}".`)
    }
    if (this._state === 'FAILED') {
      // A failed upload restarts from byte 0; re-arm the lazy completion promise for the new attempt.
      this.settledResult = undefined
      this.completionPromise = undefined
      this._lastErrorEvent = undefined
      this._errorMessage = undefined
    }
    await this.controller.resume(this.id)
  }

  async stop(): Promise<void> {
    await this.controller.stop(this)
  }

  async refresh(): Promise<UploadTaskSnapshot | undefined> {
    if (!this._started) {
      return this.localSnapshot()
    }
    const snapshot = await this.controller.refresh(this.id)
    if (snapshot) {
      this.applySnapshot(snapshot)
    }
    return snapshot
  }

  localSnapshot(): UploadTaskSnapshot {
    return {
      id: this.id,
      url: this.url,
      source: this.source,
      method: this.method,
      uploadType: this.uploadType,
      state: this._state,
      bytesUploaded: this._bytesUploaded,
      bytesTotal: this._bytesTotal,
      responseCode: this._responseCode,
      responseBody: this._responseBody,
      responseHeaders: this._responseHeaders,
      parts: this._parts,
      metadata: this.metadata,
      error: this._errorMessage,
    }
  }

  applySnapshot(snapshot: UploadTaskSnapshot): void {
    this._state = snapshot.state
    this._bytesUploaded = snapshot.bytesUploaded
    this._bytesTotal = snapshot.bytesTotal
    this._responseCode = snapshot.responseCode
    this._responseBody = snapshot.responseBody
    this._responseHeaders = snapshot.responseHeaders
    this._parts = snapshot.parts
    this._errorMessage = snapshot.error
    this.settleFromSnapshot(snapshot)
  }

  handleBegin(event: UploadBeginEvent): boolean {
    if (this._hasBegun) return false
    this._hasBegun = true
    if (event.expectedBytes > 0) {
      this._bytesTotal = event.expectedBytes
    }
    if (this._state === 'PENDING') {
      this._state = 'UPLOADING'
    }
    for (const handler of [...this.beginHandlers]) {
      handler(event)
    }
    return true
  }

  handleProgress(event: UploadProgressEvent): boolean {
    if (TERMINAL_STATES.has(this._state)) return false
    this._bytesUploaded = event.bytesUploaded
    this._bytesTotal = event.bytesTotal
    if (this._state === 'PENDING') {
      this._state = 'UPLOADING'
    }
    for (const handler of [...this.progressHandlers]) {
      handler(event)
    }
    return true
  }

  handleComplete(event: UploadCompleteEvent): void {
    this._state = 'DONE'
    this._bytesUploaded = event.bytesUploaded
    this._bytesTotal = event.bytesTotal > 0 ? event.bytesTotal : event.bytesUploaded
    this._responseCode = event.responseCode
    this._responseBody = event.responseBody
    this._responseHeaders = event.responseHeaders
    if (event.parts) this._parts = event.parts
    this._errorMessage = undefined
    this.settle({ kind: 'done', event })
    for (const handler of [...this.doneHandlers]) {
      handler(event)
    }
  }

  handleError(event: UploadErrorEvent): void {
    // A task stopped from its Android notification cancel action reports `error` with
    // `errorCode = -1` around its `STOPPED` state change; it stays `STOPPED` whichever arrives first.
    if (this._state !== 'STOPPED') this._state = 'FAILED'
    this._errorMessage = event.error
    this._lastErrorEvent = event
    if (event.responseCode !== undefined) this._responseCode = event.responseCode
    if (event.responseBody !== undefined) this._responseBody = event.responseBody
    this.settle({ kind: 'error', error: new Error(event.error) })
    for (const handler of [...this.errorHandlers]) {
      handler(event)
    }
  }

  handleStateChange(event: UploadStateChangeEvent): boolean {
    if (this._state === event.state) return false
    // `callAndForget` can deliver a stale non-terminal state after the terminal event already
    // settled the task; DONE and STOPPED are final, and FAILED only leaves via resume().
    if ((this._state === 'DONE' || this._state === 'STOPPED') && !TERMINAL_STATES.has(event.state)) {
      return false
    }
    if (this._state === 'FAILED' && this.settledResult && !TERMINAL_STATES.has(event.state)) {
      return false
    }
    this._state = event.state
    if (event.state === 'STOPPED' && !this.settledResult) {
      const err = new Error(`Upload "${this.id}" was stopped`)
      this._errorMessage = err.message
      this.settle({ kind: 'error', error: err })
    }
    for (const handler of [...this.stateChangeHandlers]) {
      handler(event)
    }
    return true
  }

  private settle(result: { kind: 'done'; event: UploadCompleteEvent } | { kind: 'error'; error: Error }): void {
    this.settledResult = result
    if (result.kind === 'done') {
      this.resolveCompletion?.(result.event)
    } else {
      this.rejectCompletion?.(result.error)
    }
    this.resolveCompletion = undefined
    this.rejectCompletion = undefined
  }

  private settleFromSnapshot(snapshot: UploadTaskSnapshot): void {
    if (this.settledResult) return
    if (snapshot.state === 'DONE') {
      this.settle({ kind: 'done', event: completeEventFromSnapshot(snapshot) })
    } else if (snapshot.state === 'FAILED') {
      const event = errorEventFromSnapshot(snapshot)
      this._lastErrorEvent = event
      this.settle({ kind: 'error', error: new Error(event.error) })
    } else if (snapshot.state === 'STOPPED') {
      const message = `Upload "${snapshot.id}" was stopped`
      this._errorMessage = message
      this.settle({ kind: 'error', error: new Error(message) })
    }
  }
}

export interface BackgroundUploaderInstance {
  createUploadTask(options: UploadOptions): UploadTask
  getExistingUploadTasks(): Promise<UploadTask[]>
  completeUploadHandler(id: string): void
  getUpload(id: string): UploadTask | undefined
  getActiveUploads(): UploadTask[]
  pauseAllUploads(): Promise<void>
  resumeAllUploads(): Promise<void>
  stopAllUploads(): Promise<void>
  onUploadEvent(listener: (event: UploadEvent) => void): Unsubscribe
  dispose(): void
}

function validateUploadOptions(options: UploadOptions): NormalizedUploadOptions {
  const id = typeof options.id === 'string' ? options.id.trim() : ''
  if (!id) {
    throw new Error('Upload id must be a non-empty string.')
  }
  const partUrls = validatePartUrls(options.partUrls)
  const url = typeof options.url === 'string' ? options.url.trim() : (partUrls?.[0] ?? '')
  if (!isHttpUrl(url)) {
    throw new Error(`Upload url must be an http:// or https:// URL (received "${String(options.url)}").`)
  }
  const source = typeof options.source === 'string' ? normalizeFilePath(options.source) : ''
  if (!source) {
    throw new Error('Upload source must be a non-empty file path.')
  }
  const method = (options.method ?? (partUrls ? 'PUT' : 'POST')).toUpperCase() as UploadMethod
  if (!VALID_METHODS.has(method)) {
    throw new Error(`Upload method must be one of 'POST', 'PUT', or 'PATCH' (received "${String(options.method)}").`)
  }
  if (options.uploadType !== undefined && !VALID_UPLOAD_TYPES.has(options.uploadType)) {
    throw new Error(
      `Upload uploadType must be 'raw', 'multipart', or 'parts' (received "${String(options.uploadType)}").`,
    )
  }
  if (options.fieldName !== undefined && (typeof options.fieldName !== 'string' || !options.fieldName.trim())) {
    throw new Error('Upload fieldName must be a non-empty string.')
  }
  if (options.mimeType !== undefined && (typeof options.mimeType !== 'string' || !options.mimeType.trim())) {
    throw new Error('Upload mimeType must be a non-empty string.')
  }
  if (options.parameters !== undefined) {
    if (options.parameters === null || typeof options.parameters !== 'object' || Array.isArray(options.parameters)) {
      throw new Error('Upload parameters must be an object of string values.')
    }
    for (const [key, value] of Object.entries(options.parameters)) {
      if (typeof value !== 'string') {
        throw new Error(`Upload parameter "${key}" must be a string.`)
      }
    }
  }
  const wantsMultipart = options.fieldName !== undefined || options.parameters !== undefined
  if (partUrls && wantsMultipart) {
    throw new Error('Upload partUrls cannot be combined with fieldName or parameters.')
  }
  if (options.partSize !== undefined) {
    if (typeof options.partSize !== 'number' || !Number.isSafeInteger(options.partSize) || options.partSize <= 0) {
      throw new Error(`Upload partSize must be a positive integer (received ${String(options.partSize)}).`)
    }
    if (!partUrls) {
      throw new Error('Upload partSize requires partUrls.')
    }
  }
  const uploadType: UploadType = options.uploadType ?? (partUrls ? 'parts' : wantsMultipart ? 'multipart' : 'raw')
  if (uploadType === 'raw' && wantsMultipart) {
    throw new Error("Upload fieldName and parameters require uploadType 'multipart'.")
  }
  if ((uploadType === 'parts') !== (partUrls !== undefined)) {
    throw new Error("Upload partUrls requires uploadType 'parts', and uploadType 'parts' requires partUrls.")
  }
  return {
    ...options,
    id,
    url,
    source,
    method,
    uploadType,
    partUrls,
    fieldName: uploadType === 'multipart' ? (options.fieldName?.trim() ?? DEFAULT_FIELD_NAME) : undefined,
    mimeType: options.mimeType?.trim(),
  }
}

function validatePartUrls(partUrls: UploadOptions['partUrls']): string[] | undefined {
  if (partUrls === undefined) return undefined
  if (!Array.isArray(partUrls) || partUrls.length === 0) {
    throw new Error('Upload partUrls must be a non-empty array of http:// or https:// URLs.')
  }
  return partUrls.map((partUrl: unknown, index) => {
    const trimmed = typeof partUrl === 'string' ? partUrl.trim() : ''
    if (!isHttpUrl(trimmed)) {
      throw new Error(`Upload partUrls[${index}] must be an http:// or https:// URL (received "${String(partUrl)}").`)
    }
    return trimmed
  })
}

/**
 * Creates a background upload manager wired to a native bridge implementation.
 * `getDefaults` supplies the global `setConfig` defaults (headers, cellular policy, logging) shared
 * with the download manager. Useful for testing or isolating uploader instances.
 */
export function createBackgroundUploader(
  getNative: () => NativeBackgroundUploaderBridge,
  getDefaults: () => TransferDefaults = () => DEFAULT_TRANSFER_DEFAULTS,
): BackgroundUploaderInstance {
  const tasks = new Map<string, ManagedUploadTask>()
  const globalListeners = new Set<(event: UploadEvent) => void>()
  let nativeSubscriptions: ListenerSubscription[] | undefined

  const log = (message: string, ...args: unknown[]): void => {
    const defaults = getDefaults()
    if (!defaults.isLogsEnabled) return
    if (defaults.logCallback) {
      defaults.logCallback(LOG_TAG, message, ...args)
      return
    }
    console.log(`[${LOG_TAG}] ${message}`, ...args)
  }

  const emitGlobal = (event: UploadEvent): void => {
    for (const listener of [...globalListeners]) {
      listener(event)
    }
  }

  const ensureSubscribed = (): NativeBackgroundUploaderBridge => {
    const native = getNative()
    if (!nativeSubscriptions) {
      nativeSubscriptions = [
        native.addOnUploadBeginListener((event) => {
          const task = tasks.get(event.id)
          if (task && !task.handleBegin(event)) return
          log('Upload began', { id: event.id, expectedBytes: event.expectedBytes })
          emitGlobal({ type: 'begin', ...event })
        }),
        native.addOnUploadProgressListener((rawEvent) => {
          const event: UploadProgressEvent = {
            ...rawEvent,
            percent: normalizePercent(rawEvent.bytesUploaded, rawEvent.bytesTotal, rawEvent.percent),
          }
          const task = tasks.get(event.id)
          if (task && !task.handleProgress(event)) return
          log('Upload progress', {
            id: event.id,
            bytesUploaded: event.bytesUploaded,
            bytesTotal: event.bytesTotal,
            percent: event.percent,
          })
          emitGlobal({ type: 'progress', ...event })
        }),
        native.addOnUploadCompleteListener((event) => {
          tasks.get(event.id)?.handleComplete(event)
          log('Upload done', {
            id: event.id,
            responseCode: event.responseCode,
            responseBytes: event.responseBody.length,
            responseHeaders: summarizeHeaders(event.responseHeaders),
            partCount: event.parts?.length,
            bytesUploaded: event.bytesUploaded,
            bytesTotal: event.bytesTotal,
          })
          emitGlobal({ type: 'done', ...event })
        }),
        native.addOnUploadErrorListener((event) => {
          tasks.get(event.id)?.handleError(event)
          log('Upload failed', {
            id: event.id,
            error: sanitizeText(event.error),
            errorCode: event.errorCode,
            responseCode: event.responseCode,
            responseBytes: event.responseBody?.length ?? 0,
          })
          emitGlobal({ type: 'error', ...event })
        }),
        native.addOnUploadStateChangeListener((event) => {
          const task = tasks.get(event.id)
          if (task && !task.handleStateChange(event)) return
          log('Upload state changed', { id: event.id, state: event.state })
          emitGlobal({ type: 'stateChange', ...event })
        }),
      ]
    }
    return native
  }

  const applyLocalState = (task: ManagedUploadTask, state: UploadState): void => {
    if (task.state === state) return
    const event: UploadStateChangeEvent = { id: task.id, state }
    if (task.handleStateChange(event)) {
      log('Upload state changed', { id: task.id, state })
      emitGlobal({ type: 'stateChange', ...event })
    }
  }

  const controller: UploadTaskController = {
    start(_task: ManagedUploadTask, options: NormalizedUploadOptions): NativeUploadTaskSnapshot {
      const native = ensureSubscribed()
      const defaults = getDefaults()
      const effectiveCellular = options.allowsCellularAccess ?? defaults.allowsCellularAccess
      const serializedMetadata = serializeMetadata(options.metadata)
      const request: NativeUploadRequest = {
        id: options.id,
        url: options.url,
        source: options.source,
        method: options.method,
        uploadType: options.uploadType,
        headers: mergeHeaders(defaults.headers, options.headers),
        mimeType: options.mimeType,
        fieldName: options.fieldName,
        parameters: options.uploadType === 'multipart' ? options.parameters : undefined,
        partUrls: options.partUrls,
        partSize: options.partSize,
        metadata: serializedMetadata,
        allowsCellularAccess: options.allowsCellularAccess,
        isAllowedOverMetered: options.isAllowedOverMetered ?? effectiveCellular,
        isAllowedOverRoaming: options.isAllowedOverRoaming ?? effectiveCellular,
      }
      log('Starting upload task', {
        id: request.id,
        url: sanitizeUrl(request.url),
        source: request.source,
        method: request.method,
        uploadType: request.uploadType,
        mimeType: request.mimeType,
        fieldName: request.fieldName,
        parameterNames: request.parameters ? Object.keys(request.parameters).sort() : undefined,
        partCount: request.partUrls?.length,
        partSize: request.partSize,
        headers: summarizeHeaders(request.headers),
        metadataBytes: serializedMetadata?.length ?? 0,
        allowsCellularAccess: request.allowsCellularAccess,
        isAllowedOverMetered: request.isAllowedOverMetered,
        isAllowedOverRoaming: request.isAllowedOverRoaming,
      })
      return native.startUpload(request)
    },
    async pause(task: ManagedUploadTask): Promise<void> {
      log('Pausing upload task', { id: task.id })
      await ensureSubscribed().pauseUpload(task.id)
      if (!TERMINAL_STATES.has(task.state)) {
        applyLocalState(task, 'PAUSED')
      }
    },
    async resume(id: string): Promise<void> {
      log('Resuming upload task', { id })
      await ensureSubscribed().resumeUpload(id)
    },
    async stop(task: ManagedUploadTask): Promise<void> {
      log('Stopping upload task', { id: task.id, started: task.isStarted })
      if (task.isStarted) {
        await ensureSubscribed().stopUpload(task.id)
      }
      applyLocalState(task, 'STOPPED')
    },
    async refresh(id: string): Promise<UploadTaskSnapshot | undefined> {
      const snapshot = await ensureSubscribed().getUpload(id)
      return snapshot ? toPublicSnapshot(snapshot) : undefined
    },
  }

  const upsertTask = (rawSnapshot: NativeUploadTaskSnapshot): ManagedUploadTask => {
    const snapshot = toPublicSnapshot(rawSnapshot)
    const existing = tasks.get(snapshot.id)
    if (existing?.isStarted) {
      existing.applySnapshot(snapshot)
      return existing
    }
    const created = new ManagedUploadTask(snapshot, controller, { started: true })
    tasks.set(snapshot.id, created)
    return created
  }

  return {
    createUploadTask(options: UploadOptions): UploadTask {
      const normalized = validateUploadOptions(options)
      const existing = tasks.get(normalized.id)
      if (existing && ACTIVE_STATES.has(existing.state)) {
        throw new Error(`An upload with id "${normalized.id}" is already ${existing.state}. Stop or reuse it first.`)
      }
      const task = new ManagedUploadTask(
        {
          id: normalized.id,
          url: normalized.url,
          source: normalized.source,
          method: normalized.method,
          uploadType: normalized.uploadType,
          state: 'PENDING',
          bytesUploaded: 0,
          bytesTotal: -1,
          metadata: normalized.metadata,
        },
        controller,
        { started: false, pendingOptions: normalized },
      )
      tasks.set(normalized.id, task)
      log('Created pending upload task', {
        id: normalized.id,
        url: sanitizeUrl(normalized.url),
        source: normalized.source,
        method: normalized.method,
        uploadType: normalized.uploadType,
        headers: summarizeHeaders(normalized.headers),
        metadataBytes: serializeMetadata(normalized.metadata)?.length ?? 0,
      })
      return task
    },

    async getExistingUploadTasks(): Promise<UploadTask[]> {
      const snapshots = await ensureSubscribed().getExistingUploadTasks()
      const reattached = snapshots.map(upsertTask)
      log('Reattached existing upload tasks', {
        count: reattached.length,
        taskIds: reattached.map((task) => task.id),
      })
      return reattached
    },

    completeUploadHandler(id: string): void {
      const trimmed = id.trim()
      if (!trimmed) return
      log('Acknowledging upload completion', { id: trimmed })
      getNative().completeUploadHandler(trimmed)
      const task = tasks.get(trimmed)
      if (task && TERMINAL_STATES.has(task.state)) {
        tasks.delete(trimmed)
      }
    },

    getUpload(id: string): UploadTask | undefined {
      return tasks.get(id)
    },

    getActiveUploads(): UploadTask[] {
      return [...tasks.values()].filter((task) => ACTIVE_STATES.has(task.state))
    },

    async pauseAllUploads(): Promise<void> {
      const pausable = [...tasks.values()].filter(
        (task) => task.isStarted && (task.state === 'UPLOADING' || task.state === 'PENDING'),
      )
      await Promise.all(pausable.map((task) => task.pause()))
    },

    async resumeAllUploads(): Promise<void> {
      const paused = [...tasks.values()].filter((task) => task.isStarted && task.state === 'PAUSED')
      await Promise.all(paused.map((task) => task.resume()))
    },

    async stopAllUploads(): Promise<void> {
      const active = [...tasks.values()].filter((task) => ACTIVE_STATES.has(task.state))
      await Promise.all(active.map((task) => task.stop()))
    },

    onUploadEvent(listener: (event: UploadEvent) => void): Unsubscribe {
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
    },
  }
}
