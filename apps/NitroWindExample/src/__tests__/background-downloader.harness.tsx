import type { DownloadErrorEvent } from 'nitro-ui-background-downloader'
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
      iosDataProtection: 'completeUntilFirstUserAuthentication',
    })

    const dirs = getDirectories()
    expect(dirs.documents.length).toBeGreaterThan(0)
    expect(dirs.caches.length).toBeGreaterThan(0)
    expect(dirs.temporary.length).toBeGreaterThan(0)
    expect(directories.caches).toBe(dirs.caches)
  })

  it('creates PENDING tasks, starts, pauses, reattaches persisted tasks, and stops cleanly', async () => {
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

      await task.stop()
      expect(task.state).toBe('STOPPED')
      expect(states).toContain('PAUSED')
      expect(states).toContain('STOPPED')
    } finally {
      unsubscribe()
      await stopAllDownloads()
    }
  })

  it('completes a download cleanly with an explicit iosDataProtection level', async () => {
    const dirs = getDirectories()
    const destination = `${dirs.caches}/protected/harness-dp.bin`

    try {
      const task = createDownloadTask({
        id: 'harness-dp-download',
        url: 'https://httpbin.org/bytes/128',
        destination,
        iosDataProtection: 'completeUnlessOpen',
      })

      task.start()
      const result = await task.completion

      expect(result.location).toBe(destination)
      expect(result.bytesDownloaded).toBe(128)
      expect(task.state).toBe('DONE')
    } finally {
      await stopAllDownloads()
    }
  }, 30_000)

  it('fails predictably when HTTP redirects exceed maxRedirects and succeeds within the limit', async () => {
    const dirs = getDirectories()

    try {
      const errorEvents: DownloadErrorEvent[] = []
      const failedStates: string[] = []
      const exceededTask = createDownloadTask({
        id: 'harness-redirect-exceed',
        url: 'https://httpbin.org/redirect/2',
        destination: `${dirs.caches}/harness-redirect-exceed.json`,
        maxRedirects: 1,
      })
        .error((event) => errorEvents.push(event))
        .stateChange((event) => failedStates.push(event.state))

      exceededTask.start()

      let caughtError: Error | undefined
      try {
        await exceededTask.completion
      } catch (err) {
        caughtError = err instanceof Error ? err : new Error(String(err))
      }

      expect(caughtError).toBeDefined()
      expect(caughtError?.message.toLowerCase()).toContain('redirect')
      expect(exceededTask.state).toBe('FAILED')
      expect(errorEvents.length).toBeGreaterThanOrEqual(1)
      expect(errorEvents[0]?.error.toLowerCase()).toContain('redirect')
      expect(failedStates).toContain('FAILED')

      const allowedTask = createDownloadTask({
        id: 'harness-redirect-ok',
        url: 'https://httpbin.org/redirect/2',
        destination: `${dirs.caches}/harness-redirect-ok.json`,
        maxRedirects: 2,
      })

      allowedTask.start()
      const completed = await allowedTask.completion
      expect(completed.bytesDownloaded).toBeGreaterThan(0)
      expect(allowedTask.state).toBe('DONE')
    } finally {
      await stopAllDownloads()
    }
  }, 30_000)
})
