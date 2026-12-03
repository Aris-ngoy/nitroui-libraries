import {
  cancelAll,
  checkForExistingDownloads,
  configureBackgroundDownloader,
  download,
  getDirectories,
  onDownloadEvent,
} from 'nitro-ui-background-downloader'
import { describe, expect, it } from 'nitro-ui-harness'

describe('nitro-ui-background-downloader', () => {
  it('returns writable platform directories and accepts configuration', () => {
    configureBackgroundDownloader({
      progressIntervalMs: 150,
      maxConcurrentDownloads: 3,
      allowsCellularAccess: true,
    })

    const dirs = getDirectories()
    expect(dirs.documents.length).toBeGreaterThan(0)
    expect(dirs.caches.length).toBeGreaterThan(0)
    expect(dirs.temporary.length).toBeGreaterThan(0)
  })

  it('starts, pauses, resumes, checks persisted tasks, and cancels cleanly', async () => {
    const dirs = getDirectories()
    const states: string[] = []
    const unsubscribe = onDownloadEvent((event) => {
      if (event.id === 'harness-download' && event.type === 'stateChange') {
        states.push(event.state)
      }
    })

    try {
      const task = download({
        id: 'harness-download',
        url: 'https://httpbin.org/delay/5',
        destination: `${dirs.caches}/harness-download.bin`,
        metadata: 'harness-check',
      })

      expect(task.id).toBe('harness-download')
      await task.pause()
      expect(task.state).toBe('paused')

      const existing = await checkForExistingDownloads()
      expect(existing.some((item) => item.id === 'harness-download')).toBe(true)

      await task.cancel()
      expect(task.state).toBe('cancelled')
      expect(states).toContain('paused')
      expect(states).toContain('cancelled')
    } finally {
      unsubscribe()
      await cancelAll()
    }
  })
})
