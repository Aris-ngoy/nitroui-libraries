/** @jsxImportSource nitrowind */

import { Platform } from 'nitro-ui-core'
import { ScrollView, ScrollViewContent, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { useState } from 'react'
import { type DownloadLogEntry, type TransferKind, useDownloads } from './DownloadsContext'
import { ActionButton, CARD_CLASS, PillOption, SectionTitle } from './ui'

type LogTab = 'events' | 'diagnostics'
type LogFilter = 'all' | 'lifecycle' | 'progress' | 'errors'
type KindFilter = 'all' | TransferKind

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

function EmptyCard({ children }: { children: string }) {
  return (
    <View className={CARD_CLASS}>
      <Text className="text-sm text-zinc-500 dark:text-zinc-400">{children}</Text>
    </View>
  )
}

function EventsTab() {
  const { events, clearEvents } = useDownloads()
  const [filter, setFilter] = useState<LogFilter>('all')
  const [kind, setKind] = useState<KindFilter>('all')

  const filtered = events.filter((entry) => {
    if (kind !== 'all' && entry.kind !== kind) return false
    if (filter === 'all') return true
    if (filter === 'progress') return entry.type === 'progress'
    if (filter === 'errors') return entry.type === 'error'
    return entry.type === 'begin' || entry.type === 'done' || entry.type === 'stateChange'
  })

  return (
    <>
      <View className="flex-row flex-wrap gap-2">
        {(['all', 'download', 'upload'] as const).map((option) => (
          <PillOption
            key={option}
            label={option === 'all' ? 'ALL TRANSFERS' : `${option.toUpperCase()}S`}
            selected={kind === option}
            onPress={() => setKind(option)}
          />
        ))}
      </View>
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
        <EmptyCard>
          No matching events yet. Start a download or an upload to watch native callbacks arrive in real time.
        </EmptyCard>
      ) : (
        <View className="gap-2.5">
          {filtered.map((entry) => (
            <View key={entry.seq} className={CARD_CLASS}>
              <View className="flex-row items-center justify-between gap-2">
                <View className="flex-1 flex-row items-center gap-2">
                  <View className={badgeColor(entry.type)}>
                    <Text className="text-[11px] font-semibold text-white">{entry.type}</Text>
                  </View>
                  <Text className="text-[11px] font-semibold text-zinc-400 dark:text-zinc-500">
                    {entry.kind === 'upload' ? '↑' : '↓'}
                  </Text>
                  <Text className="flex-1 text-xs font-semibold text-zinc-900 dark:text-white">{entry.taskId}</Text>
                </View>
                <Text className="text-[11px] text-zinc-400">{entry.timestamp}</Text>
              </View>
              <Text className="text-xs text-zinc-600 dark:text-zinc-300">{entry.summary}</Text>
            </View>
          ))}
        </View>
      )}
    </>
  )
}

function DiagnosticsTab() {
  const { config, diagnostics, applyConfig, clearDiagnostics } = useDownloads()

  return (
    <>
      <View className={CARD_CLASS}>
        <SectionTitle>logCallback INSPECTOR</SectionTitle>
        <Text className="text-xs text-zinc-600 dark:text-zinc-300">
          {config.isLogsEnabled
            ? 'Every line below is what the library passed to logCallback. URL query values, user info, bearer tokens and auth headers arrive as [REDACTED]; headers are listed by name only.'
            : 'Diagnostic logs are off. Turn them on to route the library logs here through setConfig({ isLogsEnabled, logCallback }).'}
        </Text>
        <View className="flex-row gap-2">
          <ActionButton
            flex
            label={config.isLogsEnabled ? 'Turn Logs Off' : 'Turn Logs On'}
            variant={config.isLogsEnabled ? 'secondary' : 'primary'}
            onPress={() => applyConfig({ ...config, isLogsEnabled: !config.isLogsEnabled })}
          />
          <ActionButton flex label="Clear" onPress={clearDiagnostics} />
        </View>
        <Text className="text-[11px] text-zinc-400 dark:text-zinc-500">
          Try Custom Download → Signed URL: its token and signature never reach the log.
        </Text>
      </View>

      <SectionTitle>{`${diagnostics.length} LOG LINES`}</SectionTitle>
      {diagnostics.length === 0 ? (
        <EmptyCard>No log lines yet.</EmptyCard>
      ) : (
        <View className="gap-2.5">
          {diagnostics.map((entry) => (
            <View key={entry.seq} className={CARD_CLASS}>
              <View className="flex-row items-center justify-between gap-2">
                <Text className="flex-1 text-xs font-semibold text-zinc-900 dark:text-white">{entry.message}</Text>
                <Text className="text-[11px] text-zinc-400">{entry.timestamp}</Text>
              </View>
              <Text className="text-[11px] text-zinc-400 dark:text-zinc-500">{entry.tag}</Text>
              {entry.details ? (
                <Text className="text-[11px] text-zinc-600 dark:text-zinc-300">{entry.details}</Text>
              ) : null}
            </View>
          ))}
        </View>
      )}
    </>
  )
}

export function DownloadLogsScreen() {
  const insets = useSafeAreaInsets()
  const { events, diagnostics } = useDownloads()
  const [tab, setTab] = useState<LogTab>('events')

  return (
    <View className="flex-1 bg-zinc-50 dark:bg-zinc-950 premium:bg-stone-950 ocean:bg-teal-50/40">
      <ScrollView contentInsetAdjustmentBehavior="never">
        <ScrollViewContent
          className="gap-4 px-5"
          layout={{ paddingTop: Platform.OS === 'ios' ? insets.top + 16 : 16, paddingBottom: insets.bottom + 24 }}
        >
          <View className="flex-row gap-2">
            <PillOption
              label={`Events (${events.length})`}
              selected={tab === 'events'}
              onPress={() => setTab('events')}
            />
            <PillOption
              label={`Diagnostics (${diagnostics.length})`}
              selected={tab === 'diagnostics'}
              onPress={() => setTab('diagnostics')}
            />
          </View>
          {tab === 'events' ? <EventsTab /> : <DiagnosticsTab />}
        </ScrollViewContent>
      </ScrollView>
    </View>
  )
}
