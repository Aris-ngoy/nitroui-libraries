/** @jsxImportSource nitrowind */

import {
  completeHandler,
  createDownloadTask,
  type DownloadDirectories,
  type DownloadEvent,
  type DownloadOptions,
  type DownloadPriority,
  type DownloadState,
  type DownloadTask,
  getDirectories,
  getExistingDownloadTasks,
  onDownloadEvent,
  pauseAllDownloads,
  resumeAllDownloads,
  setConfig,
  stopAllDownloads,
  type TransferMetadata,
} from 'nitro-ui-background-downloader'
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react'

export interface SamplePreset {
  readonly id: string
  readonly label: string
  readonly description: string
  readonly filename: string
  readonly url: string
  readonly priority?: DownloadPriority
  readonly headers?: Record<string, string>
}

export const SAMPLE_PRESETS: readonly SamplePreset[] = [
  {
    id: 'sample-json',
    label: 'Small JSON (~430 B)',
    description: 'Fast smoke test for immediate completion and file output.',
    filename: 'sample-response.json',
    url: 'https://httpbin.org/json',
    priority: 'high',
  },
  {
    id: 'sample-1mb',
    label: '1 MB Test File',
    description: 'Medium payload for observing progress updates.',
    filename: 'sample-1mb.dat',
    url: 'https://proof.ovh.net/files/1Mb.dat',
    priority: 'normal',
  },
  {
    id: 'sample-10mb',
    label: '10 MB Pause / Resume',
    description: 'Larger stream ideal for testing mid-flight Pause and Resume.',
    filename: 'sample-10mb.dat',
    url: 'https://proof.ovh.net/files/10Mb.dat',
    priority: 'normal',
  },
  {
    id: 'sample-100mb',
    label: '100 MB Lock Screen Test',
    description: 'Long transfer for watching the Live Activity (iOS) or Live Update (Android) on the lock screen.',
    filename: 'sample-100mb.dat',
    url: 'https://proof.ovh.net/files/100Mb.dat',
    priority: 'normal',
  },
  {
    id: 'sample-404',
    label: 'HTTP 404 Error Test',
    description: 'Intentionally fails with HTTP 404 to test error callbacks.',
    filename: 'sample-404.bin',
    url: 'https://httpbin.org/status/404',
    priority: 'low',
  },
]

export interface TaskRowState {
  readonly id: string
  readonly label: string
  readonly url: string
  readonly destination: string
  readonly state: DownloadState
  readonly bytesDownloaded: number
  readonly bytesTotal: number
  readonly percent: number
  readonly httpStatus?: number
  readonly location?: string
  readonly error?: string
  readonly metadata?: TransferMetadata
  readonly isCustom: boolean
}

export interface DownloadLogEntry {
  readonly seq: number
  readonly timestamp: string
  readonly taskId: string
  readonly type: DownloadEvent['type']
  readonly summary: string
}

export interface DownloaderConfigState {
  readonly progressInterval: number
  readonly progressMinBytes: number
  readonly maxParallelDownloads: number
  readonly allowsCellularAccess: boolean
  readonly isDiscretionary: boolean
  readonly isLogsEnabled: boolean
  /** Live progress: a Live Activity on iOS, a promoted Live Update on Android 16 (API 36.1+). */
  readonly liveActivityEnabled: boolean
}

interface DownloadsContextValue {
  readonly rows: Record<string, TaskRowState>
  readonly orderedIds: readonly string[]
  readonly events: readonly DownloadLogEntry[]
  readonly directories: DownloadDirectories
  readonly config: DownloaderConfigState
  readonly statusMessage: string
  startPreset: (preset: SamplePreset) => TaskRowState | undefined
  startCustomDownload: (options: {
    id: string
    label: string
    url: string
    filename: string
    directory: 'documents' | 'caches'
    priority: DownloadPriority
    allowsCellularAccess: boolean
    headers?: Record<string, string>
    /** Per-task Live Activity override; `undefined` uses the global setting. */
    liveActivity?: boolean
  }) => TaskRowState | undefined
  pauseTask: (id: string) => Promise<void>
  resumeTask: (id: string) => Promise<void>
  stopTask: (id: string) => Promise<void>
  refreshTask: (id: string) => Promise<void>
  acknowledgeComplete: (id: string) => void
  pauseAllTasks: () => Promise<void>
  resumeAllTasks: () => Promise<void>
  stopAllTasks: () => Promise<void>
  reattachExisting: () => Promise<number>
  applyConfig: (next: DownloaderConfigState) => void
  clearEvents: () => void
}

const PRESET_BY_ID = new Map(SAMPLE_PRESETS.map((preset) => [preset.id, preset]))

const INITIAL_CONFIG: DownloaderConfigState = {
  progressInterval: 150,
  progressMinBytes: 0,
  maxParallelDownloads: 3,
  allowsCellularAccess: true,
  isDiscretionary: false,
  isLogsEnabled: false,
  liveActivityEnabled: true,
}

function applyNativeConfig(next: DownloaderConfigState): void {
  const { liveActivityEnabled, ...rest } = next
  // Android: visible transfer notifications with a progress bar and a Cancel button, shown on the
  // lock screen. A Live Update replaces them while it is promoted.
  setConfig({
    ...rest,
    showNotificationsEnabled: true,
    showCancelAction: true,
    liveActivity: { enabled: liveActivityEnabled, updateInterval: 1000 },
  })
}
const MAX_LOGS = 120

function formatTime(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  const ss = String(date.getSeconds()).padStart(2, '0')
  return `${hh}:${mm}:${ss}`
}

function summarizeEvent(event: DownloadEvent): string {
  switch (event.type) {
    case 'begin':
      return `HTTP ${event.statusCode} · expected ${event.expectedBytes >= 0 ? `${event.expectedBytes} B` : 'unknown size'}`
    case 'progress': {
      const pct = event.percent >= 0 ? `${Math.round(event.percent * 100)}%` : '…'
      return `${event.bytesDownloaded} / ${event.bytesTotal} B (${pct})`
    }
    case 'done':
      return `Saved ${event.bytesDownloaded} B → ${event.location}`
    case 'error':
      return `Error${event.errorCode !== undefined ? ` (${event.errorCode})` : ''}: ${event.error}`
    case 'stateChange':
      return `State → ${event.state}`
  }
}

function getLabelFromMetadata(metadata: TransferMetadata | undefined): string | undefined {
  return typeof metadata?.label === 'string' ? metadata.label : undefined
}

function toRowState(task: DownloadTask, isCustom: boolean): TaskRowState {
  const preset = PRESET_BY_ID.get(task.id)
  const percent = task.bytesTotal > 0 ? Math.min(1, Math.max(0, task.bytesDownloaded / task.bytesTotal)) : 0
  return {
    id: task.id,
    label: getLabelFromMetadata(task.metadata) ?? preset?.label ?? task.id,
    url: task.url,
    destination: task.destination,
    state: task.state,
    bytesDownloaded: task.bytesDownloaded,
    bytesTotal: task.bytesTotal,
    percent: task.state === 'DONE' ? 1 : percent,
    httpStatus: task.statusCode,
    location: task.state === 'DONE' ? task.destination : undefined,
    error: task.errorMessage,
    metadata: task.metadata,
    isCustom,
  }
}

const DownloadsContext = createContext<DownloadsContextValue | null>(null)

export function DownloadsProvider({ children }: { children: ReactNode }) {
  const [directories, setDirectories] = useState<DownloadDirectories>(() => getDirectories())
  const [config, setConfigState] = useState<DownloaderConfigState>(INITIAL_CONFIG)
  const [rows, setRows] = useState<Record<string, TaskRowState>>({})
  const [tasksById, setTasksById] = useState<Record<string, DownloadTask>>({})
  const [customIds, setCustomIds] = useState<string[]>([])
  const [events, setEvents] = useState<DownloadLogEntry[]>([])
  const [statusMessage, setStatusMessage] = useState('Ready to start background downloads')

  useEffect(() => {
    let seq = 0
    applyNativeConfig(INITIAL_CONFIG)
    setDirectories(getDirectories())

    const unsubscribe = onDownloadEvent((event) => {
      seq += 1
      const entry: DownloadLogEntry = {
        seq,
        timestamp: formatTime(new Date()),
        taskId: event.id,
        type: event.type,
        summary: summarizeEvent(event),
      }
      setEvents((prev) => [entry, ...prev].slice(0, MAX_LOGS))

      if (event.type === 'done') {
        completeHandler(event.id)
        setStatusMessage(`Completed ${PRESET_BY_ID.get(event.id)?.label ?? event.id}`)
      } else if (event.type === 'error') {
        setStatusMessage(`Failed ${PRESET_BY_ID.get(event.id)?.label ?? event.id}: ${event.error}`)
      }

      setRows((prev) => {
        const preset = PRESET_BY_ID.get(event.id)
        const existing: TaskRowState = prev[event.id] ?? {
          id: event.id,
          label: preset?.label ?? event.id,
          url: preset?.url ?? '',
          destination: '',
          state: 'DOWNLOADING',
          bytesDownloaded: 0,
          bytesTotal: -1,
          percent: 0,
          isCustom: !preset,
        }

        switch (event.type) {
          case 'begin':
            return {
              ...prev,
              [event.id]: {
                ...existing,
                state: 'DOWNLOADING',
                httpStatus: event.statusCode,
                bytesTotal: event.expectedBytes,
                error: undefined,
              },
            }
          case 'progress':
            return {
              ...prev,
              [event.id]: {
                ...existing,
                state: 'DOWNLOADING',
                bytesDownloaded: event.bytesDownloaded,
                bytesTotal: event.bytesTotal,
                percent: event.percent >= 0 ? event.percent : existing.percent,
              },
            }
          case 'done':
            return {
              ...prev,
              [event.id]: {
                ...existing,
                state: 'DONE',
                bytesDownloaded: event.bytesDownloaded,
                bytesTotal: event.bytesTotal,
                percent: 1,
                location: event.location,
                destination: event.location,
                error: undefined,
              },
            }
          case 'error':
            return {
              ...prev,
              [event.id]: {
                ...existing,
                // The notification's Cancel button stops the task, then reports `error` with
                // `errorCode` -1; the task stays STOPPED, as in the library.
                state: existing.state === 'STOPPED' ? 'STOPPED' : 'FAILED',
                error: event.error,
              },
            }
          case 'stateChange':
            return {
              ...prev,
              [event.id]: {
                ...existing,
                state: event.state,
              },
            }
        }
      })
    })

    void getExistingDownloadTasks().then((restored) => {
      if (restored.length === 0) return
      setStatusMessage(`Reattached ${restored.length} existing download(s)`)
      setTasksById((prev) => {
        const next = { ...prev }
        for (const task of restored) next[task.id] = task
        return next
      })
      setRows((prev) => {
        const next = { ...prev }
        for (const task of restored) {
          next[task.id] = toRowState(task, !PRESET_BY_ID.has(task.id))
        }
        return next
      })
      setCustomIds((prev) => {
        const next = new Set(prev)
        for (const task of restored) {
          if (!PRESET_BY_ID.has(task.id)) next.add(task.id)
        }
        return Array.from(next)
      })
    })

    return unsubscribe
  }, [])

  const startDownloadInternal = useCallback(
    (options: DownloadOptions, label: string, isCustom: boolean): TaskRowState | undefined => {
      try {
        const task = createDownloadTask({
          ...options,
          notificationTitle: label,
          metadata: { label },
        }).start()
        const row = toRowState(task, isCustom)
        setTasksById((prev) => ({ ...prev, [task.id]: task }))
        setRows((prev) => ({ ...prev, [task.id]: row }))
        if (isCustom) {
          setCustomIds((prev) => (prev.includes(task.id) ? prev : [task.id, ...prev]))
        }
        setStatusMessage(`Started ${label}`)
        return row
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        setStatusMessage(`Error: ${message}`)
        return undefined
      }
    },
    [],
  )

  const startPreset = useCallback(
    (preset: SamplePreset) => {
      return startDownloadInternal(
        {
          id: preset.id,
          url: preset.url,
          destination: `${directories.documents}/downloads/${preset.filename}`,
          priority: preset.priority,
          headers: preset.headers,
        },
        preset.label,
        false,
      )
    },
    [directories.documents, startDownloadInternal],
  )

  const startCustomDownload = useCallback(
    (input: {
      id: string
      label: string
      url: string
      filename: string
      directory: 'documents' | 'caches'
      priority: DownloadPriority
      allowsCellularAccess: boolean
      headers?: Record<string, string>
      liveActivity?: boolean
    }) => {
      const baseDir = input.directory === 'caches' ? directories.caches : directories.documents
      return startDownloadInternal(
        {
          id: input.id,
          url: input.url,
          destination: `${baseDir}/downloads/${input.filename}`,
          priority: input.priority,
          allowsCellularAccess: input.allowsCellularAccess,
          headers: input.headers,
          liveActivity: input.liveActivity,
        },
        input.label,
        true,
      )
    },
    [directories.caches, directories.documents, startDownloadInternal],
  )

  const pauseTask = useCallback(
    async (id: string) => {
      const task = tasksById[id]
      if (!task) return
      await task.pause()
      setStatusMessage(`Paused ${rows[id]?.label ?? id}`)
    },
    [rows, tasksById],
  )

  const resumeTask = useCallback(
    async (id: string) => {
      const task = tasksById[id]
      if (!task) return
      await task.resume()
      setStatusMessage(`Resumed ${rows[id]?.label ?? id}`)
    },
    [rows, tasksById],
  )

  const stopTask = useCallback(
    async (id: string) => {
      const task = tasksById[id]
      if (!task) return
      await task.stop()
      setStatusMessage(`Stopped ${rows[id]?.label ?? id}`)
    },
    [rows, tasksById],
  )

  const refreshTask = useCallback(
    async (id: string) => {
      const task = tasksById[id]
      if (!task) return
      await task.refresh()
      setRows((prev) => ({
        ...prev,
        [id]: toRowState(task, !PRESET_BY_ID.has(id)),
      }))
      setStatusMessage(`Refreshed snapshot for ${rows[id]?.label ?? id}`)
    },
    [rows, tasksById],
  )

  const acknowledgeComplete = useCallback((id: string) => {
    completeHandler(id)
    setStatusMessage(`Called completeHandler(${id})`)
  }, [])

  const pauseAllTasks = useCallback(async () => {
    await pauseAllDownloads()
    setStatusMessage('Paused all active downloads')
  }, [])

  const resumeAllTasks = useCallback(async () => {
    await resumeAllDownloads()
    setStatusMessage('Resumed all paused downloads')
  }, [])

  const stopAllTasks = useCallback(async () => {
    await stopAllDownloads()
    setStatusMessage('Stopped all active downloads')
  }, [])

  const reattachExisting = useCallback(async () => {
    const found = await getExistingDownloadTasks()
    if (found.length > 0) {
      setTasksById((prev) => {
        const next = { ...prev }
        for (const task of found) next[task.id] = task
        return next
      })
      setRows((prev) => {
        const next = { ...prev }
        for (const task of found) {
          next[task.id] = toRowState(task, !PRESET_BY_ID.has(task.id))
        }
        return next
      })
    }
    setStatusMessage(`Found ${found.length} persisted download(s)`)
    return found.length
  }, [])

  const applyConfig = useCallback((next: DownloaderConfigState) => {
    applyNativeConfig(next)
    setConfigState(next)
    setStatusMessage(
      `Updated config (${next.progressInterval}ms · min ${next.progressMinBytes}B · max ${next.maxParallelDownloads} · cellular ${next.allowsCellularAccess ? 'on' : 'off'} · live activity ${next.liveActivityEnabled ? 'on' : 'off'})`,
    )
  }, [])

  const clearEvents = useCallback(() => {
    setEvents([])
  }, [])

  const orderedIds = useMemo(() => {
    const presetIds = SAMPLE_PRESETS.map((preset) => preset.id)
    return [...customIds, ...presetIds]
  }, [customIds])

  const value = useMemo<DownloadsContextValue>(
    () => ({
      rows,
      orderedIds,
      events,
      directories,
      config,
      statusMessage,
      startPreset,
      startCustomDownload,
      pauseTask,
      resumeTask,
      stopTask,
      refreshTask,
      acknowledgeComplete,
      pauseAllTasks,
      resumeAllTasks,
      stopAllTasks,
      reattachExisting,
      applyConfig,
      clearEvents,
    }),
    [
      rows,
      orderedIds,
      events,
      directories,
      config,
      statusMessage,
      startPreset,
      startCustomDownload,
      pauseTask,
      resumeTask,
      stopTask,
      refreshTask,
      acknowledgeComplete,
      pauseAllTasks,
      resumeAllTasks,
      stopAllTasks,
      reattachExisting,
      applyConfig,
      clearEvents,
    ],
  )

  return <DownloadsContext.Provider value={value}>{children}</DownloadsContext.Provider>
}

export function useDownloads(): DownloadsContextValue {
  const value = useContext(DownloadsContext)
  if (!value) {
    throw new Error('useDownloads must be used inside DownloadsProvider')
  }
  return value
}
