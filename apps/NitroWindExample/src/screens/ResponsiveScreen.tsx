/** @jsxImportSource nitrowind */
import { useSyncExternalStore } from 'react'
import { ScrollView, ScrollViewContent, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { getNitroWind } from 'nitrowind'
import { DemoBlock } from '../inspector'

const TAB = 'Responsive'

const RULER_STEPS = [
  {
    label: '<sm',
    range: '< 640',
    pillClass: 'flex-1 items-center rounded-lg bg-zinc-200 py-1.5 dark:bg-zinc-800 max-sm:bg-indigo-600',
    textClass: 'text-xs font-semibold text-zinc-600 dark:text-zinc-400 max-sm:text-white',
  },
  {
    label: 'sm',
    range: '640+',
    pillClass: 'flex-1 items-center rounded-lg bg-zinc-200 py-1.5 dark:bg-zinc-800 sm:bg-indigo-600',
    textClass: 'text-xs font-semibold text-zinc-600 dark:text-zinc-400 sm:text-white',
  },
  {
    label: 'md',
    range: '768+',
    pillClass: 'flex-1 items-center rounded-lg bg-zinc-200 py-1.5 dark:bg-zinc-800 md:bg-indigo-600',
    textClass: 'text-xs font-semibold text-zinc-600 dark:text-zinc-400 md:text-white',
  },
  {
    label: 'lg',
    range: '1024+',
    pillClass: 'flex-1 items-center rounded-lg bg-zinc-200 py-1.5 dark:bg-zinc-800 lg:bg-indigo-600',
    textClass: 'text-xs font-semibold text-zinc-600 dark:text-zinc-400 lg:text-white',
  },
  {
    label: 'xl',
    range: '1280+',
    pillClass: 'flex-1 items-center rounded-lg bg-zinc-200 py-1.5 dark:bg-zinc-800 xl:bg-indigo-600',
    textClass: 'text-xs font-semibold text-zinc-600 dark:text-zinc-400 xl:text-white',
  },
  {
    label: '2xl',
    range: '1536+',
    pillClass: 'flex-1 items-center rounded-lg bg-zinc-200 py-1.5 dark:bg-zinc-800 2xl:bg-indigo-600',
    textClass: 'text-xs font-semibold text-zinc-600 dark:text-zinc-400 2xl:text-white',
  },
] as const

const RULER_CARD_CLASS =
  'gap-3 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900 sm:p-5 md:p-6'

const GRID_TILE_WRAPPER_CLASS = 'w-full sm:w-1/2 md:w-1/3 lg:w-1/4 p-1.5'

const GRID_ITEMS = [
  { title: 'Tile 1', subtitle: '1 col < sm' },
  { title: 'Tile 2', subtitle: '2 cols at sm:' },
  { title: 'Tile 3', subtitle: '3 cols at md:' },
  { title: 'Tile 4', subtitle: '4 cols at lg:' },
] as const

const MAX_CARD_CLASS =
  'gap-2 rounded-2xl border p-4 border-emerald-300 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950 max-md:border-amber-300 max-md:bg-amber-50 dark:max-md:border-amber-800 dark:max-md:bg-amber-950'

const RANGE_PILL_CLASS =
  'self-start rounded-full bg-zinc-200 px-3 py-1 dark:bg-zinc-800 sm:max-lg:bg-indigo-600'

const ORIENTATION_CARD_CLASS =
  'gap-3 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900 portrait:border-sky-300 portrait:bg-sky-50 dark:portrait:border-sky-800 dark:portrait:bg-sky-950 landscape:border-violet-300 landscape:bg-violet-50 dark:landscape:border-violet-800 dark:landscape:bg-violet-950'

const ORIENTATION_PANES_CLASS = 'gap-2 portrait:flex-col landscape:flex-row'

function activeBreakpointLabel(width: number | undefined): string {
  if (width === undefined) return 'no viewport'
  if (width >= 1536) return '2xl'
  if (width >= 1280) return 'xl'
  if (width >= 1024) return 'lg'
  if (width >= 768) return 'md'
  if (width >= 640) return 'sm'
  return '< sm'
}

export function ResponsiveScreen() {
  const insets = useSafeAreaInsets()
  const nitroWind = getNitroWind()
  const viewport = useSyncExternalStore(
    nitroWind.store.subscribeViewport,
    nitroWind.store.getViewportSize,
    nitroWind.store.getViewportSize,
  )

  const sizeLabel = viewport
    ? `${Math.round(viewport.width)} × ${Math.round(viewport.height)} pt`
    : 'Measuring root view…'
  const activeBp = activeBreakpointLabel(viewport?.width)
  const orientation =
    viewport === undefined ? 'unknown' : viewport.height >= viewport.width ? 'portrait' : 'landscape'

  return (
    <View className="flex-1 bg-zinc-50 dark:bg-zinc-950">
      <ScrollView contentInsetAdjustmentBehavior="never">
        <ScrollViewContent
          className="gap-5 px-5"
          layout={{ paddingTop: insets.top + 16, paddingBottom: insets.bottom + 24 }}
        >
          <View className="gap-1">
            <Text className="text-3xl font-bold text-zinc-900 dark:text-white">Responsive</Text>
            <Text className="text-sm text-zinc-500 dark:text-zinc-400">
              Breakpoints and orientation measure the root view · rotate or resize to watch them update.
            </Text>
          </View>

          <DemoBlock label="Viewport & breakpoint ruler" tab={TAB} className={RULER_CARD_CLASS}>
            <View className={RULER_CARD_CLASS}>
              <View className="flex-row items-center justify-between">
                <Text className="text-base font-semibold text-zinc-900 dark:text-white">{sizeLabel}</Text>
                <View className="rounded-full bg-indigo-100 px-2.5 py-0.5 dark:bg-indigo-950">
                  <Text className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">{activeBp}</Text>
                </View>
              </View>
              <View className="flex-row gap-1.5">
                {RULER_STEPS.map((step) => (
                  <View key={step.label} className={step.pillClass}>
                    <Text className={step.textClass}>{step.label}</Text>
                  </View>
                ))}
              </View>
              <Text className="text-xs text-zinc-500 dark:text-zinc-400">
                1rem = 16pt · sm 640 · md 768 · lg 1024 · xl 1280 · 2xl 1536
              </Text>
            </View>
          </DemoBlock>

          <View className="gap-2">
            <Text className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">ADAPTIVE GRID</Text>
            <DemoBlock label="Responsive grid tile" tab={TAB} className={GRID_TILE_WRAPPER_CLASS}>
              <View className="flex-row flex-wrap -m-1.5">
                {GRID_ITEMS.map((item) => (
                  <View key={item.title} className={GRID_TILE_WRAPPER_CLASS}>
                    <View className="gap-1 rounded-xl border border-zinc-200 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-900">
                      <Text className="text-base font-semibold text-zinc-900 dark:text-white">{item.title}</Text>
                      <Text className="text-xs text-zinc-500 dark:text-zinc-400">{item.subtitle}</Text>
                    </View>
                  </View>
                ))}
              </View>
            </DemoBlock>
          </View>

          <View className="gap-2">
            <Text className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">ORIENTATION</Text>
            <DemoBlock label="Orientation card" tab={TAB} className={ORIENTATION_CARD_CLASS}>
              <View className={ORIENTATION_CARD_CLASS}>
                <View className="flex-row items-center justify-between">
                  <Text className="text-base font-semibold text-zinc-900 dark:text-white portrait:text-sky-950 dark:portrait:text-sky-100 landscape:text-violet-950 dark:landscape:text-violet-100">
                    {orientation === 'portrait'
                      ? 'Portrait orientation'
                      : orientation === 'landscape'
                        ? 'Landscape orientation'
                        : 'Measuring orientation…'}
                  </Text>
                  <View className="rounded-full bg-zinc-200 px-2.5 py-0.5 dark:bg-zinc-800 portrait:bg-sky-600 landscape:bg-violet-600">
                    <Text className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 portrait:text-white landscape:text-white">
                      {orientation === 'unknown' ? 'none' : `${orientation}:`}
                    </Text>
                  </View>
                </View>
                <View className={ORIENTATION_PANES_CLASS}>
                  <View className="flex-1 rounded-xl bg-white p-3 dark:bg-zinc-900">
                    <Text className="text-xs font-semibold text-zinc-900 dark:text-white">Primary pane</Text>
                    <Text className="text-xs text-zinc-500 dark:text-zinc-400">
                      Stacks in portrait, sits side-by-side in landscape.
                    </Text>
                  </View>
                  <View className="flex-1 rounded-xl bg-white p-3 dark:bg-zinc-900">
                    <Text className="text-xs font-semibold text-zinc-900 dark:text-white">Secondary pane</Text>
                    <Text className="text-xs text-zinc-500 dark:text-zinc-400">
                      Square viewports (height = width) count as portrait.
                    </Text>
                  </View>
                </View>
              </View>
            </DemoBlock>
          </View>

          <View className="gap-2">
            <Text className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">MAX-* & STACKED RANGES</Text>
            <DemoBlock label="max-md: compact card" tab={TAB} className={MAX_CARD_CLASS}>
              <View className={MAX_CARD_CLASS}>
                <Text className="text-base font-semibold text-emerald-900 dark:text-emerald-100 max-md:text-amber-900 dark:max-md:text-amber-100">
                  {viewport && viewport.width < 768 ? 'Compact layout (max-md: active)' : 'Wide layout (md+ active)'}
                </Text>
                <Text className="text-xs text-emerald-700 dark:text-emerald-300 max-md:text-amber-700 dark:max-md:text-amber-300">
                  max-md: matches strictly below 768pt, so md: and max-md: never overlap.
                </Text>
              </View>
            </DemoBlock>

            <DemoBlock label="sm:max-lg: range pill" tab={TAB} className={RANGE_PILL_CLASS}>
              <View className={RANGE_PILL_CLASS}>
                <Text className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 sm:max-lg:text-white">
                  sm:max-lg: (640pt ≤ width &lt; 1024pt)
                </Text>
              </View>
            </DemoBlock>
          </View>
        </ScrollViewContent>
      </ScrollView>
    </View>
  )
}
