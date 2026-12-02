/** @jsxImportSource nitrowind */
import { describe, expect, it, render, waitFor } from 'nitro-ui-harness'
import { View } from 'nitro-ui-renderer'
import { getNitroWind } from 'nitrowind'
import { App } from '../App'
import { InspectorProvider, useInspector } from '../inspector'
import { InspectorScreen } from '../screens/InspectorScreen'

describe('Six-tab example app and Inspector', () => {
  it('mounts the six-tab App without throwing', async () => {
    const { unmount } = await render(<App />)
    expect(typeof unmount).toBe('function')
  })

  it('updates Inspector state with classes, dependencies and signature when a demo element is selected', async () => {
    let latestSelected: { label: string; tab: string; className: string } | null = null
    let triggerSelect: ((el: { label: string; tab: string; className: string }) => void) | null = null

    function Probe() {
      const { selected, select } = useInspector()
      latestSelected = selected
      triggerSelect = select
      return <View />
    }

    await render(
      <InspectorProvider>
        <View className="flex-1">
          <Probe />
          <InspectorScreen />
        </View>
      </InspectorProvider>,
    )

    expect(latestSelected).toBeNull()
    expect(triggerSelect).not.toBeNull()

    const sampleClass = 'rounded-full bg-zinc-200 px-3 py-1 dark:bg-zinc-700'
    triggerSelect!({ label: 'Color scheme pill', tab: 'Basics', className: sampleClass })

    await waitFor(() => {
      expect(latestSelected).toEqual({
        label: 'Color scheme pill',
        tab: 'Basics',
        className: sampleClass,
      })
    })

    const nw = getNitroWind()
    expect(nw.dependencies(sampleClass).colorScheme).toBe(true)
    const scheme = nw.store.getColorScheme()
    expect(nw.signature(sampleClass, { colorScheme: scheme })).toBe(`s:${scheme}`)
  })
})
