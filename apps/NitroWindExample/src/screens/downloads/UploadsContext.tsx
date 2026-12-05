/** @jsxImportSource nitrowind */

import {
  completeUploadHandler,
  createDownloadTask,
  createUploadTask,
  getExistingDownloadTasks,
  getExistingUploadTasks,
  getUpload,
  onUploadEvent,
  pauseAllUploads,
  resumeAllUploads,
  stopAllUploads,
  type TransferMetadata,
  type UploadEvent,
  type UploadMethod,
  type UploadOptions,
  type UploadPartResult,
  type UploadState,
  type UploadTask,
  type UploadTaskSnapshot,
  type UploadType,
} from 'nitro-ui-background-downloader'
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { UPLOAD_SOURCE_ID_PREFIX, useDownloads } from './DownloadsContext'

/**
 * Where the demo uploads go.
 *
 * `local` is `test-server/transfer-server.ts` (the harness server): run `bun test-server/transfer-server.ts`
 * from `apps/NitroWindExample`, and on Android `adb reverse tcp:8795 tcp:8795`. It echoes checksums and
 * answers part uploads with an ETag of each part's checksum, like S3.
 * `httpbin` needs no setup, but its part "ETags" are fixed values it echoes back.
 */
export type UploadEndpoint = 'local' | 'httpbin'

/** The three upload demos: one raw body, one multipart form, one part upload. */
export type UploadDemo = 'raw' | 'multipart' | 'parts'

/** `undefined` follows the cellular policy. */
export type NetworkChoice = boolean | undefined

export const LOCAL_SERVER = 'http://127.0.0.1:8795'

export const SOURCE_SIZES = [
  { label: '1 MB', bytes: 1024 * 1024, remoteUrl: 'https://proof.ovh.net/files/1Mb.dat' },
  { label: '10 MB', bytes: 10 * 1024 * 1024, remoteUrl: 'https://proof.ovh.net/files/10Mb.dat' },
] as const

export type SourceSize = (typeof SOURCE_SIZES)[number]

export interface SourceFileState {
  readonly status: 'none' | 'preparing' | 'ready' | 'failed'
  readonly size: SourceSize
  readonly path?: string
  readonly bytes?: number
  readonly error?: string
}

export interface UploadDemoOptions {
  /** Method of the raw upload; multipart always POSTs, a part upload PUTs (POST on httpbin). */
  readonly rawMethod: UploadMethod
  /** Local server only: the server waits before reading each request or part, so there is time to pause. */
  readonly slowServer: boolean
  readonly partCount: number
  readonly isAllowedOverMetered: NetworkChoice
  readonly isAllowedOverRoaming: NetworkChoice
}

export interface UploadRowState {
  readonly id: string
  readonly label: string
  readonly demo?: UploadDemo
  readonly url: string
  readonly source: string
  readonly method: UploadMethod
  readonly uploadType: UploadType
  readonly state: UploadState
  readonly bytesUploaded: number
  readonly bytesTotal: number
  readonly percent: number
  readonly responseCode?: number
  readonly responseBody?: string
  readonly responseHeaders?: Record<string, string>
  readonly parts?: UploadPartResult[]
  /** Number of part URLs of a part upload. */
  readonly partCount?: number
  readonly error?: string
  readonly errorCode?: number
  readonly metadata?: TransferMetadata
  /** `completeUploadHandler` was called for this finished upload. */
  readonly acknowledged: boolean
}

interface UploadsContextValue {
  readonly rows: Record<string, UploadRowState>
  readonly orderedIds: readonly string[]
  readonly endpoint: UploadEndpoint
  readonly serverReachable: boolean | undefined
  readonly source: SourceFileState
  readonly statusMessage: string
  setEndpoint: (endpoint: UploadEndpoint) => void
  checkServer: () => Promise<void>
  prepareSource: (size: SourceSize) => Promise<void>
  startUpload: (demo: UploadDemo, options: UploadDemoOptions) => UploadRowState | undefined
  pauseUpload: (id: string) => Promise<void>
  resumeUpload: (id: string) => Promise<void>
  stopUpload: (id: string) => Promise<void>
  refreshUpload: (id: string) => Promise<void>
  acknowledgeUpload: (id: string) => void
  pauseAll: () => Promise<void>
  resumeAll: () => Promise<void>
  stopAll: () => Promise<void>
  reattachUploads: () => Promise<number>
}

const UploadsContext = createContext<UploadsContextValue | null>(null)

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

function percentOf(bytes: number, total: number): number {
  return total > 0 ? Math.min(1, Math.max(0, bytes / total)) : 0
}

function stringOf(metadata: TransferMetadata | undefined, key: string): string | undefined {
  const value = metadata?.[key]
  return typeof value === 'string' ? value : undefined
}

function numberOf(metadata: TransferMetadata | undefined, key: string): number | undefined {
  const value = metadata?.[key]
  return typeof value === 'number' ? value : undefined
}

function demoOf(metadata: TransferMetadata | undefined): UploadDemo | undefined {
  const demo = stringOf(metadata, 'demo')
  return demo === 'raw' || demo === 'multipart' || demo === 'parts' ? demo : undefined
}

function rowFromTask(task: UploadTask | UploadTaskSnapshot, previous?: UploadRowState): UploadRowState {
  const isTask = 'errorMessage' in task
  return {
    id: task.id,
    label: stringOf(task.metadata, 'label') ?? previous?.label ?? task.id,
    demo: demoOf(task.metadata) ?? previous?.demo,
    url: task.url,
    source: task.source,
    method: task.method,
    uploadType: task.uploadType,
    state: task.state,
    bytesUploaded: task.bytesUploaded,
    bytesTotal: task.bytesTotal,
    percent: task.state === 'DONE' ? 1 : percentOf(task.bytesUploaded, task.bytesTotal),
    responseCode: task.responseCode,
    responseBody: task.responseBody,
    responseHeaders: task.responseHeaders,
    parts: task.parts,
    partCount: numberOf(task.metadata, 'partCount') ?? previous?.partCount,
    error: isTask ? task.errorMessage : task.error,
    errorCode: isTask ? previous?.errorCode : task.errorCode,
    metadata: task.metadata,
    acknowledged: previous?.acknowledged ?? false,
  }
}

function summarizeUploadEvent(event: UploadEvent): string {
  switch (event.type) {
    case 'begin':
      return `Sending · expected ${event.expectedBytes >= 0 ? `${event.expectedBytes} B` : 'unknown size'}`
    case 'progress': {
      const pct = event.percent >= 0 ? `${Math.round(event.percent * 100)}%` : '…'
      return `${event.bytesUploaded} / ${event.bytesTotal} B (${pct})`
    }
    case 'done':
      return `HTTP ${event.responseCode} · ${event.bytesUploaded} B${event.parts ? ` · ${event.parts.length} parts` : ''}`
    case 'error':
      return `Error${event.errorCode !== undefined ? ` (${event.errorCode})` : ''}: ${event.error}`
    case 'stateChange':
      return `State → ${event.state}`
  }
}

/** The request of one demo against the chosen endpoint. */
function demoRequest(
  demo: UploadDemo,
  endpoint: UploadEndpoint,
  options: UploadDemoOptions,
  uploadId: string,
): Pick<UploadOptions, 'url' | 'method' | 'fieldName' | 'mimeType' | 'parameters' | 'partUrls' | 'headers'> {
  const slow = endpoint === 'local' && options.slowServer
  switch (demo) {
    case 'raw':
      return {
        url:
          endpoint === 'local'
            ? `${LOCAL_SERVER}/${slow ? 'slow?ms=3000' : 'raw'}`
            : `https://httpbin.org/${options.rawMethod.toLowerCase()}`,
        method: options.rawMethod,
        mimeType: 'application/octet-stream',
        headers: { 'X-Harness': 'example-app' },
      }
    case 'multipart':
      return {
        url: endpoint === 'local' ? `${LOCAL_SERVER}/multipart` : 'https://httpbin.org/post',
        method: 'POST',
        fieldName: 'document',
        mimeType: 'application/octet-stream',
        parameters: { title: 'Nitro example upload', uploadedBy: 'NitroWindExample' },
      }
    case 'parts':
      return {
        // httpbin's /response-headers accepts only GET and POST, and answers with the ETag from its query.
        method: endpoint === 'local' ? 'PUT' : 'POST',
        partUrls: Array.from({ length: options.partCount }, (_, i) =>
          endpoint === 'local'
            ? `${LOCAL_SERVER}/parts/${uploadId}/${i + 1}${slow ? '?ms=3000' : ''}`
            : `https://httpbin.org/response-headers?ETag=%22demo-part-${i + 1}%22`,
        ),
      }
  }
}

const DEMO_LABELS: Record<UploadDemo, string> = {
  raw: 'Raw',
  multipart: 'Multipart form-data',
  parts: 'Part upload',
}

export function UploadsProvider({ children }: { children: ReactNode }) {
  const { directories, recordEvent } = useDownloads()
  const [rows, setRows] = useState<Record<string, UploadRowState>>({})
  const [orderedIds, setOrderedIds] = useState<string[]>([])
  const [endpoint, setEndpoint] = useState<UploadEndpoint>('local')
  const [serverReachable, setServerReachable] = useState<boolean | undefined>(undefined)
  const [source, setSource] = useState<SourceFileState>({ status: 'none', size: SOURCE_SIZES[0] })
  const [statusMessage, setStatusMessage] = useState('Prepare a source file, then start an upload')

  const upsertRows = useCallback((tasks: readonly (UploadTask | UploadTaskSnapshot)[]) => {
    if (tasks.length === 0) return
    setRows((prev) => {
      const next = { ...prev }
      for (const task of tasks) next[task.id] = rowFromTask(task, prev[task.id])
      return next
    })
    setOrderedIds((prev) => {
      const missing = tasks.map((task) => task.id).filter((id) => !prev.includes(id))
      return missing.length > 0 ? [...missing, ...prev] : prev
    })
  }, [])

  const updateRow = useCallback((id: string, update: (row: UploadRowState) => UploadRowState) => {
    setRows((prev) => {
      const row = prev[id]
      return row ? { ...prev, [id]: update(row) } : prev
    })
  }, [])

  const checkServer = useCallback(async () => {
    try {
      const response = await fetch(`${LOCAL_SERVER}/fixture?bytes=1`)
      setServerReachable(response.ok)
    } catch {
      setServerReachable(false)
    }
  }, [])

  useEffect(() => {
    const unsubscribe = onUploadEvent((event) => {
      recordEvent('upload', event.id, event.type, summarizeUploadEvent(event))
      // The handle already applied the event; copy its fields so the row matches the library's view.
      const task = getUpload(event.id)
      setRows((prev) => {
        const existing = prev[event.id]
        const base = task ? rowFromTask(task, existing) : existing
        if (!base) return prev
        switch (event.type) {
          case 'progress':
            return {
              ...prev,
              [event.id]: {
                ...base,
                bytesUploaded: event.bytesUploaded,
                bytesTotal: event.bytesTotal,
                percent: event.percent >= 0 ? event.percent : base.percent,
              },
            }
          case 'done':
            return {
              ...prev,
              [event.id]: {
                ...base,
                state: 'DONE',
                percent: 1,
                responseCode: event.responseCode,
                responseBody: event.responseBody,
                responseHeaders: event.responseHeaders,
                parts: event.parts ?? base.parts,
                error: undefined,
              },
            }
          case 'error':
            return {
              ...prev,
              [event.id]: {
                ...base,
                error: event.error,
                errorCode: event.errorCode,
                responseCode: event.responseCode ?? base.responseCode,
                responseBody: event.responseBody ?? base.responseBody,
              },
            }
          case 'stateChange':
            return { ...prev, [event.id]: { ...base, state: event.state } }
          case 'begin':
            return { ...prev, [event.id]: { ...base, bytesTotal: event.expectedBytes, error: undefined } }
        }
      })
      if (event.type === 'done') setStatusMessage(`Upload ${event.id} accepted with HTTP ${event.responseCode}`)
      if (event.type === 'error') setStatusMessage(`Upload ${event.id} failed: ${event.error}`)
      // A paused part upload keeps its accepted parts: read them back so the card can show them.
      if (event.type === 'stateChange' && event.state === 'PAUSED' && task?.uploadType === 'parts') {
        void task.refresh().then((snapshot) => {
          if (snapshot)
            updateRow(event.id, (row) => ({
              ...row,
              parts: snapshot.parts,
              bytesUploaded: snapshot.bytesUploaded,
              percent: percentOf(snapshot.bytesUploaded, snapshot.bytesTotal),
            }))
        })
      }
    })

    // Reattachment: uploads that ran, paused, or finished while the app was not running.
    void getExistingUploadTasks().then((existing) => {
      upsertRows(existing)
      if (existing.length > 0) setStatusMessage(`Reattached ${existing.length} existing upload(s)`)
    })
    // A source file prepared in an earlier launch is still on disk.
    void getExistingDownloadTasks().then((downloads) => {
      const prepared = downloads.find((task) => task.id.startsWith(UPLOAD_SOURCE_ID_PREFIX) && task.state === 'DONE')
      const size = SOURCE_SIZES.find((option) => prepared?.id === `${UPLOAD_SOURCE_ID_PREFIX}${option.bytes}`)
      if (prepared && size) {
        setSource({ status: 'ready', size, path: prepared.destination, bytes: prepared.bytesDownloaded })
      }
    })
    void checkServer()

    return unsubscribe
  }, [checkServer, recordEvent, updateRow, upsertRows])

  // While a part upload runs, read its accepted parts once a second (progress events carry only bytes).
  const activePartIds = orderedIds.filter((id) => rows[id]?.uploadType === 'parts' && rows[id]?.state === 'UPLOADING')
  const activePartKey = activePartIds.join(',')
  useEffect(() => {
    if (activePartKey.length === 0) return
    const ids = activePartKey.split(',')
    const timer = setInterval(() => {
      for (const id of ids) {
        void getUpload(id)
          ?.refresh()
          .then((snapshot) => {
            if (snapshot) updateRow(id, (row) => ({ ...row, parts: snapshot.parts }))
          })
      }
    }, 1000)
    return () => clearInterval(timer)
  }, [activePartKey, updateRow])

  const prepareSource = useCallback(
    async (size: SourceSize) => {
      setSource({ status: 'preparing', size })
      setStatusMessage(`Downloading a ${size.label} source file…`)
      try {
        const task = createDownloadTask({
          id: `${UPLOAD_SOURCE_ID_PREFIX}${size.bytes}`,
          url: endpoint === 'local' ? `${LOCAL_SERVER}/fixture?bytes=${size.bytes}` : size.remoteUrl,
          destination: `${directories.caches}/upload-sources/source-${size.bytes}.bin`,
          metadata: { label: `Upload source (${size.label})` },
        }).start()
        const done = await task.completion
        setSource({ status: 'ready', size, path: done.location, bytes: done.bytesDownloaded })
        setStatusMessage(`Source file ready: ${size.label}`)
      } catch (err) {
        setSource({ status: 'failed', size, error: errorMessage(err) })
        setStatusMessage(`Could not prepare the source file: ${errorMessage(err)}`)
      }
    },
    [directories.caches, endpoint],
  )

  const startUpload = useCallback(
    (demo: UploadDemo, options: UploadDemoOptions): UploadRowState | undefined => {
      if (source.status !== 'ready' || !source.path) {
        setStatusMessage('Prepare a source file first')
        return undefined
      }
      const id = `upload-${demo}-${Date.now()}`
      const label = `${DEMO_LABELS[demo]}${demo === 'raw' ? ` ${options.rawMethod}` : ''}${demo === 'parts' ? ` ×${options.partCount}` : ''} · ${source.size.label}`
      try {
        const task = createUploadTask({
          id,
          source: source.path,
          ...demoRequest(demo, endpoint, options, id),
          isAllowedOverMetered: options.isAllowedOverMetered,
          isAllowedOverRoaming: options.isAllowedOverRoaming,
          metadata: { label, demo, endpoint, ...(demo === 'parts' ? { partCount: options.partCount } : {}) },
        }).start()
        const row = rowFromTask(task)
        upsertRows([task])
        setStatusMessage(`Started ${label}`)
        return row
      } catch (err) {
        setStatusMessage(`Error: ${errorMessage(err)}`)
        return undefined
      }
    },
    [endpoint, source, upsertRows],
  )

  const withTask = useCallback(
    async (id: string, verb: string, action: (task: UploadTask) => Promise<unknown>) => {
      const task = getUpload(id)
      if (!task) {
        setStatusMessage(`No tracked upload "${id}"; tap Get Existing Uploads`)
        return
      }
      try {
        await action(task)
        upsertRows([task])
        setStatusMessage(`${verb} ${rows[id]?.label ?? id}`)
      } catch (err) {
        setStatusMessage(`${verb} failed: ${errorMessage(err)}`)
      }
    },
    [rows, upsertRows],
  )

  const pauseUpload = useCallback((id: string) => withTask(id, 'Paused', (task) => task.pause()), [withTask])
  const resumeUpload = useCallback((id: string) => withTask(id, 'Resumed', (task) => task.resume()), [withTask])
  const stopUpload = useCallback((id: string) => withTask(id, 'Stopped', (task) => task.stop()), [withTask])

  const refreshUpload = useCallback(
    async (id: string) => {
      const task = getUpload(id)
      const snapshot = task ? await task.refresh() : undefined
      if (!snapshot) {
        setStatusMessage(`No persisted record for ${id}`)
        return
      }
      setRows((prev) => ({ ...prev, [id]: rowFromTask(snapshot, prev[id]) }))
      setStatusMessage(`Refreshed snapshot for ${rows[id]?.label ?? id}`)
    },
    [rows],
  )

  const acknowledgeUpload = useCallback(
    (id: string) => {
      completeUploadHandler(id)
      updateRow(id, (row) => ({ ...row, acknowledged: true }))
      setStatusMessage(`Called completeUploadHandler(${id})`)
    },
    [updateRow],
  )

  const pauseAll = useCallback(async () => {
    await pauseAllUploads()
    setStatusMessage('Paused all active uploads')
  }, [])

  const resumeAll = useCallback(async () => {
    await resumeAllUploads()
    setStatusMessage('Resumed all paused uploads')
  }, [])

  const stopAll = useCallback(async () => {
    await stopAllUploads()
    setStatusMessage('Stopped all active uploads')
  }, [])

  const reattachUploads = useCallback(async () => {
    const existing = await getExistingUploadTasks()
    upsertRows(existing)
    setStatusMessage(`Found ${existing.length} persisted upload(s)`)
    return existing.length
  }, [upsertRows])

  const value = useMemo<UploadsContextValue>(
    () => ({
      rows,
      orderedIds,
      endpoint,
      serverReachable,
      source,
      statusMessage,
      setEndpoint,
      checkServer,
      prepareSource,
      startUpload,
      pauseUpload,
      resumeUpload,
      stopUpload,
      refreshUpload,
      acknowledgeUpload,
      pauseAll,
      resumeAll,
      stopAll,
      reattachUploads,
    }),
    [
      rows,
      orderedIds,
      endpoint,
      serverReachable,
      source,
      statusMessage,
      checkServer,
      prepareSource,
      startUpload,
      pauseUpload,
      resumeUpload,
      stopUpload,
      refreshUpload,
      acknowledgeUpload,
      pauseAll,
      resumeAll,
      stopAll,
      reattachUploads,
    ],
  )

  return <UploadsContext.Provider value={value}>{children}</UploadsContext.Provider>
}

export function useUploads(): UploadsContextValue {
  const value = useContext(UploadsContext)
  if (!value) {
    throw new Error('useUploads must be used inside UploadsProvider')
  }
  return value
}
