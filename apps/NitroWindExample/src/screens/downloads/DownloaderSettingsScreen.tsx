/** @jsxImportSource nitrowind */

import { Platform } from 'nitro-ui-core'
import { ScrollView, ScrollViewContent, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { useState } from 'react'
import { useDownloads } from './DownloadsContext'
import { NotificationPermissionCard } from './NotificationPermissionCard'
import { ActionButton, CARD_CLASS, PillOption, SectionTitle } from './ui'

const INTERVAL_OPTIONS = [100, 150, 250, 500] as const
const MIN_BYTES_OPTIONS = [0, 32 * 1024, 128 * 1024, 512 * 1024] as const
const CONCURRENCY_OPTIONS = [1, 2, 3, 4, 6] as const

function PathRow({ label, path, last = false }: { label: string; path: string; last?: boolean }) {
  return (
    <View className="gap-1 py-2">
      <Text className="text-[11px] font-semibold text-zinc-400 dark:text-zinc-500">{label}</Text>
      <Text className="text-xs text-zinc-800 dark:text-zinc-200">{path}</Text>
      {!last ? <View className="mt-2 h-px bg-zinc-200 dark:bg-zinc-800" /> : null}
    </View>
  )
}

export function DownloaderSettingsScreen() {
  const insets = useSafeAreaInsets()
  const { config, directories, applyConfig, reattachExisting } = useDownloads()

  const [progressInterval, setProgressInterval] = useState(config.progressInterval)
  const [progressMinBytes, setProgressMinBytes] = useState(config.progressMinBytes)
  const [maxParallelDownloads, setMaxParallelDownloads] = useState(config.maxParallelDownloads)
  const [allowsCellularAccess, setAllowsCellularAccess] = useState(config.allowsCellularAccess)
  const [isDiscretionary, setIsDiscretionary] = useState(config.isDiscretionary)
  const [isLogsEnabled, setIsLogsEnabled] = useState(config.isLogsEnabled)
  const [liveActivityEnabled, setLiveActivityEnabled] = useState(config.liveActivityEnabled)
  const [savedNotice, setSavedNotice] = useState<string | null>(null)

  const handleSave = () => {
    applyConfig({
      progressInterval,
      progressMinBytes,
      maxParallelDownloads,
      allowsCellularAccess,
      isDiscretionary,
      isLogsEnabled,
      liveActivityEnabled,
    })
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
                    selected={progressInterval === ms}
                    onPress={() => {
                      setProgressInterval(ms)
                      setSavedNotice(null)
                    }}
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
                    selected={progressMinBytes === bytes}
                    onPress={() => {
                      setProgressMinBytes(bytes)
                      setSavedNotice(null)
                    }}
                  />
                ))}
              </View>
            </View>

            <View className="gap-2">
              <Text className="text-xs font-medium text-zinc-600 dark:text-zinc-300">Max Parallel Downloads</Text>
              <View className="flex-row flex-wrap gap-2">
                {CONCURRENCY_OPTIONS.map((count) => (
                  <PillOption
                    key={count}
                    label={`${count}`}
                    selected={maxParallelDownloads === count}
                    onPress={() => {
                      setMaxParallelDownloads(count)
                      setSavedNotice(null)
                    }}
                  />
                ))}
              </View>
            </View>

            <View className="gap-2">
              <Text className="text-xs font-medium text-zinc-600 dark:text-zinc-300">Default Cellular Access</Text>
              <View className="flex-row gap-2">
                <PillOption
                  label="Allow Cellular"
                  selected={allowsCellularAccess}
                  onPress={() => {
                    setAllowsCellularAccess(true)
                    setSavedNotice(null)
                  }}
                />
                <PillOption
                  label="Wi-Fi Only"
                  selected={!allowsCellularAccess}
                  onPress={() => {
                    setAllowsCellularAccess(false)
                    setSavedNotice(null)
                  }}
                />
              </View>
            </View>

            <View className="gap-2">
              <Text className="text-xs font-medium text-zinc-600 dark:text-zinc-300">iOS Discretionary Scheduling</Text>
              <View className="flex-row gap-2">
                <PillOption
                  label="Immediate"
                  selected={!isDiscretionary}
                  onPress={() => {
                    setIsDiscretionary(false)
                    setSavedNotice(null)
                  }}
                />
                <PillOption
                  label="Discretionary"
                  selected={isDiscretionary}
                  onPress={() => {
                    setIsDiscretionary(true)
                    setSavedNotice(null)
                  }}
                />
              </View>
            </View>

            <View className="gap-2">
              <Text className="text-xs font-medium text-zinc-600 dark:text-zinc-300">Sanitized Diagnostic Logs</Text>
              <View className="flex-row gap-2">
                <PillOption
                  label="Disabled"
                  selected={!isLogsEnabled}
                  onPress={() => {
                    setIsLogsEnabled(false)
                    setSavedNotice(null)
                  }}
                />
                <PillOption
                  label="Enabled"
                  selected={isLogsEnabled}
                  onPress={() => {
                    setIsLogsEnabled(true)
                    setSavedNotice(null)
                  }}
                />
              </View>
            </View>

            <View className="gap-2">
              <Text className="text-xs font-medium text-zinc-600 dark:text-zinc-300">
                {Platform.OS === 'ios' ? 'Lock Screen Live Activity' : 'Live Update (lock screen and status bar)'}
              </Text>
              <View className="flex-row gap-2">
                <PillOption
                  label="Off"
                  selected={!liveActivityEnabled}
                  onPress={() => {
                    setLiveActivityEnabled(false)
                    setSavedNotice(null)
                  }}
                />
                <PillOption
                  label="On"
                  selected={liveActivityEnabled}
                  onPress={() => {
                    setLiveActivityEnabled(true)
                    setSavedNotice(null)
                  }}
                />
              </View>
              <Text className="text-[11px] text-zinc-400 dark:text-zinc-500">
                {Platform.OS === 'ios'
                  ? 'Applies to downloads started afterwards. While the phone is locked the bar holds its last value until iOS wakes the app.'
                  : 'Applies to downloads started afterwards. Needs Android 16 QPR2 (API 36.1); older versions show the standard progress notification.'}
              </Text>
            </View>

            <ActionButton label="Apply Configuration" variant="primary" onPress={handleSave} />
            {savedNotice ? <Text className="text-xs text-emerald-600 dark:text-emerald-400">{savedNotice}</Text> : null}
          </View>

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
