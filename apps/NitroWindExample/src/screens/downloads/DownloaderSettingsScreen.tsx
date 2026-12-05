/** @jsxImportSource nitrowind */

import { Platform } from 'nitro-ui-core'
import { type StackNavigationProp, useNavigation } from 'nitro-ui-navigation'
import { ScrollView, ScrollViewContent, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { useState } from 'react'
import {
  type DownloaderConfigState,
  IOS_DATA_PROTECTION_LEVELS,
  type NotificationGroupingChoice,
  useDownloads,
} from './DownloadsContext'
import type { DownloadsStackParamList } from './DownloadsNavigator'
import { NotificationPermissionCard } from './NotificationPermissionCard'
import { ActionButton, CARD_CLASS, PillOption, SectionTitle } from './ui'

const INTERVAL_OPTIONS = [100, 150, 250, 500] as const
const MIN_BYTES_OPTIONS = [0, 32 * 1024, 128 * 1024, 512 * 1024] as const
const CONCURRENCY_OPTIONS = [1, 2, 3, 4, 6] as const

type Nav = StackNavigationProp<DownloadsStackParamList, 'DownloaderSettings'>

function PathRow({ label, path, last = false }: { label: string; path: string; last?: boolean }) {
  return (
    <View className="gap-1 py-2">
      <Text className="text-[11px] font-semibold text-zinc-400 dark:text-zinc-500">{label}</Text>
      <Text className="text-xs text-zinc-800 dark:text-zinc-200">{path}</Text>
      {!last ? <View className="mt-2 h-px bg-zinc-200 dark:bg-zinc-800" /> : null}
    </View>
  )
}

function ToggleRow({
  label,
  offLabel = 'Off',
  onLabel = 'On',
  value,
  onChange,
  hint,
}: {
  label: string
  offLabel?: string
  onLabel?: string
  value: boolean
  onChange: (next: boolean) => void
  hint?: string
}) {
  return (
    <View className="gap-2">
      <Text className="text-xs font-medium text-zinc-600 dark:text-zinc-300">{label}</Text>
      <View className="flex-row gap-2">
        <PillOption label={offLabel} selected={!value} onPress={() => onChange(false)} />
        <PillOption label={onLabel} selected={value} onPress={() => onChange(true)} />
      </View>
      {hint ? <Text className="text-[11px] text-zinc-400 dark:text-zinc-500">{hint}</Text> : null}
    </View>
  )
}

const GROUPING_OPTIONS: readonly { value: NotificationGroupingChoice; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: 'individual', label: 'Individual' },
  { value: 'summaryOnly', label: 'Summary Only' },
]

export function DownloaderSettingsScreen() {
  const insets = useSafeAreaInsets()
  const navigation = useNavigation<Nav>()
  const { config, directories, applyConfig, reattachExisting } = useDownloads()

  const [draft, setDraft] = useState<DownloaderConfigState>(config)
  const [savedNotice, setSavedNotice] = useState<string | null>(null)

  const update = (patch: Partial<DownloaderConfigState>) => {
    setDraft((prev) => ({ ...prev, ...patch }))
    setSavedNotice(null)
  }

  const handleSave = () => {
    applyConfig(draft)
    setSavedNotice('Applied to native downloader session.')
  }

  return (
    <View className="flex-1 bg-zinc-50 dark:bg-zinc-950 premium:bg-stone-950 ocean:bg-teal-50/40">
      <ScrollView contentInsetAdjustmentBehavior="never">
        <ScrollViewContent
          className="gap-5 px-5"
          layout={{ paddingTop: Platform.OS === 'ios' ? insets.top + 16 : 16, paddingBottom: insets.bottom + 24 }}
        >
          <NotificationPermissionCard />

          <View className={CARD_CLASS}>
            <SectionTitle>GLOBAL CONFIGURATION</SectionTitle>

            <View className="gap-2">
              <Text className="text-xs font-medium text-zinc-600 dark:text-zinc-300">Progress Throttle Interval</Text>
              <View className="flex-row flex-wrap gap-2">
                {INTERVAL_OPTIONS.map((ms) => (
                  <PillOption
                    key={ms}
                    label={`${ms} ms`}
                    selected={draft.progressInterval === ms}
                    onPress={() => update({ progressInterval: ms })}
                  />
                ))}
              </View>
            </View>

            <View className="gap-2">
              <Text className="text-xs font-medium text-zinc-600 dark:text-zinc-300">Progress Min Bytes</Text>
              <View className="flex-row flex-wrap gap-2">
                {MIN_BYTES_OPTIONS.map((bytes) => (
                  <PillOption
                    key={bytes}
                    label={bytes === 0 ? '0 B' : `${bytes / 1024} KB`}
                    selected={draft.progressMinBytes === bytes}
                    onPress={() => update({ progressMinBytes: bytes })}
                  />
                ))}
              </View>
              <Text className="text-[11px] text-zinc-400 dark:text-zinc-500">
                A progress event needs this many new bytes as well as the interval, so small values give smooth bars and
                large ones fewer events.
              </Text>
            </View>

            <View className="gap-2">
              <Text className="text-xs font-medium text-zinc-600 dark:text-zinc-300">Max Parallel Downloads</Text>
              <View className="flex-row flex-wrap gap-2">
                {CONCURRENCY_OPTIONS.map((count) => (
                  <PillOption
                    key={count}
                    label={`${count}`}
                    selected={draft.maxParallelDownloads === count}
                    onPress={() => update({ maxParallelDownloads: count })}
                  />
                ))}
              </View>
            </View>

            <ToggleRow
              label="Default Cellular Access"
              offLabel="Wi-Fi Only"
              onLabel="Allow Cellular"
              value={draft.allowsCellularAccess}
              onChange={(allowsCellularAccess) => update({ allowsCellularAccess })}
              hint="Metered and roaming access follow this unless a task sets isAllowedOverMetered or isAllowedOverRoaming (Custom Download, Uploads)."
            />

            <ToggleRow
              label="iOS Discretionary Scheduling"
              offLabel="Immediate"
              onLabel="Discretionary"
              value={draft.isDiscretionary}
              onChange={(isDiscretionary) => update({ isDiscretionary })}
            />

            <ToggleRow
              label="Sanitized Diagnostic Logs (logCallback)"
              offLabel="Disabled"
              onLabel="Enabled"
              value={draft.isLogsEnabled}
              onChange={(isLogsEnabled) => update({ isLogsEnabled })}
              hint="Sends redacted library logs to the Diagnostics tab of the Live Event Log."
            />

            <ToggleRow
              label={Platform.OS === 'ios' ? 'Lock Screen Live Activity' : 'Live Update (lock screen and status bar)'}
              value={draft.liveActivityEnabled}
              onChange={(liveActivityEnabled) => update({ liveActivityEnabled })}
              hint={
                Platform.OS === 'ios'
                  ? 'Applies to downloads started afterwards. While the phone is locked the bar holds its last value until iOS wakes the app.'
                  : 'Applies to downloads started afterwards. Needs Android 16 QPR2 (API 36.1); older versions show the standard progress notification.'
              }
            />
          </View>

          <View className={CARD_CLASS}>
            <SectionTitle>ANDROID NOTIFICATIONS</SectionTitle>
            {Platform.OS !== 'android' ? (
              <Text className="text-[11px] text-zinc-400 dark:text-zinc-500">
                Android only: iOS ignores these settings.
              </Text>
            ) : null}
            <ToggleRow
              label="Transfer Notifications (showNotificationsEnabled)"
              value={draft.showNotificationsEnabled}
              onChange={(showNotificationsEnabled) => update({ showNotificationsEnabled })}
              hint="Off: only the silent minimal notification Android requires while a transfer runs."
            />
            <ToggleRow
              label="Cancel Action (showCancelAction)"
              value={draft.showCancelAction}
              onChange={(showCancelAction) => update({ showCancelAction })}
              hint="Cancel stops the task; it ends STOPPED and reports error -1."
            />
            <ToggleRow
              label="Completion Notification (showCompletionNotification)"
              value={draft.showCompletionNotification}
              onChange={(showCompletionNotification) => update({ showCompletionNotification })}
              hint="Tap to open the downloaded file. Not posted in Summary Only grouping."
            />
            <View className="gap-2">
              <Text className="text-xs font-medium text-zinc-600 dark:text-zinc-300">Notification Grouping</Text>
              <View className="flex-row flex-wrap gap-2">
                {GROUPING_OPTIONS.map((option) => (
                  <PillOption
                    key={option.value}
                    label={option.label}
                    selected={draft.notificationGrouping === option.value}
                    onPress={() => update({ notificationGrouping: option.value })}
                  />
                ))}
              </View>
              <Text className="text-[11px] text-zinc-400 dark:text-zinc-500">
                Groups downloads by their groupId (set one on Custom Download). Individual shows each transfer under the
                summary; Summary Only shows the summary alone.
              </Text>
            </View>
          </View>

          <View className={CARD_CLASS}>
            <SectionTitle>iOS DATA PROTECTION</SectionTitle>
            <View className="flex-row flex-wrap gap-2">
              {IOS_DATA_PROTECTION_LEVELS.map((level) => (
                <PillOption
                  key={level}
                  label={level}
                  selected={draft.iosDataProtection === level}
                  onPress={() => update({ iosDataProtection: level })}
                />
              ))}
            </View>
            <Text className="text-[11px] text-zinc-400 dark:text-zinc-500">
              {Platform.OS === 'ios'
                ? 'The file protection of finished downloads that set none. complete makes a file unreadable while the device is locked, so a download finishing on the lock screen can fail to save.'
                : 'iOS only: Android ignores this setting.'}
            </Text>
          </View>

          <ActionButton label="Apply Configuration" variant="primary" onPress={handleSave} />
          {savedNotice ? (
            <View className="flex-row items-center justify-between gap-2">
              <Text className="flex-1 text-xs text-emerald-600 dark:text-emerald-400">{savedNotice}</Text>
              {draft.isLogsEnabled ? (
                <ActionButton label="View Diagnostics" onPress={() => navigation.navigate('DownloadLogs')} />
              ) : null}
            </View>
          ) : null}

          <View className={CARD_CLASS}>
            <SectionTitle>STORAGE DIRECTORIES</SectionTitle>
            <PathRow label="DOCUMENTS" path={directories.documents} />
            <PathRow label="CACHES" path={directories.caches} />
            <PathRow label="TEMPORARY" path={directories.temporary} last />
          </View>

          <View className={CARD_CLASS}>
            <SectionTitle>NATIVE ENGINE</SectionTitle>
            <Text className="text-xs text-zinc-600 dark:text-zinc-300">
              {Platform.OS === 'ios'
                ? 'iOS uses URLSessionConfiguration.background with persistent resumeData and AppDelegate background wakeup handling.'
                : 'Android uses a coroutine-backed streaming downloader with HTTP Range (.part) resume, ConnectivityManager cellular guards, and persisted task state.'}
            </Text>
            <ActionButton
              label="Scan Persisted Tasks"
              onPress={() => {
                void reattachExisting().then((count) => setSavedNotice(`Reattached ${count} persisted task(s).`))
              }}
            />
          </View>
        </ScrollViewContent>
      </ScrollView>
    </View>
  )
}
