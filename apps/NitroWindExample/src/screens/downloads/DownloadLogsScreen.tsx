/** @jsxImportSource nitrowind */

import { Platform } from 'nitro-ui-core'
import { ScrollView, ScrollViewContent, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { useState } from 'react'
import { type DownloadLogEntry, useDownloads } from './DownloadsContext'
import { ActionButton, CARD_CLASS, PillOption, SectionTitle } from './ui'

type LogFilter = 'all' | 'lifecycle' | 'progress' | 'errors'

function badgeColor(type: DownloadLogEntry['type']): string {
  switch (type) {
    case 'done':
      return 'rounded-full bg-emerald-600 px-2 py-0.5'
    case 'error':
      return 'rounded-full bg-rose-600 px-2 py-0.5'
    case 'progress':
      return 'rounded-full bg-indigo-600 px-2 py-0.5'
    case 'begin':
      return 'rounded-full bg-sky-600 px-2 py-0.5'
    default:
      return 'rounded-full bg-amber-500 px-2 py-0.5'
  }
}

export function DownloadLogsScreen() {
  const insets = useSafeAreaInsets()
  const { events, clearEvents } = useDownloads()
  const [filter, setFilter] = useState<LogFilter>('all')

  const filtered = events.filter((entry) => {
    if (filter === 'all') return true
    if (filter === 'progress') return entry.type === 'progress'
    if (filter === 'errors') return entry.type === 'error'
    return entry.type === 'begin' || entry.type === 'done' || entry.type === 'stateChange'
  })

  return (
    <View className="flex-1 bg-zinc-50 dark:bg-zinc-950 premium:bg-stone-950 ocean:bg-teal-50/40">
      <ScrollView contentInsetAdjustmentBehavior="never">
        <ScrollViewContent
          className="gap-4 px-5"
          layout={{ paddingTop: Platform.OS === 'ios' ? insets.top + 16 : 16, paddingBottom: insets.bottom + 24 }}
        >
          <View className="flex-row flex-wrap gap-2">
            {(['all', 'lifecycle', 'progress', 'errors'] as const).map((option) => (
              <PillOption
                key={option}
                label={option.toUpperCase()}
                selected={filter === option}
                onPress={() => setFilter(option)}
              />
            ))}
          </View>

          <View className="flex-row items-center justify-between">
            <SectionTitle>{`SHOWING ${filtered.length} OF ${events.length} EVENTS`}</SectionTitle>
            <ActionButton label="Clear Log" onPress={clearEvents} />
          </View>

          {filtered.length === 0 ? (
            <View className={CARD_CLASS}>
              <Text className="text-sm text-zinc-500 dark:text-zinc-400">
                No matching events yet. Start a download from the Downloads screen to watch native callbacks arrive in
                real time.
              </Text>
            </View>
          ) : (
            <View className="gap-2.5">
              {filtered.map((entry) => (
                <View key={entry.seq} className={CARD_CLASS}>
                  <View className="flex-row items-center justify-between gap-2">
                    <View className="flex-row items-center gap-2">
                      <View className={badgeColor(entry.type)}>
                        <Text className="text-[11px] font-semibold text-white">{entry.type}</Text>
                      </View>
                      <Text className="text-xs font-semibold text-zinc-900 dark:text-white">{entry.taskId}</Text>
                    </View>
                    <Text className="text-[11px] text-zinc-400">{entry.timestamp}</Text>
                  </View>
                  <Text className="text-xs text-zinc-600 dark:text-zinc-300">{entry.summary}</Text>
                </View>
              ))}
            </View>
          )}
        </ScrollViewContent>
      </ScrollView>
    </View>
  )
}
