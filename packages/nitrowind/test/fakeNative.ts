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
}

export interface FakeNativeOptions {
  version?: string
  reducedMotion?: boolean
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
  const listeners = new Set<(reducedMotion: boolean) => void>()
  const captureCalls: RecordedCaptureCall[] = []
  const finishCalls: DeferredCall<void>[] = []
  let cancels = 0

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
      captureCalls.push({ options: captureOptions, ...deferred })
      return deferred.promise
    },
    finishCover() {
      const deferred = createDeferred<void>()
      finishCalls.push(deferred)
      return deferred.promise
    },
    cancelCover() {
      cancels++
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
