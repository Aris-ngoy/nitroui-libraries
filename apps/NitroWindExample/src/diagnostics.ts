import { TouchProbe } from 'app-touchprobe'
import type { NitroWind, ThemePreference, ThemeTransition } from 'nitrowind'

// Dev-only hooks for scripts/transition-loop.sh. Lines start with `[nwdiag]` so the script can wait on them.
const log = (message: string): void => console.log(`[nwdiag] ${message}`)

let probe: TouchProbe | undefined

/**
 * Mirrors `adb shell setprop log.tag.NitroWindCover VERBOSE` into nitrowind's verbose step logs, and lets an
 * `NW_DIAG` broadcast call `setTheme`. Does nothing in release builds or on iOS.
 */
export function installTransitionDiagnostics(nw: NitroWind): void {
  if (!__DEV__) return
  try {
    probe = new TouchProbe()
    if (probe.isVerboseTransitionLogging()) {
      ;(globalThis as { __NITROWIND_VERBOSE_TRANSITIONS__?: boolean }).__NITROWIND_VERBOSE_TRANSITIONS__ = true
    }
    probe.listenForDiagTheme((theme, style) => {
      const transition = (style || 'fade') as ThemeTransition
      log(`trigger setTheme("${theme}", ${String(transition)})`)
      nw.setTheme(theme as ThemePreference, { transition }).then(
        () => log(`settled setTheme("${theme}")`),
        (error: unknown) => log(`failed setTheme("${theme}"): ${String(error)}`),
      )
    })
  } catch (error) {
    log(`unavailable: ${String(error)}`)
  }
}

/** Logs `[nwdiag] ready` once the first commit has drawn a frame and the JS queue is idle. */
export function reportReady(): void {
  if (!__DEV__) return
  const raf = (globalThis as { requestAnimationFrame?: (cb: () => void) => unknown }).requestAnimationFrame
  const afterFrame = raf ?? ((cb: () => void) => setTimeout(cb, 16))
  afterFrame(() => {
    setTimeout(() => log('ready'), 0)
  })
}
