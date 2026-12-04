import { describe, expect, it } from 'bun:test'
import { createBackgroundDownloader, type NativeBackgroundDownloaderBridge } from '../src/downloader'
import { formatNotificationTemplate, PLURALIZATION_RANGE } from '../src/notifications'
import type {
  DownloadErrorEvent,
  DownloadStateChangeEvent,
  NativeDownloaderConfig,
  NativeDownloadRequest,
  NativeDownloadTaskSnapshot,
} from '../src/specs/BackgroundDownloader.nitro'
import type { DownloadEvent } from '../src/types'

/** Bridge fake that records configs and requests, and lets a test emit error and state events. */
class FakeNotificationBridge implements NativeBackgroundDownloaderBridge {
  readonly configs: NativeDownloaderConfig[] = []
  readonly requests: NativeDownloadRequest[] = []
  private readonly errorListeners = new Set<(event: DownloadErrorEvent) => void>()
  private readonly stateListeners = new Set<(event: DownloadStateChangeEvent) => void>()

  setConfig(config: NativeDownloaderConfig): void {
    this.configs.push(config)
  }
  getDirectories() {
    return { documents: '/docs', caches: '/caches', temporary: '/tmp' }
  }
  startDownload(request: NativeDownloadRequest): NativeDownloadTaskSnapshot {
    this.requests.push(request)
    return {
      id: request.id,
      url: request.url,
      destination: request.destination,
      state: 'DOWNLOADING',
      bytesDownloaded: 0,
      bytesTotal: -1,
    }
  }
  async pauseDownload(): Promise<void> {}
  async resumeDownload(): Promise<void> {}
  async stopDownload(): Promise<void> {}
  async getDownload(): Promise<NativeDownloadTaskSnapshot | undefined> {
    return undefined
  }
  async getExistingDownloadTasks(): Promise<NativeDownloadTaskSnapshot[]> {
    return []
  }
  completeHandler(): void {}
  addOnBeginListener() {
    return { remove: () => undefined }
  }
  addOnProgressListener() {
    return { remove: () => undefined }
  }
  addOnCompleteListener() {
    return { remove: () => undefined }
  }
  addOnErrorListener(listener: (event: DownloadErrorEvent) => void) {
    this.errorListeners.add(listener)
    return { remove: () => void this.errorListeners.delete(listener) }
  }
  addOnStateChangeListener(listener: (event: DownloadStateChangeEvent) => void) {
    this.stateListeners.add(listener)
    return { remove: () => void this.stateListeners.delete(listener) }
  }
  emitError(event: DownloadErrorEvent): void {
    for (const listener of this.errorListeners) listener(event)
  }
  emitStateChange(event: DownloadStateChangeEvent): void {
    for (const listener of this.stateListeners) listener(event)
  }
  get lastConfig(): NativeDownloaderConfig | undefined {
    return this.configs.at(-1)
  }
}

function setup() {
  const native = new FakeNotificationBridge()
  const manager = createBackgroundDownloader(() => native)
  return { native, manager }
}

describe('Android notification config', () => {
  it('leaves every notification flag off unless set, so native keeps its false defaults', () => {
    const { native, manager } = setup()
    manager.setConfig({ progressInterval: 100 })

    expect(native.lastConfig).toEqual({ progressInterval: 100 })
    expect(native.lastConfig?.showNotificationsEnabled).toBeUndefined()
    expect(native.lastConfig?.showCancelAction).toBeUndefined()
    expect(native.lastConfig?.showCompletionNotification).toBeUndefined()
    expect(native.lastConfig?.notificationTexts).toBeUndefined()
    expect(native.lastConfig?.notificationsGrouping).toBeUndefined()
  })

  it('forwards the notification flags exactly as configured', () => {
    const { native, manager } = setup()
    manager.setConfig({ showNotificationsEnabled: true, showCancelAction: true, showCompletionNotification: false })

    expect(native.lastConfig).toEqual({
      showNotificationsEnabled: true,
      showCancelAction: true,
      showCompletionNotification: false,
    })
  })

  it('merges notification texts over the defaults and keeps earlier overrides', () => {
    const { native, manager } = setup()
    manager.setConfig({ notificationTexts: { downloadProgress: 'Fetching {progress}%' } })

    expect(native.lastConfig?.notificationTexts).toEqual({
      downloadStarting: 'Starting download…',
      downloadProgress: 'Fetching {progress}%',
      downloadPaused: 'Download paused',
      downloadFinished: 'Download complete',
      downloadCancel: 'Cancel',
    })

    manager.setConfig({ notificationTexts: { downloadTitle: 'Offline maps', downloadCancel: 'Stop' } })
    expect(native.lastConfig?.notificationTexts).toEqual({
      downloadTitle: 'Offline maps',
      downloadStarting: 'Starting download…',
      downloadProgress: 'Fetching {progress}%',
      downloadPaused: 'Download paused',
      downloadFinished: 'Download complete',
      downloadCancel: 'Stop',
    })

    // An explicit `undefined` restores the default.
    manager.setConfig({ notificationTexts: { downloadProgress: undefined, downloadTitle: undefined } })
    expect(native.lastConfig?.notificationTexts?.downloadProgress).toBe('Downloading… {progress}%')
    expect(native.lastConfig?.notificationTexts?.downloadTitle).toBeUndefined()
  })

  it('rejects non-string notification texts without forwarding anything', () => {
    const { native, manager } = setup()
    expect(() =>
      manager.setConfig({ notificationTexts: { downloadPaused: 42 as unknown as string } }),
    ).toThrow('notificationTexts.downloadPaused must be a string')
    expect(native.configs).toHaveLength(0)
  })

  it('sends per-task notification title and group, trimmed, with blanks dropped', () => {
    const { native, manager } = setup()
    manager
      .createDownloadTask({
        id: 'ep-1',
        url: 'https://example.com/ep-1.mp4',
        destination: '/docs/ep-1.mp4',
        notificationTitle: '  Episode 1  ',
        groupId: 'season-2',
        groupName: 'Season 2',
      })
      .start()
    manager
      .createDownloadTask({
        id: 'ep-2',
        url: 'https://example.com/ep-2.mp4',
        destination: '/docs/ep-2.mp4',
        notificationTitle: '   ',
      })
      .start()

    expect(native.requests[0]).toMatchObject({
      notificationTitle: 'Episode 1',
      groupId: 'season-2',
      groupName: 'Season 2',
    })
    expect(native.requests[1]?.notificationTitle).toBeUndefined()
    expect(native.requests[1]?.groupId).toBeUndefined()
  })
})

describe('Android notification text formatting', () => {
  it('replaces every {progress} and {count} placeholder', () => {
    expect(formatNotificationTemplate('Downloading… {progress}%', { progress: 42 })).toBe('Downloading… 42%')
    expect(formatNotificationTemplate('{progress}% ({progress}%)', { progress: 7.6 })).toBe('8% (8%)')
    expect(formatNotificationTemplate('{count} files', { count: 3 })).toBe('3 files')
    expect(formatNotificationTemplate('{count} of {count}', { count: 2 })).toBe('2 of 2')
    expect(formatNotificationTemplate('No placeholders', { progress: 1, count: 1 })).toBe('No placeholders')
    expect(formatNotificationTemplate('{progress}% · {count}', {})).toBe('{progress}% · {count}')
  })

  it('passes {progress} templates through to native unformatted', () => {
    const { native, manager } = setup()
    manager.setConfig({ notificationTexts: { downloadProgress: '{progress}% done' } })
    expect(native.lastConfig?.notificationTexts?.downloadProgress).toBe('{progress}% done')
  })
})

describe('Android notification grouping', () => {
  it('fills grouping defaults when only enabled is set', () => {
    const { native, manager } = setup()
    manager.setConfig({ notificationsGrouping: { enabled: true } })

    expect(native.lastConfig?.notificationsGrouping).toEqual({
      enabled: true,
      mode: 'individual',
      texts: {
        groupTitle: { template: 'Transfers' },
        groupText: { template: '{count} in progress' },
      },
    })
  })

  it('sends {count} string templates for native to format', () => {
    const { native, manager } = setup()
    manager.setConfig({
      notificationsGrouping: {
        enabled: true,
        mode: 'summaryOnly',
        texts: { groupTitle: 'Downloads', groupText: '{count} files downloading' },
      },
    })

    expect(native.lastConfig?.notificationsGrouping).toEqual({
      enabled: true,
      mode: 'summaryOnly',
      texts: {
        groupTitle: { template: 'Downloads' },
        groupText: { template: '{count} files downloading' },
      },
    })
  })

  it('evaluates pluralization callbacks in JS for a bounded range of counts', () => {
    const { native, manager } = setup()
    const calls: number[] = []
    manager.setConfig({
      notificationsGrouping: {
        enabled: true,
        texts: {
          groupText: (count) => {
            calls.push(count)
            return count === 1 ? 'One file downloading' : `${count} files downloading`
          },
        },
      },
    })

    const groupText = native.lastConfig?.notificationsGrouping?.texts?.groupText
    expect(groupText?.template).toBeUndefined()
    expect(groupText?.values).toHaveLength(PLURALIZATION_RANGE)
    expect(groupText?.values?.[0]).toBe('0 files downloading')
    expect(groupText?.values?.[1]).toBe('One file downloading')
    expect(groupText?.values?.[5]).toBe('5 files downloading')
    expect(groupText?.values?.[PLURALIZATION_RANGE - 1]).toBe(`${PLURALIZATION_RANGE - 1} files downloading`)
    expect(calls).toHaveLength(PLURALIZATION_RANGE)

    // The callback ran once, during setConfig; the default title stayed a template.
    expect(native.lastConfig?.notificationsGrouping?.texts?.groupTitle).toEqual({ template: 'Transfers' })
  })

  it('resolves Slavic-style plural forms that depend on count % 10 and count % 100', () => {
    const { native, manager } = setup()
    const russianFiles = (count: number): string => {
      const mod10 = count % 10
      const mod100 = count % 100
      if (mod10 === 1 && mod100 !== 11) return `${count} файл`
      if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${count} файла`
      return `${count} файлов`
    }
    manager.setConfig({ notificationsGrouping: { enabled: true, texts: { groupTitle: russianFiles } } })

    const values = native.lastConfig?.notificationsGrouping?.texts?.groupTitle?.values ?? []
    expect(values[1]).toBe('1 файл')
    expect(values[3]).toBe('3 файла')
    expect(values[11]).toBe('11 файлов')
    expect(values[21]).toBe('21 файл')
    expect(values[112]).toBe('112 файлов')
    expect(values[122]).toBe('122 файла')
  })

  it('formats {count} placeholders returned by a pluralization callback', () => {
    const { native, manager } = setup()
    manager.setConfig({
      notificationsGrouping: {
        enabled: true,
        texts: { groupText: (count) => (count === 1 ? 'One upload' : '{count} uploads') },
      },
    })
    const values = native.lastConfig?.notificationsGrouping?.texts?.groupText?.values ?? []
    expect(values[1]).toBe('One upload')
    expect(values[4]).toBe('4 uploads')
  })

  it('keeps earlier grouping settings when later calls change one field', () => {
    const { native, manager } = setup()
    manager.setConfig({ notificationsGrouping: { enabled: true, mode: 'summaryOnly', texts: { groupTitle: 'Media' } } })
    manager.setConfig({ notificationsGrouping: { texts: { groupText: '{count} left' } } })

    expect(native.lastConfig?.notificationsGrouping).toEqual({
      enabled: true,
      mode: 'summaryOnly',
      texts: { groupTitle: { template: 'Media' }, groupText: { template: '{count} left' } },
    })
  })

  it('rejects invalid modes and callbacks that do not return strings, leaving config untouched', () => {
    const { native, manager } = setup()
    expect(() =>
      manager.setConfig({
        notificationsGrouping: { enabled: true, mode: 'stacked' as unknown as 'individual' },
      }),
    ).toThrow("notificationsGrouping.mode must be 'individual' or 'summaryOnly'")
    expect(() =>
      manager.setConfig({
        showNotificationsEnabled: true,
        notificationsGrouping: { enabled: true, texts: { groupText: () => 3 as unknown as string } },
      }),
    ).toThrow('notificationsGrouping.texts.groupText(0) must be a string')
    expect(native.configs).toHaveLength(0)

    manager.setConfig({ notificationsGrouping: { enabled: true } })
    expect(native.lastConfig?.notificationsGrouping?.mode).toBe('individual')
  })
})

describe('Notification cancel action', () => {
  it('surfaces a notification cancel as error code -1 and leaves the task STOPPED', async () => {
    for (const order of ['stateFirst', 'errorFirst'] as const) {
      const { native, manager } = setup()
      const events: DownloadEvent[] = []
      const errors: DownloadErrorEvent[] = []
      const unsubscribe = manager.onDownloadEvent((event) => events.push(event))
      const task = manager
        .createDownloadTask({ id: `cancel-${order}`, url: 'https://example.com/a.bin', destination: '/docs/a.bin' })
        .error((event) => errors.push(event))
        .start()

      const cancelError: DownloadErrorEvent = {
        id: task.id,
        error: 'Download stopped from its notification',
        errorCode: -1,
      }
      if (order === 'stateFirst') {
        native.emitStateChange({ id: task.id, state: 'STOPPED' })
        native.emitError(cancelError)
      } else {
        native.emitError(cancelError)
        native.emitStateChange({ id: task.id, state: 'STOPPED' })
      }

      expect(task.state).toBe('STOPPED')
      expect(errors).toEqual([cancelError])
      expect(events.some((event) => event.type === 'error' && event.errorCode === -1)).toBe(true)
      await expect(task.completion).rejects.toThrow()
      unsubscribe()
    }
  })
})
