/** @jsxImportSource nitrowind */
import { describe, expect, it, render } from 'nitro-ui-harness'
import { View } from 'nitro-ui-renderer'
import { configure, getNitroWind } from 'nitrowind'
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
})
