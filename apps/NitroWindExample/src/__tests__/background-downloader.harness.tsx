import type {
  DownloadErrorEvent,
  IosDataProtection,
  UploadErrorEvent,
  UploadEvent,
} from 'nitro-ui-background-downloader'
import {
  completeUploadHandler,
  createDownloadTask,
  createUploadTask,
  directories,
  getDirectories,
  getExistingDownloadTasks,
  getExistingUploadTasks,
  onDownloadEvent,
  onUploadEvent,
  setConfig,
  stopAllDownloads,
  stopAllUploads,
} from 'nitro-ui-background-downloader'
import { Platform } from 'nitro-ui-core'
import { describe, expect, it } from 'nitro-ui-harness'

/** Polls until `check` passes. On iOS, a native `stateChange` event can reach JS after the call's promise resolves. */
async function waitFor(check: () => boolean, timeoutMs = 3000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!check() && Date.now() < deadline) {
    await new Promise<void>((resolve) => setTimeout(() => resolve(), 25))
  }
}

describe('nitro-ui-background-downloader', () => {
  it('returns writable platform directories and accepts configuration', () => {
    setConfig({
      progressInterval: 150,
      progressMinBytes: 0,
      maxParallelDownloads: 3,
      allowsCellularAccess: true,
      iosDataProtection: 'completeUntilFirstUserAuthentication',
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
      await waitFor(() => task.state === 'PENDING' || task.state === 'DOWNLOADING')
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

  it('runs downloads with visible, grouped notifications and a cancel action', async () => {
    const dirs = getDirectories()

    try {
      // Every notification option at once: the native side must render, group and complete
      // without a crash, and degrade silently when POST_NOTIFICATIONS is missing.
      setConfig({
        showNotificationsEnabled: true,
        showCancelAction: true,
        showCompletionNotification: true,
        notificationTexts: { downloadProgress: 'Fetching {progress}%', downloadFinished: 'Saved' },
        notificationsGrouping: {
          enabled: true,
          mode: 'individual',
          texts: { groupText: (count) => (count === 1 ? '1 file' : `${count} files`) },
        },
      })

      const tasks = ['a', 'b'].map((suffix) =>
        createDownloadTask({
          id: `harness-notify-${suffix}`,
          url: 'https://httpbin.org/bytes/2048',
          destination: `${dirs.caches}/harness-notify-${suffix}.bin`,
          notificationTitle: `Harness file ${suffix}`,
          groupId: 'harness',
          groupName: 'Harness files',
        }).start(),
      )
      const results = await Promise.all(tasks.map((task) => task.completion))
      for (const result of results) {
        expect(result.bytesDownloaded).toBe(2048)
      }
      for (const task of tasks) {
        expect(task.state).toBe('DONE')
      }
    } finally {
      setConfig({
        showNotificationsEnabled: false,
        showCancelAction: false,
        showCompletionNotification: false,
        notificationsGrouping: { enabled: false },
      })
      await stopAllDownloads()
    }
  }, 30_000)
})

// Served by test-server/transfer-server.ts (app.json `harness.servers`; `adb reverse` on Android).
const TRANSFER_SERVER = 'http://127.0.0.1:8795'

function fixtureChecksum(bytes: number): number {
  let sum = 0
  for (let i = 0; i < bytes; i++) sum = (sum + (i % 251)) % 4294967296
  return sum
}

async function downloadFixture(name: string, bytes: number): Promise<string> {
  const destination = `${getDirectories().caches}/upload-fixtures/${name}`
  const task = createDownloadTask({
    id: `fixture-${name}`,
    url: `${TRANSFER_SERVER}/fixture?bytes=${bytes}`,
    destination,
  }).start()
  const done = await task.completion
  expect(done.bytesDownloaded).toBe(bytes)
  return done.location
}

describe('nitro-ui-background-downloader uploads', () => {
  it('uploads a raw file with POST, PUT, and PATCH and persists the completed response until acknowledged', async () => {
    try {
      setConfig({ headers: { Authorization: 'Bearer harness-global' } })
      const source = await downloadFixture('raw.bin', 256 * 1024)
      let beginCount = 0
      let progressCount = 0
      const states: string[] = []

      const task = createUploadTask({
        id: 'harness-upload-raw',
        url: `${TRANSFER_SERVER}/raw`,
        source: `file://${source}`,
        headers: { Authorization: null, 'X-Harness': 'raw' },
        mimeType: 'application/x-harness',
        metadata: { kind: 'raw-upload' },
      })
        .begin(() => {
          beginCount += 1
        })
        .progress(() => {
          progressCount += 1
        })
        .stateChange((event) => states.push(event.state))

      expect(task.state).toBe('PENDING')
      expect(task.source).toBe(source)
      task.start()
      const done = await task.completion

      expect(task.state).toBe('DONE')
      expect(done.responseCode).toBe(201)
      expect(done.bytesUploaded).toBe(256 * 1024)
      expect(done.responseHeaders.etag).toBe(`"${fixtureChecksum(256 * 1024)}"`)
      expect(done.responseHeaders['x-upload-echo']).toBe('raw')
      const echo = JSON.parse(done.responseBody)
      expect(echo).toEqual({
        method: 'POST',
        bytes: 256 * 1024,
        contentType: 'application/x-harness',
        custom: 'raw',
        authorization: null,
        checksum: fixtureChecksum(256 * 1024),
      })
      expect(beginCount).toBe(1)
      expect(progressCount).toBeGreaterThanOrEqual(1)
      expect(states).toContain('DONE')

      // Completed responses survive until acknowledged (reattachment).
      const existing = await getExistingUploadTasks()
      const reattached = existing.find((item) => item.id === 'harness-upload-raw')
      expect(reattached?.state).toBe('DONE')
      expect(reattached?.responseCode).toBe(201)
      expect(reattached?.responseHeaders?.etag).toBe(`"${fixtureChecksum(256 * 1024)}"`)
      expect(reattached?.metadata).toEqual({ kind: 'raw-upload' })
      expect(JSON.parse(reattached?.responseBody ?? '{}').bytes).toBe(256 * 1024)

      completeUploadHandler('harness-upload-raw')
      const afterAck = await getExistingUploadTasks()
      expect(afterAck.some((item) => item.id === 'harness-upload-raw')).toBe(false)

      for (const method of ['PUT', 'PATCH'] as const) {
        const other = createUploadTask({
          id: `harness-upload-${method}`,
          url: `${TRANSFER_SERVER}/raw`,
          source,
          method,
        }).start()
        const result = await other.completion
        const body = JSON.parse(result.responseBody)
        expect(body.method).toBe(method)
        expect(body.bytes).toBe(256 * 1024)
        expect(body.contentType).toBe('application/octet-stream')
        expect(body.authorization).toBe('Bearer harness-global')
        completeUploadHandler(other.id)
      }
    } finally {
      setConfig({ headers: {} })
      await stopAllUploads()
      await stopAllDownloads()
    }
  }, 60_000)

  it('uploads a multipart form with fieldName, mimeType, and string parameters', async () => {
    try {
      const source = await downloadFixture('report.pdf', 100_000)
      const events: UploadEvent[] = []
      const unsubscribe = onUploadEvent((event) => {
        if (event.id === 'harness-upload-multipart') events.push(event)
      })

      const task = createUploadTask({
        id: 'harness-upload-multipart',
        url: `${TRANSFER_SERVER}/multipart`,
        source,
        fieldName: 'document',
        mimeType: 'application/pdf',
        parameters: { title: 'Quarterly "report"', owner: 'harness' },
      }).start()
      expect(task.uploadType).toBe('multipart')

      const done = await task.completion
      unsubscribe()
      expect(done.responseCode).toBe(200)
      expect(done.bytesUploaded).toBeGreaterThan(100_000)
      expect(done.responseHeaders['x-upload-echo']).toBe('multipart')
      const echo = JSON.parse(done.responseBody)
      expect(echo.contentType.startsWith('multipart/form-data; boundary=')).toBe(true)
      expect(echo.fields).toEqual({ title: 'Quarterly "report"', owner: 'harness' })
      expect(echo.files).toEqual([
        {
          field: 'document',
          name: 'report.pdf',
          type: 'application/pdf',
          bytes: 100_000,
          checksum: fixtureChecksum(100_000),
        },
      ])
      expect(events.filter((event) => event.type === 'begin').length).toBe(1)
      expect(events.some((event) => event.type === 'done')).toBe(true)
      completeUploadHandler(task.id)
    } finally {
      await stopAllUploads()
      await stopAllDownloads()
    }
  }, 60_000)

  it('pauses, reattaches, resumes from byte 0, and stops uploads cleanly', async () => {
    try {
      const source = await downloadFixture('slow.bin', 1024 * 1024)
      const task = createUploadTask({
        id: 'harness-upload-pause',
        url: `${TRANSFER_SERVER}/slow?ms=1500`,
        source,
        metadata: { step: 'pause' },
      }).start()

      await task.pause()
      expect(task.state).toBe('PAUSED')
      const existing = await getExistingUploadTasks()
      const reattached = existing.find((item) => item.id === 'harness-upload-pause')
      expect(reattached?.state).toBe('PAUSED')
      expect(reattached?.metadata).toEqual({ step: 'pause' })

      await task.resume()
      const done = await task.completion
      expect(task.state).toBe('DONE')
      expect(JSON.parse(done.responseBody).bytes).toBe(1024 * 1024)
      completeUploadHandler(task.id)

      const stopped = createUploadTask({
        id: 'harness-upload-stop',
        url: `${TRANSFER_SERVER}/slow?ms=3000`,
        source,
        fieldName: 'file',
      }).start()
      await stopped.stop()
      expect(stopped.state).toBe('STOPPED')
      let stopError: Error | undefined
      try {
        await stopped.completion
      } catch (err) {
        stopError = err instanceof Error ? err : new Error(String(err))
      }
      expect(stopError?.message).toContain('stopped')
      const afterStop = await getExistingUploadTasks()
      expect(afterStop.some((item) => item.id === 'harness-upload-stop')).toBe(false)
    } finally {
      await stopAllUploads()
      await stopAllDownloads()
    }
  }, 60_000)

  it('fails with the HTTP status and response body when the server rejects the upload', async () => {
    try {
      const source = await downloadFixture('reject.bin', 4096)
      const errors: UploadErrorEvent[] = []
      const task = createUploadTask({
        id: 'harness-upload-422',
        url: `${TRANSFER_SERVER}/status/422`,
        source,
      })
        .error((event) => errors.push(event))
        .start()

      let caught: Error | undefined
      try {
        await task.completion
      } catch (err) {
        caught = err instanceof Error ? err : new Error(String(err))
      }
      expect(caught?.message).toContain('HTTP 422')
      expect(task.state).toBe('FAILED')
      expect(task.responseCode).toBe(422)
      expect(task.responseBody).toBe('status 422')
      expect(errors[0]?.errorCode).toBe(422)

      const existing = await getExistingUploadTasks()
      expect(existing.find((item) => item.id === 'harness-upload-422')?.responseCode).toBe(422)
      completeUploadHandler(task.id)
    } finally {
      await stopAllUploads()
      await stopAllDownloads()
    }
  }, 60_000)

  // A background URLSession on iOS waits for the host to become reachable instead of failing, so this
  // failure mode is Android-only; iOS failure handling is covered by the HTTP 422 test above.
  if (Platform.OS !== 'android') return

  it('fails without a response when the server cannot be reached, and can be acknowledged', async () => {
    try {
      const source = await downloadFixture('unreachable.bin', 4096)
      const task = createUploadTask({
        id: 'harness-upload-unreachable',
        // Nothing listens on port 9: the connection is refused.
        url: 'http://127.0.0.1:9/raw',
        source,
        fieldName: 'file',
      }).start()

      let caught: Error | undefined
      try {
        await task.completion
      } catch (err) {
        caught = err instanceof Error ? err : new Error(String(err))
      }
      expect(caught).toBeDefined()
      expect(task.state).toBe('FAILED')
      expect(task.responseCode).toBeUndefined()

      const existing = await getExistingUploadTasks()
      expect(existing.find((item) => item.id === 'harness-upload-unreachable')?.state).toBe('FAILED')
      completeUploadHandler(task.id)
      const afterAck = await getExistingUploadTasks()
      expect(afterAck.some((item) => item.id === 'harness-upload-unreachable')).toBe(false)
    } finally {
      await stopAllUploads()
      await stopAllDownloads()
    }
  }, 60_000)
})

/** Checksum of fixture bytes `[offset, offset + length)` (byte i = i % 251). */
function fixtureRangeChecksum(offset: number, length: number): number {
  let sum = 0
  for (let i = offset; i < offset + length; i++) sum = (sum + (i % 251)) % 4294967296
  return sum
}

interface PartLogEntry {
  hits: number
  method: string
  bytes: number
  checksum: number
}

async function partLog(upload: string): Promise<Record<string, PartLogEntry>> {
  const response = await fetch(`${TRANSFER_SERVER}/parts/${upload}`)
  return (await response.json()) as unknown as Record<string, PartLogEntry>
}

function partUrlsFor(upload: string, count: number, query: Record<number, string> = {}): string[] {
  return Array.from({ length: count }, (_, i) => `${TRANSFER_SERVER}/parts/${upload}/${i + 1}${query[i + 1] ?? ''}`)
}

describe('nitro-ui-background-downloader part uploads', () => {
  it('uploads ordered byte ranges to part URLs and returns every part with its lowercased headers', async () => {
    try {
      const size = 300_000
      const source = await downloadFixture('parts.bin', size)
      const upload = `even-${Date.now()}`
      const progress: number[] = []
      let beginCount = 0

      const task = createUploadTask({
        id: 'harness-parts',
        source,
        partUrls: partUrlsFor(upload, 3),
        metadata: { uploadId: upload },
      })
        .begin((event) => {
          beginCount += 1
          expect(event.expectedBytes).toBe(size)
        })
        .progress((event) => progress.push(event.bytesUploaded))
      expect(task.uploadType).toBe('parts')
      expect(task.method).toBe('PUT')
      task.start()
      const done = await task.completion

      expect(done.bytesUploaded).toBe(size)
      expect(done.bytesTotal).toBe(size)
      expect(beginCount).toBe(1)
      expect(progress.length).toBeGreaterThanOrEqual(1)
      expect(progress.every((bytes, i) => i === 0 || bytes >= (progress[i - 1] ?? 0))).toBe(true)
      expect(progress[progress.length - 1]).toBe(size)

      const expected = [1, 2, 3].map((partNumber) => ({
        partNumber,
        responseCode: 200,
        bytes: 100_000,
        etag: `"part-${partNumber}-${fixtureRangeChecksum((partNumber - 1) * 100_000, 100_000)}"`,
      }))
      const summarize = (parts: typeof done.parts) =>
        parts?.map((part) => ({
          partNumber: part.partNumber,
          responseCode: part.responseCode,
          bytes: part.bytes,
          etag: part.responseHeaders.etag,
        }))
      expect(summarize(done.parts)).toEqual(expected)
      expect(done.parts?.[1]?.responseHeaders['x-part-number']).toBe('2')
      expect(JSON.parse(done.parts?.[2]?.responseBody ?? '{}').part).toBe(3)
      // The top-level response is the last part's.
      expect(done.responseHeaders.etag).toBe(expected[2]?.etag)
      expect(summarize(task.parts)).toEqual(expected)

      const log = await partLog(upload)
      expect(Object.keys(log).sort()).toEqual(['1', '2', '3'])
      expect(Object.values(log).every((entry) => entry.hits === 1 && entry.method === 'PUT')).toBe(true)

      // Completed parts survive until acknowledged (reattachment).
      const reattached = (await getExistingUploadTasks()).find((item) => item.id === 'harness-parts')
      expect(reattached?.state).toBe('DONE')
      expect(reattached?.metadata).toEqual({ uploadId: upload })
      expect(summarize(reattached?.parts)).toEqual(expected)
      completeUploadHandler('harness-parts')
      expect((await getExistingUploadTasks()).some((item) => item.id === 'harness-parts')).toBe(false)

      // An explicit partSize leaves a shorter last part; an explicit method applies to every part.
      const uneven = `uneven-${Date.now()}`
      const other = createUploadTask({
        id: 'harness-parts-uneven',
        source,
        method: 'POST',
        partUrls: partUrlsFor(uneven, 4),
        partSize: 80_000,
      }).start()
      const unevenDone = await other.completion
      expect(unevenDone.parts?.map((part) => part.bytes)).toEqual([80_000, 80_000, 80_000, 60_000])
      const unevenLog = await partLog(uneven)
      expect(unevenLog['4']).toEqual({
        hits: 1,
        method: 'POST',
        bytes: 60_000,
        checksum: fixtureRangeChecksum(240_000, 60_000),
      })
      completeUploadHandler(other.id)
    } finally {
      await stopAllUploads()
      await stopAllDownloads()
    }
  }, 60_000)

  it('rejects parts that do not cover the file exactly before starting', async () => {
    try {
      const source = await downloadFixture('parts-coverage.bin', 4096)
      const tooSmall = createUploadTask({
        id: 'harness-parts-coverage',
        source,
        partUrls: partUrlsFor(`coverage-${Date.now()}`, 2),
        partSize: 1000,
      })
      expect(() => tooSmall.start()).toThrow('do not cover the file')
      expect(tooSmall.state).toBe('PENDING')

      const tooMany = createUploadTask({
        id: 'harness-parts-coverage-2',
        source,
        partUrls: partUrlsFor(`coverage-${Date.now()}`, 3),
        partSize: 4096,
      })
      expect(() => tooMany.start()).toThrow('do not cover the file')
      expect((await getExistingUploadTasks()).some((item) => item.id.startsWith('harness-parts-coverage'))).toBe(false)
    } finally {
      await stopAllUploads()
      await stopAllDownloads()
    }
  }, 30_000)

  it('pauses only the part in flight, and resume and reattachment skip accepted parts', async () => {
    try {
      const size = 300_000
      const source = await downloadFixture('parts-pause.bin', size)
      const upload = `pause-${Date.now()}`
      // Part 2 waits before the server reads it, so it is still in flight when the test pauses.
      const task = createUploadTask({
        id: 'harness-parts-pause',
        source,
        partUrls: partUrlsFor(upload, 3, { 2: '?ms=4000' }),
      }).start()

      let accepted = 0
      const deadline = Date.now() + 15_000
      while (accepted < 1 && Date.now() < deadline) {
        accepted = (await task.refresh())?.parts?.length ?? 0
        await new Promise<void>((resolve) => setTimeout(() => resolve(), 50))
      }
      expect(accepted).toBe(1)

      await task.pause()
      expect(task.state).toBe('PAUSED')
      const reattached = (await getExistingUploadTasks()).find((item) => item.id === 'harness-parts-pause')
      expect(reattached).toBe(task)
      expect(reattached?.state).toBe('PAUSED')
      expect(reattached?.parts?.map((part) => part.partNumber)).toEqual([1])
      expect(reattached?.bytesUploaded).toBe(100_000)

      await task.resume()
      const done = await task.completion
      expect(done.parts?.map((part) => part.partNumber)).toEqual([1, 2, 3])
      expect(done.parts?.[0]?.responseHeaders.etag).toBe(`"part-1-${fixtureRangeChecksum(0, 100_000)}"`)
      const log = await partLog(upload)
      // Part 1 was accepted before the pause and never sent again.
      expect(log['1']?.hits).toBe(1)
      expect(log['3']?.hits).toBe(1)
      expect(log['2']?.checksum).toBe(fixtureRangeChecksum(100_000, 100_000))
      completeUploadHandler(task.id)
    } finally {
      await stopAllUploads()
      await stopAllDownloads()
    }
  }, 60_000)

  it('fails on a rejected part, keeps the accepted parts, and stops cleanly', async () => {
    try {
      const source = await downloadFixture('parts-reject.bin', 8192)
      const upload = `reject-${Date.now()}`
      const errors: UploadErrorEvent[] = []
      const task = createUploadTask({
        id: 'harness-parts-reject',
        source,
        partUrls: [`${TRANSFER_SERVER}/parts/${upload}/1`, `${TRANSFER_SERVER}/status/403`],
      })
        .error((event) => errors.push(event))
        .start()

      let caught: Error | undefined
      try {
        await task.completion
      } catch (err) {
        caught = err instanceof Error ? err : new Error(String(err))
      }
      expect(caught?.message).toContain('HTTP 403')
      expect(caught?.message).toContain('part 2')
      expect(task.state).toBe('FAILED')
      expect(errors[0]?.errorCode).toBe(403)
      expect(errors[0]?.responseBody).toBe('status 403')
      const snapshot = await task.refresh()
      expect(snapshot?.parts?.map((part) => part.partNumber)).toEqual([1])

      // Stopping removes the record and its parts.
      await task.stop()
      expect(task.state).toBe('STOPPED')
      expect((await getExistingUploadTasks()).some((item) => item.id === 'harness-parts-reject')).toBe(false)

      // Stopping a part upload mid-part ends it STOPPED and leaves nothing to reattach.
      const stopped = createUploadTask({
        id: 'harness-parts-stop',
        source,
        partUrls: partUrlsFor(`stop-${Date.now()}`, 2, { 1: '?ms=3000' }),
      }).start()
      await stopped.stop()
      expect(stopped.state).toBe('STOPPED')
      await expect(stopped.completion).rejects.toThrow('stopped')
      expect((await getExistingUploadTasks()).some((item) => item.id === 'harness-parts-stop')).toBe(false)
    } finally {
      await stopAllUploads()
      await stopAllDownloads()
    }
  }, 60_000)
})

describe('nitro-ui-background-downloader downloads against the transfer server', () => {
  it('fails with the HTTP status when the server answers a download with an error', async () => {
    try {
      const errors: DownloadErrorEvent[] = []
      const states: string[] = []
      const task = createDownloadTask({
        id: 'harness-download-404',
        url: `${TRANSFER_SERVER}/status/404`,
        destination: `${getDirectories().caches}/harness-download-404.bin`,
      })
        .error((event) => errors.push(event))
        .stateChange((event) => states.push(event.state))
        .start()

      await expect(task.completion).rejects.toThrow('HTTP 404')
      expect(task.state).toBe('FAILED')
      expect(errors.length).toBe(1)
      expect(errors[0]?.error).toContain('HTTP 404')
      expect(states).toContain('FAILED')

      const persisted = (await getExistingDownloadTasks()).find((item) => item.id === 'harness-download-404')
      expect(persisted?.state).toBe('FAILED')
    } finally {
      await stopAllDownloads()
    }
  }, 30_000)

  it('writes every iosDataProtection level to disk in full, readable by a later upload', async () => {
    const bytes = 64 * 1024
    const levels: IosDataProtection[] = [
      'complete',
      'completeUnlessOpen',
      'completeUntilFirstUserAuthentication',
      'none',
    ]
    try {
      for (const level of levels) {
        const destination = `${getDirectories().caches}/protected/${level}.bin`
        const download = createDownloadTask({
          id: `harness-dp-${level}`,
          url: `${TRANSFER_SERVER}/fixture?bytes=${bytes}`,
          destination,
          iosDataProtection: level,
        }).start()
        const saved = await download.completion
        expect(saved.location).toBe(destination)
        expect(saved.bytesDownloaded).toBe(bytes)

        // Uploading the file back proves it was written in full and can be read with this protection level
        // (the simulator is unlocked): the server echoes the size and checksum of what it received.
        const upload = createUploadTask({
          id: `harness-dp-check-${level}`,
          url: `${TRANSFER_SERVER}/raw`,
          source: saved.location,
        }).start()
        const echoed = await upload.completion
        const echo = JSON.parse(echoed.responseBody)
        expect(echo.bytes).toBe(bytes)
        expect(echo.checksum).toBe(fixtureChecksum(bytes))
        completeUploadHandler(upload.id)
      }
    } finally {
      await stopAllUploads()
      await stopAllDownloads()
    }
  }, 60_000)

  it('sends sanitized download and upload logs to logCallback', async () => {
    const lines: string[] = []
    const secret = 'harness-secret-token'
    try {
      setConfig({
        isLogsEnabled: true,
        logCallback: (tag, message, ...args) => lines.push(`${tag} ${message} ${JSON.stringify(args)}`),
      })
      const download = createDownloadTask({
        id: 'harness-logs-download',
        url: `${TRANSFER_SERVER}/fixture?bytes=2048&token=${secret}`,
        destination: `${getDirectories().caches}/harness-logs.bin`,
        headers: { Authorization: `Bearer ${secret}` },
      }).start()
      const saved = await download.completion

      const upload = createUploadTask({
        id: 'harness-logs-upload',
        url: `${TRANSFER_SERVER}/raw?signature=${secret}`,
        source: saved.location,
        headers: { Authorization: `Bearer ${secret}` },
      }).start()
      await upload.completion
      completeUploadHandler(upload.id)

      const log = lines.join('\n')
      expect(log).toContain('Starting download task')
      expect(log).toContain('Starting upload task')
      expect(log).toContain('[REDACTED]')
      expect(log.includes(secret)).toBe(false)
    } finally {
      setConfig({ isLogsEnabled: false, logCallback: undefined })
      await stopAllUploads()
      await stopAllDownloads()
    }
  }, 30_000)
})
