/** @jsxImportSource nitrowind */
import { Platform } from 'nitro-ui-core'
import { describe, expect, it, render } from 'nitro-ui-harness'
import { View } from 'nitro-ui-renderer'
import { configure, getNitroWind, getTheme, setTheme } from 'nitrowind'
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
})
