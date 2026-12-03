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
  // The generation of an async (Android) capture whose result has not arrived yet. Cancelling it natively
  // drops the capture, so no cover goes up after JS has moved on, and no late cancel hits a newer capture.
  let pendingCaptureGen: number | undefined
  let active: ActiveTransition | undefined

  // Dev-only: why a transition did not animate. Native covers log what they did under the same name.
  const log = (message: string): void => {
    if (isDevelopment()) console.log(`[nitrowind] NitroWindCover: ${message}`)
  }

  // Dev-only and off by default: one line per step of each animated setTheme, timed from its start.
  // Read per call, so it can be switched on at runtime. See "Debugging transitions" in docs/theme-transitions.md.
  const verboseEnabled = (): boolean =>
    isDevelopment() &&
    (globalThis as { __NITROWIND_VERBOSE_TRANSITIONS__?: unknown }).__NITROWIND_VERBOSE_TRANSITIONS__ === true
  const stepLogger = (gen: number): ((step: () => string) => void) => {
    if (!verboseEnabled()) return () => {}
    const startedAt = Date.now()
    return (step) => {
      console.log(`[nitrowind] NitroWindCover: gen=${gen} +${Date.now() - startedAt}ms ${step()}`)
    }
  }

  function supersedeActive(cancelCover: boolean, reason: string): void {
    const prev = active
    active = undefined
    if (prev !== undefined) {
      prev.cleanup()
      log(`interrupted: ${reason}`)
    }
    if (cancelCover && (coverOnScreen || pendingCaptureGen !== undefined)) {
      log(coverOnScreen ? `cover removed instantly: ${reason}` : `capture cancelled: ${reason}`)
      coverOnScreen = false
      pendingCaptureGen = undefined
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
      const reason = style === false ? 'transition: false' : 'reduced motion is on'
      if (style !== false) log(`instant (${reason}): skipped the "${style}" transition to "${preference}"`)
      generation++
      supersedeActive(true, reason)
      store.setTheme(preference)
      return Promise.resolve()
    }

    const native = environment.native
    if (!native?.captureCover || !native?.finishCover) {
      if (!warnedMissingNative && isDevelopment()) {
        warnedMissingNative = true
        console.warn('[nitrowind] Animated theme transitions require nitrowind-native. Switching immediately.')
      }
      log(`instant (nitrowind-native not configured): skipped the "${style}" transition to "${preference}"`)
      generation++
      supersedeActive(true, 'nitrowind-native not configured')
      store.setTheme(preference)
      return Promise.resolve()
    }

    // Supersede any active transition without removing its cover so the new snapshot includes it.
    const myGen = ++generation
    const step = stepLogger(myGen)
    step(() => `start setTheme("${preference}") style=${style} duration=${duration} timeout=${timeoutMs}`)
    supersedeActive(false, `a newer setTheme("${preference}") started`)

    // What the transition is waiting for, so a timeout can say where it got stuck.
    let phase = 'native capture'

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
        step(() => `timeout after ${ms} ms waiting for ${phase}`)
        log(
          `timeout: safety timeout (${ms} ms) fired while waiting for ${phase}; theme applied, cover removed instantly`,
        )
        if (!storeUpdated) {
          storeUpdated = true
          store.setTheme(preference)
        }
        if (coverOnScreen || pendingCaptureGen === myGen) {
          coverOnScreen = false
          pendingCaptureGen = undefined
          native.cancelCover?.()
        }
        finishSettling()
      }, ms)
    }

    const applyAndReveal = (): void => {
      if (myGen !== generation || settled) return
      coverOnScreen = true
      phase = 'the re-render in the new theme'
      // The timeout is per step (#31), so a slow capture doesn't use up the Activity recreation's budget.
      armTimeout(timeoutMs)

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

        phase = 'the native finish animation'
        step(() => 'finishCover called')
        armTimeout(duration + timeoutMs)

        let finishResult: Promise<void>
        try {
          finishResult = native.finishCover!()
        } catch {
          log('instant: native finishCover threw, cover removed')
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
            step(() => 'finish done')
            coverOnScreen = false
            finishSettling()
          },
          () => {
            if (myGen !== generation || settled) return
            log('instant: native finishCover rejected, cover removed')
            if (coverOnScreen) {
              coverOnScreen = false
              native.cancelCover?.()
            }
            finishSettling()
          },
        )
      }

      const waitOneFrameToReveal = (): void => {
        phase = 'the first frame in the new theme'
        cancelFrame?.()
        cancelFrame = scheduleFrame(() => {
          cancelFrame = undefined
          if (myGen !== generation || settled) return
          step(() => 'frame ready')
          frameReady = true
          tryFinish()
        })
      }

      // Subscribe before store.setTheme so both synchronous and asynchronous scheme listeners are observed.
      unsubScheme = environment.subscribeColorScheme((emittedScheme) => {
        if (myGen !== generation || settled) return
        if (expectedScheme !== undefined && emittedScheme !== expectedScheme) return
        step(() => `scheme arrived ${emittedScheme}`)
        schemeEmitted = true
        if (storeUpdated) {
          schemeReady = true
          unsubScheme?.()
          unsubScheme = undefined
          // The recreated Activity is back: its first frame gets a fresh budget.
          armTimeout(timeoutMs)
          // Wait for one frame to render after NitroUI's scheme listener fires (e.g., new Activity's first frame on Android).
          if (commitDone) {
            waitOneFrameToReveal()
          }
        }
      })

      storeUpdated = true
      store.setTheme(preference)

      const nextScheme = store.getTheme().colorScheme
      step(() => `store updated scheme ${prevScheme}->${nextScheme}`)
      if (nextScheme === prevScheme || schemeEmitted) {
        schemeReady = true
        unsubScheme?.()
        unsubScheme = undefined
      } else {
        // On Android a color-scheme change recreates the Activity; the scheme listener fires once it is back.
        phase = `the "${nextScheme}" color scheme to be applied (Android recreates the Activity)`
      }

      // Wait for React's re-render commit; once both commit and scheme are ready, wait one drawn frame before revealing.
      cancelFrame = scheduleFrame(() => {
        cancelFrame = undefined
        if (myGen !== generation || settled) return
        step(() => 'commit')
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
      log(`instant: native captureCover threw; switched to "${preference}" without animating`)
      if (!storeUpdated) {
        storeUpdated = true
        store.setTheme(preference)
      }
      finishSettling()
      return promise
    }

    if (typeof captureResult === 'boolean') {
      step(() => `capture resolved captured=${String(captureResult)} sync`)
      // Synchronous capture (iOS): update the store in the same call.
      if (!captureResult) {
        log(`instant: native capture failed (the native NitroWindCover log says why); switched to "${preference}"`)
        storeUpdated = true
        store.setTheme(preference)
        finishSettling()
        return promise
      }
      applyAndReveal()
      return promise
    }

    // Asynchronous capture (Android / test fake): update the store once capture resolves.
    pendingCaptureGen = myGen
    const captureArrived = (): void => {
      if (pendingCaptureGen === myGen) pendingCaptureGen = undefined
    }
    captureResult.then(
      (captured) => {
        captureArrived()
        step(() => `capture resolved captured=${String(captured)}${myGen !== generation || settled ? ' (stale)' : ''}`)
        if (myGen !== generation || settled) {
          if (captured && active === undefined) {
            coverOnScreen = false
            native.cancelCover?.()
          }
          return
        }
        if (!captured) {
          log(`instant: native capture failed (the native NitroWindCover log says why); switched to "${preference}"`)
          storeUpdated = true
          store.setTheme(preference)
          finishSettling()
          return
        }
        applyAndReveal()
      },
      () => {
        captureArrived()
        step(() => 'capture rejected')
        if (myGen !== generation || settled) return
        log(`instant: native captureCover rejected; switched to "${preference}" without animating`)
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
