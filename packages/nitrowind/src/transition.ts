import type { NitroWindStore } from './store'
import type {
  CaptureCoverOptions,
  NitroWindEnvironment,
  SetThemeOptions,
  ThemeDefinition,
  ThemePreference,
  ThemeTransition,
  ThemeTransitionConfig,
  ThemeTransitionOrigin,
  ThemeTransitionOriginView,
  ThemeTransitionPoint,
  Unsubscribe,
} from './types'

const DEFAULT_DURATION_MS = 400
const DEFAULT_TIMEOUT_MS = 1000

function resolveOrigin(origin: ThemeTransitionOrigin | undefined): ThemeTransitionPoint | undefined {
  if (origin === undefined) return undefined
  if (typeof (origin as ThemeTransitionOriginView).getFrameInWindow === 'function') {
    try {
      const frame = (origin as ThemeTransitionOriginView).getFrameInWindow()
      if (
        Number.isFinite(frame.x) &&
        Number.isFinite(frame.y) &&
        Number.isFinite(frame.width) &&
        Number.isFinite(frame.height)
      ) {
        return { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 }
      }
    } catch {
      return undefined
    }
    return undefined
  }
  const point = origin as ThemeTransitionPoint
  if (Number.isFinite(point.x) && Number.isFinite(point.y)) {
    return { x: point.x, y: point.y }
  }
  return undefined
}

function defaultScheduleFrame(callback: () => void): Unsubscribe {
  const g = globalThis as {
    requestAnimationFrame?: (cb: () => void) => number
    cancelAnimationFrame?: (id: number) => void
  }
  if (typeof g.requestAnimationFrame === 'function') {
    const id = g.requestAnimationFrame(callback)
    return () => {
      g.cancelAnimationFrame?.(id)
    }
  }
  const id = setTimeout(callback, 16)
  return () => clearTimeout(id)
}

interface ActiveTransition {
  cleanup: () => void
  resolve: () => void
}

export interface ThemeTransitionController {
  setTheme(preference: ThemePreference, options?: SetThemeOptions): Promise<void>
}

export function createThemeTransitionController(
  environment: NitroWindEnvironment,
  store: NitroWindStore,
  themes: Readonly<Record<string, ThemeDefinition>>,
  defaultConfig: ThemeTransitionConfig | undefined,
  isDevelopment: () => boolean,
): ThemeTransitionController {
  const defaultStyle: ThemeTransition = defaultConfig?.style ?? false
  const defaultDuration = defaultConfig?.duration ?? DEFAULT_DURATION_MS
  const timeoutMs = environment.transitionTimeoutMs ?? DEFAULT_TIMEOUT_MS
  const scheduleFrame = environment.scheduleFrame ?? defaultScheduleFrame

  let generation = 0
  let warnedMissingNative = false
  let coverOnScreen = false
  let active: ActiveTransition | undefined

  function supersedeActive(cancelCover: boolean): void {
    const prev = active
    active = undefined
    if (prev !== undefined) {
      prev.cleanup()
    }
    if (cancelCover && coverOnScreen) {
      coverOnScreen = false
      environment.native?.cancelCover?.()
    }
    if (prev !== undefined) {
      prev.resolve()
    }
  }

  function setTheme(preference: ThemePreference, options?: SetThemeOptions): Promise<void> {
    if (preference !== 'system' && !Object.prototype.hasOwnProperty.call(themes, preference)) {
      throw new Error(`[nitrowind] Unregistered theme "${preference}"`)
    }

    const style: ThemeTransition = options?.transition !== undefined ? options.transition : defaultStyle
    const rawDuration = options?.duration !== undefined ? options.duration : defaultDuration
    const duration = Number.isFinite(rawDuration) ? Math.max(0, rawDuration) : DEFAULT_DURATION_MS

    if (style === false || store.getReducedMotion()) {
      generation++
      supersedeActive(true)
      store.setTheme(preference)
      return Promise.resolve()
    }

    const native = environment.native
    if (!native?.captureCover || !native?.finishCover) {
      if (!warnedMissingNative && isDevelopment()) {
        warnedMissingNative = true
        console.warn('[nitrowind] Animated theme transitions require nitrowind-native. Switching immediately.')
      }
      generation++
      supersedeActive(true)
      store.setTheme(preference)
      return Promise.resolve()
    }

    // Supersede any active transition without removing its cover so the new snapshot includes it.
    const myGen = ++generation
    supersedeActive(false)

    let resolvePromise!: () => void
    const promise = new Promise<void>((resolve) => {
      resolvePromise = resolve
    })

    let unsubScheme: Unsubscribe | undefined
    let cancelFrame: Unsubscribe | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    let storeUpdated = false
    let settled = false

    const cleanup = (): void => {
      if (timer !== undefined) {
        clearTimeout(timer)
        timer = undefined
      }
      unsubScheme?.()
      unsubScheme = undefined
      cancelFrame?.()
      cancelFrame = undefined
    }

    const finishSettling = (): void => {
      if (settled) return
      settled = true
      cleanup()
      if (active?.resolve === finishSettling) {
        active = undefined
      }
      resolvePromise()
    }

    active = { cleanup, resolve: finishSettling }

    const armTimeout = (ms: number): void => {
      if (timer !== undefined) clearTimeout(timer)
      timer = setTimeout(() => {
        if (myGen !== generation || settled) return
        if (!storeUpdated) {
          storeUpdated = true
          store.setTheme(preference)
        }
        if (coverOnScreen) {
          coverOnScreen = false
          native.cancelCover?.()
        }
        finishSettling()
      }, ms)
    }

    const applyAndReveal = (): void => {
      if (myGen !== generation || settled) return
      coverOnScreen = true

      const prevScheme = store.getTheme().colorScheme
      const expectedScheme = preference === 'system' ? undefined : themes[preference]!.colorScheme
      let schemeEmitted = false
      let schemeReady = false
      let commitDone = false
      let frameReady = false
      let finishStarted = false

      const tryFinish = (): void => {
        if (finishStarted || !schemeReady || !frameReady || myGen !== generation || settled) return
        finishStarted = true
        unsubScheme?.()
        unsubScheme = undefined
        cancelFrame?.()
        cancelFrame = undefined

        armTimeout(duration + timeoutMs)

        let finishResult: Promise<void>
        try {
          finishResult = native.finishCover!()
        } catch {
          if (coverOnScreen) {
            coverOnScreen = false
            native.cancelCover?.()
          }
          finishSettling()
          return
        }

        finishResult.then(
          () => {
            if (myGen !== generation || settled) return
            coverOnScreen = false
            finishSettling()
          },
          () => {
            if (myGen !== generation || settled) return
            if (coverOnScreen) {
              coverOnScreen = false
              native.cancelCover?.()
            }
            finishSettling()
          },
        )
      }

      const waitOneFrameToReveal = (): void => {
        cancelFrame?.()
        cancelFrame = scheduleFrame(() => {
          cancelFrame = undefined
          if (myGen !== generation || settled) return
          frameReady = true
          tryFinish()
        })
      }

      // Subscribe before store.setTheme so both synchronous and asynchronous scheme listeners are observed.
      unsubScheme = environment.subscribeColorScheme((emittedScheme) => {
        if (myGen !== generation || settled) return
        if (expectedScheme !== undefined && emittedScheme !== expectedScheme) return
        schemeEmitted = true
        if (storeUpdated) {
          schemeReady = true
          unsubScheme?.()
          unsubScheme = undefined
          // Wait for one frame to render after NitroUI's scheme listener fires (e.g., new Activity's first frame on Android).
          if (commitDone) {
            waitOneFrameToReveal()
          }
        }
      })

      storeUpdated = true
      store.setTheme(preference)

      const nextScheme = store.getTheme().colorScheme
      if (nextScheme === prevScheme || schemeEmitted) {
        schemeReady = true
        unsubScheme?.()
        unsubScheme = undefined
      }

      // Wait for React's re-render commit; once both commit and scheme are ready, wait one drawn frame before revealing.
      cancelFrame = scheduleFrame(() => {
        cancelFrame = undefined
        if (myGen !== generation || settled) return
        commitDone = true
        if (schemeReady) {
          waitOneFrameToReveal()
        }
      })
    }

    armTimeout(timeoutMs)

    const resolvedOrigin = resolveOrigin(options?.origin)
    const captureOptions: CaptureCoverOptions = {
      style,
      duration,
      ...(resolvedOrigin !== undefined ? { origin: resolvedOrigin } : undefined),
      ...(options?.direction !== undefined ? { direction: options.direction } : undefined),
    }

    let captureResult: boolean | Promise<boolean>
    try {
      captureResult = native.captureCover(captureOptions)
    } catch {
      if (!storeUpdated) {
        storeUpdated = true
        store.setTheme(preference)
      }
      finishSettling()
      return promise
    }

    if (typeof captureResult === 'boolean') {
      // Synchronous capture (iOS): update the store in the same call.
      if (!captureResult) {
        storeUpdated = true
        store.setTheme(preference)
        finishSettling()
        return promise
      }
      applyAndReveal()
      return promise
    }

    // Asynchronous capture (Android / test fake): update the store once capture resolves.
    captureResult.then(
      (captured) => {
        if (myGen !== generation || settled) {
          if (captured && active === undefined) {
            coverOnScreen = false
            native.cancelCover?.()
          }
          return
        }
        if (!captured) {
          storeUpdated = true
          store.setTheme(preference)
          finishSettling()
          return
        }
        applyAndReveal()
      },
      () => {
        if (myGen !== generation || settled) return
        if (!storeUpdated) {
          storeUpdated = true
          store.setTheme(preference)
        }
        finishSettling()
      },
    )

    return promise
  }

  return { setTheme }
}
