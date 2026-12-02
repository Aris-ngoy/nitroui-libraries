/** @jsxImportSource nitrowind */
import { Profiler } from 'react'
import { afterEach, describe, expect, fn, it, render, waitFor } from 'nitro-ui-harness'
import { Appearance, View, type ViewRef } from 'nitro-ui-renderer'

describe('NitroWindContext', () => {
  afterEach(() => {
    Appearance.setColorScheme('auto')
  })

  it('does not remount the native view when toggling a dark: class', async () => {
    const views: (ViewRef | null)[] = []
    const onRef = (view: ViewRef | null) => {
      views.push(view)
    }

    const { rerender } = await render(<View ref={onRef} className="bg-white" />)
    expect(views.length).toBe(1)
    expect(views[0]).not.toBeNull()
    const initialView = views[0]

    await rerender(<View ref={onRef} className="bg-white dark:bg-black" />)
    expect(views.length).toBe(1)
    expect(views[0]).toBe(initialView)

    await rerender(<View ref={onRef} className="bg-white" />)
    expect(views.length).toBe(1)
    expect(views[0]).toBe(initialView)
  })

  it('does not re-render elements whose classes do not depend on the color scheme', async () => {
    const onStaticRender = fn()
    const onDynamicRender = fn()

    await render(
      <View>
        <Profiler id="static" onRender={onStaticRender}>
          <View className="bg-white p-4" />
        </Profiler>
        <Profiler id="dynamic" onRender={onDynamicRender}>
          <View className="bg-white dark:bg-black" />
        </Profiler>
      </View>,
    )

    expect(onStaticRender).toHaveBeenCalledTimes(1)
    expect(onDynamicRender).toHaveBeenCalledTimes(1)

    const next = Appearance.getColorScheme() === 'dark' ? 'light' : 'dark'
    Appearance.setColorScheme(next)

    await waitFor(() => expect(onDynamicRender).toHaveBeenCalledTimes(2))
    expect(onStaticRender).toHaveBeenCalledTimes(1)
  })
})
