import {
  createDownloadTask,
  directories,
  getDirectories,
  getExistingDownloadTasks,
  onDownloadEvent,
  setConfig,
  stopAllDownloads,
} from 'nitro-ui-background-downloader'
import { describe, expect, it } from 'nitro-ui-harness'

describe('nitro-ui-background-downloader', () => {
  it('returns writable platform directories and accepts configuration', () => {
    setConfig({
      progressInterval: 150,
      progressMinBytes: 0,
      maxParallelDownloads: 3,
      allowsCellularAccess: true,
      showNotificationsEnabled: false,
    })

    const dirs = getDirectories()
    expect(dirs.documents.length).toBeGreaterThan(0)
    expect(dirs.caches.length).toBeGreaterThan(0)
    expect(dirs.temporary.length).toBeGreaterThan(0)
    expect(directories.caches).toBe(dirs.caches)
  })

  it('completes a background download through the native harness with single-fire begin and persisted metadata', async () => {
    const dirs = getDirectories()
    let beginCount = 0
    let progressCount = 0

    try {
      const task = createDownloadTask({
        id: 'harness-complete',
        url: 'https://httpbin.org/json',
        destination: `file://${dirs.caches}/harness-complete.json`,
        metadata: { kind: 'completion-check' },
        isAllowedOverMetered: true,
        isAllowedOverRoaming: true,
      })
        .begin(() => {
          beginCount += 1
        })
        .progress(() => {
          progressCount += 1
        })
        .start()

      const done = await task.completion
      expect(task.state).toBe('DONE')
      expect(done.location).toBe(`${dirs.caches}/harness-complete.json`)
      expect(done.bytesDownloaded).toBeGreaterThan(0)
      expect(beginCount).toBe(1)
      expect(progressCount).toBeGreaterThanOrEqual(1)

      const existing = await getExistingDownloadTasks()
      const reattached = existing.find((item) => item.id === 'harness-complete')
      expect(reattached).toBeDefined()
      expect(reattached?.state).toBe('DONE')
      expect(reattached?.metadata).toEqual({ kind: 'completion-check' })
    } finally {
      await stopAllDownloads()
    }
  }, 30_000)

  it('creates PENDING tasks, starts, pauses, reattaches persisted tasks, resumes, and stops cleanly', async () => {
    const dirs = getDirectories()
    const states: string[] = []
    const unsubscribe = onDownloadEvent((event) => {
      if (event.id === 'harness-download' && event.type === 'stateChange') {
        states.push(event.state)
      }
    })

    try {
      const task = createDownloadTask({
        id: 'harness-download',
        url: 'https://httpbin.org/delay/5',
        destination: `file://${dirs.caches}/harness-download.bin`,
        metadata: { source: 'harness-check' },
        isAllowedOverMetered: true,
        isAllowedOverRoaming: true,
      })

      expect(task.id).toBe('harness-download')
      expect(task.state).toBe('PENDING')
      expect(task.destination).toBe(`${dirs.caches}/harness-download.bin`)

      task.start()
      await task.pause()
      expect(task.state).toBe('PAUSED')

      const existing = await getExistingDownloadTasks()
      const reattached = existing.find((item) => item.id === 'harness-download')
      expect(reattached).toBeDefined()
      expect(reattached?.metadata).toEqual({ source: 'harness-check' })

      await task.resume()
      expect(task.state === 'PENDING' || task.state === 'DOWNLOADING').toBe(true)

      await task.stop()
      expect(task.state).toBe('STOPPED')
      expect(states).toContain('PAUSED')
      expect(states).toContain('STOPPED')
    } finally {
      unsubscribe()
      await stopAllDownloads()
    }
  }, 30_000)
})
