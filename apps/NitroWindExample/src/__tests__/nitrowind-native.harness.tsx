/** @jsxImportSource nitrowind */
import { Platform } from 'nitro-ui-core'
import { describe, expect, it, render } from 'nitro-ui-harness'
import { View, type ViewSpec } from 'nitro-ui-renderer'
import {
  configure,
  getNitroWind,
  getTheme,
  setTheme,
  type ThemeTransitionDirection,
  type ThemeTransitionStyle,
} from 'nitrowind'
import { nitroWindNative } from 'nitrowind-native'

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
      await setTheme('light', { transition: false })
      await animated

      expect(nitroWindNative.isCoverActive?.()).toBe(false)
      expect(getTheme().theme).toBe('light')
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
