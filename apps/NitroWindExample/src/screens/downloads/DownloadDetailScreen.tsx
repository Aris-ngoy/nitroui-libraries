/** @jsxImportSource nitrowind */

import type { RouteProp } from '@react-navigation/core'
import { Platform } from 'nitro-ui-core'
import { useRoute } from 'nitro-ui-navigation'
import { ScrollView, ScrollViewContent, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { SAMPLE_PRESETS, useDownloads } from './DownloadsContext'
import type { DownloadsStackParamList } from './DownloadsNavigator'
import { ActionButton, CARD_CLASS, formatBytes, SectionTitle, stateBadgeClass } from './ui'

type DetailRoute = RouteProp<DownloadsStackParamList, 'DownloadDetail'>

function MetaRow({ label, value, last = false }: { label: string; value: string; last?: boolean }) {
  return (
    <View className="gap-1 py-2">
      <Text className="text-[11px] font-semibold text-zinc-400 dark:text-zinc-500">{label}</Text>
      <Text className="text-xs text-zinc-800 dark:text-zinc-200">{value}</Text>
      {!last ? <View className="mt-2 h-px bg-zinc-200 dark:bg-zinc-800" /> : null}
    </View>
  )
}

export function DownloadDetailScreen() {
  const insets = useSafeAreaInsets()
  const route = useRoute<DetailRoute>()
  const { taskId } = route.params
  const { rows, events, startPreset, pauseTask, resumeTask, stopTask, refreshTask, acknowledgeComplete } =
    useDownloads()

  const row = rows[taskId]
  const preset = SAMPLE_PRESETS.find((p) => p.id === taskId)
  const taskEvents = events.filter((e) => e.taskId === taskId)

  if (!row) {
    return (
      <View className="flex-1 items-center justify-center bg-zinc-50 p-6 dark:bg-zinc-950">
        <Text className="text-sm text-zinc-500 dark:text-zinc-400">{`No download record for "${taskId}".`}</Text>
      </View>
    )
  }

  const pct = Math.round(Math.max(0, row.percent) * 100)
  const isDownloading = row.state === 'DOWNLOADING'
  const isPaused = row.state === 'PAUSED'

  return (
    <View className="flex-1 bg-zinc-50 dark:bg-zinc-950 premium:bg-stone-950 ocean:bg-teal-50/40">
      <ScrollView contentInsetAdjustmentBehavior="never">
        <ScrollViewContent
          className="gap-5 px-5"
          layout={{ paddingTop: Platform.OS === 'ios' ? insets.top + 16 : 16, paddingBottom: insets.bottom + 24 }}
        >
          <View className={CARD_CLASS}>
            <View className="flex-row items-center justify-between gap-2">
              <Text className="flex-1 text-lg font-bold text-zinc-900 dark:text-white">{row.label}</Text>
              <View className={stateBadgeClass(row.state)}>
                <Text className="text-xs font-semibold text-white">{row.state}</Text>
              </View>
            </View>

            <View className="h-3 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
              <View
                className={
                  row.state === 'DONE'
                    ? 'h-full rounded-full bg-emerald-500'
                    : row.state === 'FAILED'
                      ? 'h-full rounded-full bg-rose-500'
                      : 'h-full rounded-full bg-indigo-600 dark:bg-indigo-400'
                }
                layout={{ width: `${pct}%` }}
              />
            </View>

            <View className="flex-row items-center justify-between">
              <Text className="text-xs font-medium text-zinc-600 dark:text-zinc-300">
                {`${formatBytes(row.bytesDownloaded)} / ${formatBytes(row.bytesTotal)}`}
              </Text>
              <Text className="text-xs font-bold text-indigo-600 dark:text-indigo-400">{`${pct}%`}</Text>
            </View>

            {row.error ? <Text className="text-xs text-rose-600 dark:text-rose-400">{row.error}</Text> : null}

            <View className="flex-row gap-2">
              {isDownloading ? <ActionButton flex label="Pause" onPress={() => void pauseTask(row.id)} /> : null}
              {isPaused ? (
                <ActionButton flex label="Resume" variant="primary" onPress={() => void resumeTask(row.id)} />
              ) : null}
              {isDownloading || isPaused ? (
                <ActionButton flex label="Stop" variant="danger" onPress={() => void stopTask(row.id)} />
              ) : null}
              {preset && (row.state === 'DONE' || row.state === 'FAILED' || row.state === 'STOPPED') ? (
                <ActionButton flex label="Download Again" variant="primary" onPress={() => startPreset(preset)} />
              ) : null}
            </View>

            <View className="flex-row gap-2">
              <ActionButton flex label="Refresh Snapshot" onPress={() => void refreshTask(row.id)} />
              <ActionButton flex label="completeHandler()" onPress={() => acknowledgeComplete(row.id)} />
            </View>
          </View>

          <View className={CARD_CLASS}>
            <SectionTitle>TASK SNAPSHOT</SectionTitle>
            <MetaRow label="TASK ID" value={row.id} />
            <MetaRow label="URL" value={row.url || '—'} />
            <MetaRow label="DESTINATION" value={row.location ?? row.destination ?? '—'} />
            <MetaRow label="HTTP STATUS" value={row.httpStatus !== undefined ? String(row.httpStatus) : '—'} />
            <MetaRow label="METADATA" value={row.metadata ? JSON.stringify(row.metadata) : '—'} last />
          </View>

          <View className={CARD_CLASS}>
            <SectionTitle>{`TASK EVENTS (${taskEvents.length})`}</SectionTitle>
            {taskEvents.length === 0 ? (
              <Text className="text-xs text-zinc-500 dark:text-zinc-400">No events recorded for this task yet.</Text>
            ) : (
              <View className="gap-2">
                {taskEvents.slice(0, 25).map((entry) => (
                  <View
                    key={entry.seq}
                    className="gap-0.5 rounded-xl border border-zinc-200 bg-zinc-50 p-2.5 dark:border-zinc-800 dark:bg-zinc-950"
                  >
                    <View className="flex-row items-center justify-between">
                      <Text className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">{entry.type}</Text>
                      <Text className="text-[11px] text-zinc-400">{entry.timestamp}</Text>
                    </View>
                    <Text className="text-xs text-zinc-700 dark:text-zinc-300">{entry.summary}</Text>
                  </View>
                ))}
              </View>
            )}
          </View>
        </ScrollViewContent>
      </ScrollView>
    </View>
  )
}
