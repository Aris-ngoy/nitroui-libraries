/** @jsxImportSource nitrowind */

import { type StackNavigationProp, useNavigation } from 'nitro-ui-navigation'
import { ScrollView, ScrollViewContent, Text, View } from 'nitro-ui-renderer'
import { useTap } from '../../inspector'
import { useScreenInsets } from '../../screenInsets'
import { SAMPLE_PRESETS, type SamplePreset, type TaskRowState, useDownloads } from './DownloadsContext'
import type { DownloadsStackParamList } from './DownloadsNavigator'
import { useUploads } from './UploadsContext'
import { ActionButton, CARD_CLASS, formatBytes, SectionTitle, stateBadgeClass } from './ui'

type Nav = StackNavigationProp<DownloadsStackParamList, 'DownloadsHome'>

function StatPill({ value, label }: { value: string; label: string }) {
  return (
    <View className="flex-1 items-center gap-0.5 rounded-xl border border-zinc-200 bg-white px-2 py-2.5 dark:border-zinc-800 dark:bg-zinc-900">
      <Text className="text-lg font-bold text-zinc-900 dark:text-white">{value}</Text>
      <Text className="text-[11px] text-zinc-500 dark:text-zinc-400">{label}</Text>
    </View>
  )
}

function ScreenLinkTile({
  title,
  subtitle,
  badge,
  onPress,
}: {
  title: string
  subtitle: string
  badge?: string
  onPress: () => void
}) {
  const tap = useTap(onPress)
  return (
    <View
      gestureRecognizers={tap}
      className="flex-row items-center justify-between rounded-2xl border border-zinc-200 bg-white px-4 py-3.5 dark:border-zinc-800 dark:bg-zinc-900"
    >
      <View className="flex-1 gap-0.5">
        <Text className="text-sm font-semibold text-zinc-900 dark:text-white">{title}</Text>
        <Text className="text-xs text-zinc-500 dark:text-zinc-400">{subtitle}</Text>
      </View>
      <View className="flex-row items-center gap-2">
        {badge ? (
          <View className="rounded-full bg-indigo-100 px-2 py-0.5 dark:bg-indigo-950">
            <Text className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">{badge}</Text>
          </View>
        ) : null}
        <Text className="text-base font-semibold text-zinc-400">›</Text>
      </View>
    </View>
  )
}

function DownloadCard({
  preset,
  row,
  onStart,
  onPause,
  onResume,
  onStop,
  onInspect,
}: {
  preset?: SamplePreset
  row?: TaskRowState
  onStart?: () => void
  onPause: () => void
  onResume: () => void
  onStop: () => void
  onInspect: () => void
}) {
  const title = row?.label ?? preset?.label ?? 'Download'
  const url = row?.url ?? preset?.url ?? ''
  const state = row?.state ?? 'IDLE'
  const pct = row ? Math.round(Math.max(0, row.percent) * 100) : 0
  const isDownloading = state === 'DOWNLOADING'
  const isPaused = state === 'PAUSED'
  const canStart = onStart && (!row || state === 'DONE' || state === 'FAILED' || state === 'STOPPED')

  return (
    <View className={CARD_CLASS}>
      <View className="flex-row items-center justify-between gap-2">
        <Text className="flex-1 text-base font-semibold text-zinc-900 dark:text-white">{title}</Text>
        <View className={stateBadgeClass(state)}>
          <Text className="text-xs font-semibold text-white">{state}</Text>
        </View>
      </View>

      {preset?.description ? (
        <Text className="text-xs text-zinc-500 dark:text-zinc-400">{preset.description}</Text>
      ) : null}
      <Text className="text-[11px] text-zinc-400 dark:text-zinc-500">{url}</Text>

      <View className="h-2 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
        <View
          className={
            state === 'DONE'
              ? 'h-full rounded-full bg-emerald-500'
              : state === 'FAILED'
                ? 'h-full rounded-full bg-rose-500'
                : 'h-full rounded-full bg-indigo-600 dark:bg-indigo-400'
          }
          layout={{ width: `${pct}%` }}
        />
      </View>

      <Text className="text-xs text-zinc-600 dark:text-zinc-300">
        {row ? `${formatBytes(row.bytesDownloaded)} / ${formatBytes(row.bytesTotal)} (${pct}%)` : 'Ready to download'}
      </Text>

      {row?.error ? <Text className="text-xs text-rose-600 dark:text-rose-400">{row.error}</Text> : null}

      <View className="flex-row gap-2">
        {canStart ? <ActionButton flex label={row ? 'Retry' : 'Download'} variant="primary" onPress={onStart} /> : null}
        {isDownloading ? <ActionButton flex label="Pause" onPress={onPause} /> : null}
        {isPaused ? <ActionButton flex label="Resume" variant="primary" onPress={onResume} /> : null}
        {isDownloading || isPaused ? <ActionButton flex label="Stop" variant="danger" onPress={onStop} /> : null}
        {row ? <ActionButton flex label="Details" onPress={onInspect} /> : null}
      </View>
    </View>
  )
}

export function DownloadsHomeScreen() {
  const insets = useScreenInsets()
  const navigation = useNavigation<Nav>()
  const {
    rows,
    orderedIds,
    events,
    statusMessage,
    startPreset,
    pauseTask,
    resumeTask,
    stopTask,
    pauseAllTasks,
    resumeAllTasks,
    stopAllTasks,
    reattachExisting,
  } = useDownloads()
  const uploads = useUploads()

  const allRows = Object.values(rows)
  const activeCount = allRows.filter((r) => r.state === 'DOWNLOADING' || r.state === 'PAUSED').length
  const doneCount = allRows.filter((r) => r.state === 'DONE').length
  const failedCount = allRows.filter((r) => r.state === 'FAILED').length

  const customRows = orderedIds.map((id) => rows[id]).filter((row): row is TaskRowState => Boolean(row?.isCustom))

  return (
    <View
      className="flex-1 bg-zinc-50 dark:bg-zinc-950 premium:bg-stone-950 ocean:bg-teal-50/40"
      layout={{ paddingTop: insets.rootTop }}
    >
      <ScrollView contentInsetAdjustmentBehavior="never">
        <ScrollViewContent
          className="gap-5 px-5"
          layout={{ paddingTop: insets.contentTop + 16, paddingBottom: insets.bottom + 24 }}
        >
          <View className="gap-1">
            <Text className="text-3xl font-bold text-zinc-900 dark:text-white">Downloads</Text>
            <Text className="text-sm text-zinc-500 dark:text-zinc-400">{statusMessage}</Text>
          </View>

          <View className="flex-row gap-2.5">
            <StatPill value={String(activeCount)} label="Active" />
            <StatPill value={String(doneCount)} label="Done" />
            <StatPill value={String(failedCount)} label="Failed" />
            <StatPill value={String(events.length)} label="Events" />
          </View>

          <View className="gap-2">
            <SectionTitle>SAMPLE SCREENS</SectionTitle>
            <ScreenLinkTile
              title="Custom Download"
              subtitle="Headers, redirects, data protection, network & notification group"
              onPress={() => navigation.navigate('CustomDownload')}
            />
            <ScreenLinkTile
              title="Uploads"
              subtitle="Raw, multipart form-data & S3-style part uploads"
              badge={uploads.orderedIds.length > 0 ? String(uploads.orderedIds.length) : undefined}
              onPress={() => navigation.navigate('Uploads')}
            />
            <ScreenLinkTile
              title="Settings & Storage"
              subtitle="Notifications, grouping, data protection, throttling & paths"
              onPress={() => navigation.navigate('DownloaderSettings')}
            />
            <ScreenLinkTile
              title="Live Event Log"
              subtitle="Download & upload events, plus the sanitized logCallback output"
              badge={String(events.length)}
              onPress={() => navigation.navigate('DownloadLogs')}
            />
          </View>

          <View className={CARD_CLASS}>
            <SectionTitle>SESSION CONTROLS</SectionTitle>
            <View className="flex-row gap-2">
              <ActionButton flex label="Pause All" onPress={() => void pauseAllTasks()} />
              <ActionButton flex label="Resume All" onPress={() => void resumeAllTasks()} />
              <ActionButton flex label="Stop All" variant="danger" onPress={() => void stopAllTasks()} />
            </View>
            <ActionButton label="Get Existing Downloads" onPress={() => void reattachExisting()} />
          </View>

          {customRows.length > 0 ? (
            <View className="gap-3">
              <SectionTitle>CUSTOM DOWNLOADS</SectionTitle>
              {customRows.map((row) => (
                <DownloadCard
                  key={row.id}
                  row={row}
                  onPause={() => void pauseTask(row.id)}
                  onResume={() => void resumeTask(row.id)}
                  onStop={() => void stopTask(row.id)}
                  onInspect={() => navigation.navigate('DownloadDetail', { taskId: row.id })}
                />
              ))}
            </View>
          ) : null}

          <View className="gap-3">
            <SectionTitle>SAMPLE TRANSFERS</SectionTitle>
            {SAMPLE_PRESETS.map((preset) => (
              <DownloadCard
                key={preset.id}
                preset={preset}
                row={rows[preset.id]}
                onStart={() => {
                  startPreset(preset)
                }}
                onPause={() => void pauseTask(preset.id)}
                onResume={() => void resumeTask(preset.id)}
                onStop={() => void stopTask(preset.id)}
                onInspect={() => navigation.navigate('DownloadDetail', { taskId: preset.id })}
              />
            ))}
          </View>
        </ScrollViewContent>
      </ScrollView>
    </View>
  )
}
