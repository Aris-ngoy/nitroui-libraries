import type { CaptureCoverOptions, NitroWindNative } from '../src/types'
import { VERSION } from '../src/version'

export interface DeferredCall<T> {
  readonly promise: Promise<T>
  resolve(value: T): void
  reject(error: unknown): void
}

export interface RecordedCaptureCall extends DeferredCall<boolean> {
  readonly options: CaptureCoverOptions
}

export interface FakeNative extends NitroWindNative {
  setReducedMotion(next: boolean): void
  emitReducedMotion(next: boolean): void
  readonly captureCalls: RecordedCaptureCall[]
  readonly finishCalls: DeferredCall<void>[]
  readonly cancelCalls: () => number
  readonly listenerCount: () => number
  readonly isCoverActive: () => boolean
}

export interface FakeNativeOptions {
  version?: string
  reducedMotion?: boolean
  /** When true, `captureCover` returns synchronously (mirroring iOS). Defaults to false (async, mirroring Android). */
  syncCapture?: boolean
  /** Return value for synchronous `captureCover` when `syncCapture` is true. Defaults to true. */
  syncCaptureResult?: boolean
}

function createDeferred<T>(): DeferredCall<T> {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

/**
 * Test-only fake implementation of `NitroWindNative` (not exported by `nitrowind`).
 * Controls reduced motion and emits change events, records capture/finish calls with
 * test-controlled settling, and reports a configurable version.
 */
export function createFakeNative(options: FakeNativeOptions = {}): FakeNative {
  let reducedMotion = options.reducedMotion ?? false
  const syncCapture = options.syncCapture ?? false
  const syncCaptureResult = options.syncCaptureResult ?? true
  const listeners = new Set<(reducedMotion: boolean) => void>()
  const captureCalls: RecordedCaptureCall[] = []
  const finishCalls: DeferredCall<void>[] = []
  let cancels = 0
  let coverActive = false

  return {
    version: options.version ?? VERSION,
    getReducedMotion() {
      return reducedMotion
    },
    subscribeReducedMotion(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    captureCover(captureOptions) {
      const deferred = createDeferred<boolean>()
      const wrapped: RecordedCaptureCall = {
        options: captureOptions,
        promise: deferred.promise,
        resolve(value: boolean) {
          if (value) coverActive = true
          deferred.resolve(value)
        },
        reject(error: unknown) {
          deferred.reject(error)
        },
      }
      captureCalls.push(wrapped)
      if (syncCapture) {
        if (syncCaptureResult) coverActive = true
        deferred.resolve(syncCaptureResult)
        return syncCaptureResult
      }
      return deferred.promise
    },
    finishCover() {
      const deferred = createDeferred<void>()
      const wrapped: DeferredCall<void> = {
        promise: deferred.promise,
        resolve(value: void) {
          coverActive = false
          deferred.resolve(value)
        },
        reject(error: unknown) {
          deferred.reject(error)
        },
      }
      finishCalls.push(wrapped)
      return deferred.promise
    },
    cancelCover() {
      cancels++
      coverActive = false
    },
    isCoverActive() {
      return coverActive
    },
    setReducedMotion(next) {
      reducedMotion = next
    },
    emitReducedMotion(next) {
      reducedMotion = next
      for (const listener of [...listeners]) listener(next)
    },
    captureCalls,
    finishCalls,
    cancelCalls: () => cancels,
    listenerCount: () => listeners.size,
  }
}
