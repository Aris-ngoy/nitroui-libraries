/** @jsxImportSource nitrowind */

import { ScrollView, ScrollViewContent, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { getNitroWind, useTheme } from 'nitrowind'
import { useSyncExternalStore } from 'react'
import { ClassCaption, useInspector } from '../inspector'

function formatDependencyValue(value: unknown): string {
  if (typeof value === 'boolean') return value ? 'yes' : 'no'
  if (Array.isArray(value)) return value.length > 0 ? value.join(', ') : 'none'
  if (value instanceof Set) return value.size > 0 ? [...value].join(', ') : 'none'
  return String(value)
}

function isDependencyActive(value: unknown): boolean {
  if (typeof value === 'boolean') return value
  if (Array.isArray(value)) return value.length > 0
  if (value instanceof Set) return value.size > 0
  return Boolean(value)
}

export function InspectorScreen() {
  const insets = useSafeAreaInsets()
  const { selected } = useInspector()
  const nitroWind = getNitroWind()
  const { theme, colorScheme, preference } = useTheme()
  const viewport = useSyncExternalStore(
    nitroWind.store.subscribeViewport,
    nitroWind.store.getViewportSize,
    nitroWind.store.getViewportSize,
  )
  const reducedMotion = useSyncExternalStore(
    nitroWind.store.subscribeReducedMotion,
    nitroWind.store.getReducedMotion,
    nitroWind.store.getReducedMotion,
  )

  const deps = selected ? nitroWind.dependencies(selected.className) : null
  const signature = selected
    ? nitroWind.signature(selected.className, { theme, colorScheme, reducedMotion, viewport })
    : ''
  const depEntries = deps ? Object.entries(deps) : []
  const activeDeps = depEntries.filter(([, value]) => isDependencyActive(value))

  return (
    <View className="flex-1 bg-zinc-50 dark:bg-zinc-950">
      <ScrollView contentInsetAdjustmentBehavior="never">
        <ScrollViewContent
          className="gap-5 px-5"
          layout={{ paddingTop: insets.top + 16, paddingBottom: insets.bottom + 24 }}
        >
          <View className="gap-1">
            <Text className="text-3xl font-bold text-zinc-900 dark:text-white">Inspector</Text>
            <Text className="text-sm text-zinc-500 dark:text-zinc-400">Last demo element tapped on any tab.</Text>
          </View>

          {selected ? (
            <View className="gap-5">
              <View className="gap-2 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
                <View className="flex-row items-center justify-between">
                  <Text className="text-base font-semibold text-zinc-900 dark:text-white">{selected.label}</Text>
                  <View className="rounded-full bg-indigo-100 px-2.5 py-0.5 dark:bg-indigo-950">
                    <Text className="text-xs font-medium text-indigo-700 dark:text-indigo-300">{selected.tab}</Text>
                  </View>
                </View>
                <Text className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">CLASSES</Text>
                <ClassCaption className={selected.className} />
              </View>

              <View className="gap-2">
                <Text className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">DEPENDS ON</Text>
                <View className="gap-2 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
                  {depEntries.map(([key, value]) => {
                    const active = isDependencyActive(value)
                    return (
                      <View key={key} className="flex-row items-center justify-between">
                        <Text className="text-sm text-zinc-900 dark:text-white">{key}</Text>
                        <Text
                          className={
                            active
                              ? 'text-sm font-semibold text-indigo-600 dark:text-indigo-400'
                              : 'text-sm text-zinc-400 dark:text-zinc-500'
                          }
                        >
                          {formatDependencyValue(value)}
                        </Text>
                      </View>
                    )
                  })}
                  {activeDeps.length === 0 ? (
                    <Text className="text-xs text-zinc-500 dark:text-zinc-400">
                      Static classes — never subscribes to store updates.
                    </Text>
                  ) : null}
                </View>
              </View>

              <View className="gap-2">
                <Text className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">SIGNATURE NOW</Text>
                <View className="gap-2 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
                  <ClassCaption className={signature || '(static — empty signature)'} active={Boolean(signature)} />
                  <Text className="text-xs text-zinc-500 dark:text-zinc-400">
                    Re-renders only when this signature changes.
                  </Text>
                </View>
              </View>
            </View>
          ) : (
            <View className="gap-2 rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
              <Text className="text-base font-semibold text-zinc-900 dark:text-white">No element selected</Text>
              <Text className="text-sm text-zinc-500 dark:text-zinc-400">
                Tap any demo element on any tab to inspect its classes, dependencies and current signature.
              </Text>
            </View>
          )}

          <View className="gap-2">
            <Text className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">RUNTIME CONTEXT</Text>
            <View className="gap-2 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
              <View className="flex-row items-center justify-between">
                <Text className="text-sm text-zinc-900 dark:text-white">Platform</Text>
                <Text className="text-sm text-zinc-500 dark:text-zinc-400">{nitroWind.environment.platform}</Text>
              </View>
              <View className="flex-row items-center justify-between">
                <Text className="text-sm text-zinc-900 dark:text-white">Theme</Text>
                <Text className="text-sm text-zinc-500 dark:text-zinc-400">{theme}</Text>
              </View>
              <View className="flex-row items-center justify-between">
                <Text className="text-sm text-zinc-900 dark:text-white">Preference</Text>
                <Text className="text-sm text-zinc-500 dark:text-zinc-400">{preference}</Text>
              </View>
              <View className="flex-row items-center justify-between">
                <Text className="text-sm text-zinc-900 dark:text-white">Color scheme</Text>
                <Text className="text-sm text-zinc-500 dark:text-zinc-400">{colorScheme}</Text>
              </View>
              <View className="flex-row items-center justify-between">
                <Text className="text-sm text-zinc-900 dark:text-white">Viewport</Text>
                <Text className="text-sm text-zinc-500 dark:text-zinc-400">
                  {viewport ? `${Math.round(viewport.width)} × ${Math.round(viewport.height)}` : 'unknown'}
                </Text>
              </View>
              <View className="flex-row items-center justify-between">
                <Text className="text-sm text-zinc-900 dark:text-white">Reduced motion</Text>
                <Text className="text-sm text-zinc-500 dark:text-zinc-400">
                  {reducedMotion ? 'reduce' : 'no-preference'}
                </Text>
              </View>
            </View>
          </View>
        </ScrollViewContent>
      </ScrollView>
    </View>
  )
}
