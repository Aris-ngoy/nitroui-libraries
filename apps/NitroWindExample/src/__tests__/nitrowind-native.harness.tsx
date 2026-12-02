/** @jsxImportSource nitrowind */
import { TouchProbe } from 'app-touchprobe'
import { Platform } from 'nitro-ui-core'
import { describe, expect, it, render, waitFor } from 'nitro-ui-harness'
import { Appearance, TapGestureRecognizer, View, type ViewSpec } from 'nitro-ui-renderer'
import {
  configure,
  getNitroWind,
  getTheme,
  setTheme,
  type ThemeTransitionDirection,
  type ThemeTransitionStyle,
} from 'nitrowind'
import { nitroWindNative } from 'nitrowind-native'
import { lastCaptureOutcome } from 'nitrowind-native/testing'

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** Waits until the attached screen is in `scheme`. On Android a scheme change recreates the Activity first. */
async function screenInScheme(scheme: 'light' | 'dark'): Promise<void> {
  await waitFor(() => expect(Appearance.getColorScheme()).toBe(scheme), { timeout: 3000 })
  // The recreated Activity is attached after its first layout; give it a moment to settle.
  await sleep(200)
}

describe('nitrowind-native', () => {
  it('reads the real OS reduce-motion signal and subscribes cleanly', async () => {
    configure({ native: nitroWindNative })

    const value = nitroWindNative.getReducedMotion()
    expect(typeof value).toBe('boolean')
    expect(getNitroWind().store.getReducedMotion()).toBe(value)

    const unsubscribe = nitroWindNative.subscribeReducedMotion(() => {})
    expect(typeof unsubscribe).toBe('function')
    unsubscribe()

    await render(<View className="p-2 motion-safe:bg-white motion-reduce:bg-black" />)
  })

  if (Platform.OS === 'ios') {
    it('shows the snapshot cover on fade, removes it, and resolves the promise', async () => {
      configure({ native: nitroWindNative, initialTheme: 'light' })
      await render(<View className="flex-1 bg-white dark:bg-zinc-950" />)

      expect(nitroWindNative.isCoverActive?.()).toBe(false)
      const transitionPromise = setTheme('dark', { transition: 'fade', duration: 120 })

      if (!nitroWindNative.getReducedMotion()) {
        expect(nitroWindNative.isCoverActive?.()).toBe(true)
      }
      expect(getTheme().theme).toBe('dark')

      await transitionPromise
      expect(nitroWindNative.isCoverActive?.()).toBe(false)
      expect(getTheme().theme).toBe('dark')

      await setTheme('light', { transition: false })
    })

    it('lets a second animated setTheme mid-transition win and resolves both promises', async () => {
      configure({ native: nitroWindNative, initialTheme: 'light' })
      await render(<View className="flex-1 bg-white dark:bg-zinc-950" />)

      const first = setTheme('dark', { transition: 'fade', duration: 250 })
      const second = setTheme('light', { transition: 'fade', duration: 120 })

      await first
      await second

      expect(getTheme().theme).toBe('light')
      expect(nitroWindNative.isCoverActive?.()).toBe(false)
    })

    it('removes the cover immediately when transition: false is called mid-transition', async () => {
      configure({ native: nitroWindNative, initialTheme: 'light' })
      await render(<View className="flex-1 bg-white dark:bg-zinc-950" />)

      const animated = setTheme('dark', { transition: 'fade', duration: 300 })
      await setTheme('light', { transition: false })
      await animated

      expect(nitroWindNative.isCoverActive?.()).toBe(false)
      expect(getTheme().theme).toBe('light')
    })
  }

  if (Platform.OS === 'android') {
    it('animated light->dark switch survives Activity recreation, removes the cover, and resolves the promise', async () => {
      configure({ native: nitroWindNative, initialTheme: 'light' })
      await render(<View className="flex-1 bg-white dark:bg-zinc-950" />)
      await setTheme('light', { transition: false })

      expect(nitroWindNative.isCoverActive?.()).toBe(false)
      const transitionPromise = setTheme('dark', { transition: 'fade', duration: 150 })

      await transitionPromise
      expect(nitroWindNative.isCoverActive?.()).toBe(false)
      expect(getTheme().theme).toBe('dark')
      expect(getTheme().colorScheme).toBe('dark')

      await setTheme('light', { transition: false })
    })

    it('second switch 60ms after the first never shows the first theme and both recreations finish without errors', async () => {
      configure({ native: nitroWindNative, initialTheme: 'light' })
      await render(<View className="flex-1 bg-white dark:bg-zinc-950" />)
      await setTheme('light', { transition: false })

      const first = setTheme('dark', { transition: 'fade', duration: 250 })
      await new Promise<void>((resolve) => setTimeout(resolve, 60))
      const coverUpAtSecond = nitroWindNative.isCoverActive?.() ?? false
      const second = setTheme('light', { transition: 'fade', duration: 150 })

      await first
      if (!nitroWindNative.getReducedMotion() && coverUpAtSecond) {
        expect(nitroWindNative.isCoverActive?.()).toBe(true)
      }

      await second
      expect(getTheme().theme).toBe('light')
      expect(getTheme().colorScheme).toBe('light')
      expect(nitroWindNative.isCoverActive?.()).toBe(false)
    })

    it('removes the cover immediately when transition: false is called mid-transition', async () => {
      configure({ native: nitroWindNative, initialTheme: 'light' })
      await render(<View className="flex-1 bg-white dark:bg-zinc-950" />)
      await setTheme('light', { transition: false })

      const animated = setTheme('dark', { transition: 'fade', duration: 300 })
      await new Promise<void>((resolve) => setTimeout(resolve, 40))
      // If the capture is still in flight, this cancels it natively at once, so it can't put a cover up later.
      await setTheme('light', { transition: false })
      await animated

      expect(nitroWindNative.isCoverActive?.()).toBe(false)
      expect(getTheme().theme).toBe('light')
    })

    it(
      'an animated switch started right after an instant one captures the screen instead of switching instantly',
      async () => {
        if (nitroWindNative.getReducedMotion()) return
        configure({ native: nitroWindNative, initialTheme: 'light' })
        await render(<View className="flex-1 bg-white dark:bg-zinc-950" />)
        await setTheme('light', { transition: false })
        await screenInScheme('light')
        await setTheme('dark', { transition: false })
        await screenInScheme('dark')

        // The instant switch queues an Activity relaunch, and the animated one photographs the old Activity (#36).
        // JS runs on the main thread, so blocking it here lets PixelCopy finish and queue its callback before the
        // relaunch runs. The callback then runs after the old Activity is destroyed but before the recreated one
        // is laid out and attached to AndroidHost, and the cover has to go on the recreated Activity.
        void setTheme('light', { transition: false })
        const animated = setTheme('light', { transition: 'fade', duration: 150 })
        const blockUntil = Date.now() + 300
        while (Date.now() < blockUntil) {
          // Busy-wait on purpose.
        }
        await animated

        expect(lastCaptureOutcome()).toBe('captured on the recreated Activity')
        expect(nitroWindNative.isCoverActive?.()).toBe(false)
        expect(getTheme().theme).toBe('light')
        await screenInScheme('light')
      },
      10000,
    )
  }

  it('reports the last native capture to tests', async () => {
    if (nitroWindNative.getReducedMotion()) return
    configure({ native: nitroWindNative, initialTheme: 'light' })
    await render(<View className="flex-1 bg-white dark:bg-zinc-950" />)
    await setTheme('light', { transition: false })
    await screenInScheme('light')

    await setTheme('dark', { transition: 'fade', duration: 120 })
    expect(lastCaptureOutcome()).toBe('captured')

    await setTheme('light', { transition: false })
  }, 10000)

  if (Platform.OS === 'android') {
    it('slide keeps blocking taps on the strip it uncovers until the cover is gone', async () => {
      if (nitroWindNative.getReducedMotion()) return
      const probe = new TouchProbe()
      const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

      // Records when JS starts the native finish animation, which is when the slide begins to move.
      let finishStartedAt: number | undefined
      configure({
        native: {
          ...nitroWindNative,
          finishCover: () => {
            finishStartedAt = Date.now()
            return nitroWindNative.finishCover!()
          },
        },
        initialTheme: 'light',
      })
      let appTaps = 0
      const tap = new TapGestureRecognizer()
      tap.onTap = () => {
        appTaps += 1
      }
      await render(<View className="flex-1 bg-white dark:bg-zinc-950" gestureRecognizers={[tap]} />)
      await setTheme('light', { transition: false })

      // A left slide uncovers the right edge first; this point is outside the snapshot from 15% of the way in.
      const stripX = 0.95
      const stripY = 0.5

      // Control: with no cover up, the probe's tap reaches the app. An earlier test's scheme switch may still be
      // recreating the Activity; the probe delivers nothing until the new one is up, so retrying can't double-tap.
      await waitFor(async () => expect(await probe.tapWindowFraction(stripX, stripY)).toBe(true), { timeout: 3000 })
      await waitFor(() => expect(appTaps).toBe(1))

      const duration = 1200
      let settled = false
      const transition = setTheme('dark', { transition: 'slide', direction: 'left', duration }).finally(() => {
        settled = true
      })

      let tapsWhileCovered = 0
      while (!settled) {
        const elapsed = finishStartedAt === undefined ? -1 : Date.now() - finishStartedAt
        if (elapsed >= duration * 0.25 && elapsed <= duration * 0.75 && nitroWindNative.isCoverActive?.()) {
          await probe.tapWindowFraction(stripX, stripY)
          // The cover is never re-shown once it leaves, so still being up means it was up for the whole tap.
          expect(nitroWindNative.isCoverActive?.()).toBe(true)
          tapsWhileCovered += 1
        }
        await sleep(40)
      }
      await transition

      expect(finishStartedAt).toBeDefined()
      expect(tapsWhileCovered).toBeGreaterThanOrEqual(3)
      // Give any leaked tap time to reach JS before checking that none did.
      await sleep(200)
      expect(appTaps).toBe(1)
      expect(getTheme().theme).toBe('dark')

      await setTheme('light', { transition: false })
    })
  }

  const styles: readonly { style: ThemeTransitionStyle; direction?: ThemeTransitionDirection }[] = [
    { style: 'fade' },
    { style: 'circle' },
    { style: 'slide', direction: 'left' },
    { style: 'slide', direction: 'right' },
    { style: 'blur' },
  ]

  for (const { style, direction } of styles) {
    it(`${style}${direction ? ` (${direction})` : ''} finishes, the cover leaves, and the promise resolves`, async () => {
      configure({ native: nitroWindNative, initialTheme: 'light' })
      let button: ViewSpec | null = null
      await render(
        <View className="flex-1 bg-white dark:bg-zinc-950">
          <View
            ref={(view: ViewSpec | null) => {
              button = view
            }}
            className="absolute bottom-24 right-8 h-12 w-32 rounded-xl bg-indigo-600"
          />
        </View>,
      )
      await setTheme('light', { transition: false })
      expect(button).not.toBeNull()

      const transitionPromise = setTheme('dark', {
        transition: style,
        duration: 150,
        origin: style === 'circle' ? button! : undefined,
        direction,
      })
      if (Platform.OS === 'ios' && !nitroWindNative.getReducedMotion()) {
        expect(nitroWindNative.isCoverActive?.()).toBe(true)
      }

      await transitionPromise
      expect(nitroWindNative.isCoverActive?.()).toBe(false)
      expect(getTheme().theme).toBe('dark')
      expect(getTheme().colorScheme).toBe('dark')

      await setTheme('light', { transition: false })
    })
  }
})
