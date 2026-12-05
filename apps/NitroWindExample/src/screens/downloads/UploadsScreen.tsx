/** @jsxImportSource nitrowind */

import type { UploadMethod } from 'nitro-ui-background-downloader'
import { Platform } from 'nitro-ui-core'
import { type StackNavigationProp, useNavigation } from 'nitro-ui-navigation'
import { ScrollView, ScrollViewContent, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { type ReactNode, useState } from 'react'
import type { DownloadsStackParamList } from './DownloadsNavigator'
import {
  type NetworkChoice,
  SOURCE_SIZES,
  type UploadDemo,
  type UploadDemoOptions,
  type UploadRowState,
  useUploads,
} from './UploadsContext'
import { ActionButton, CARD_CLASS, formatBytes, PillOption, SectionTitle, stateBadgeClass } from './ui'

type Nav = StackNavigationProp<DownloadsStackParamList, 'Uploads'>

const RAW_METHODS: readonly UploadMethod[] = ['POST', 'PUT', 'PATCH']
const PART_COUNTS = [2, 3, 4, 8] as const

function OptionGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View className="gap-2">
      <Text className="text-xs font-medium text-zinc-600 dark:text-zinc-300">{label}</Text>
      <View className="flex-row flex-wrap gap-2">{children}</View>
    </View>
  )
}

function NetworkPills({ value, onChange }: { value: NetworkChoice; onChange: (next: NetworkChoice) => void }) {
  return (
    <>
      <PillOption label="Cellular Policy" selected={value === undefined} onPress={() => onChange(undefined)} />
      <PillOption label="Allowed" selected={value === true} onPress={() => onChange(true)} />
      <PillOption label="Blocked" selected={value === false} onPress={() => onChange(false)} />
    </>
  )
}

export function UploadCard({
  row,
  onPause,
  onResume,
  onStop,
  onAcknowledge,
  onInspect,
}: {
  row: UploadRowState
  onPause: () => void
  onResume: () => void
  onStop: () => void
  onAcknowledge: () => void
  onInspect?: () => void
}) {
  const pct = Math.round(Math.max(0, row.percent) * 100)
  const isUploading = row.state === 'UPLOADING' || row.state === 'PENDING'
  const isPaused = row.state === 'PAUSED'
  const isFinished = row.state === 'DONE' || row.state === 'FAILED'
  const partsLine =
    row.uploadType === 'parts'
      ? `${row.parts?.length ?? 0}${row.partCount ? ` of ${row.partCount}` : ''} parts accepted`
      : undefined

  return (
    <View className={CARD_CLASS}>
      <View className="flex-row items-center justify-between gap-2">
        <Text className="flex-1 text-sm font-semibold text-zinc-900 dark:text-white">{row.label}</Text>
        <View className={stateBadgeClass(row.state)}>
          <Text className="text-xs font-semibold text-white">{row.state}</Text>
        </View>
      </View>
      <Text className="text-[11px] text-zinc-400 dark:text-zinc-500">{`${row.method} ${row.uploadType} · ${row.url}`}</Text>

      <View className="h-2 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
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

      <Text className="text-xs text-zinc-600 dark:text-zinc-300">
        {`${formatBytes(row.bytesUploaded)} / ${formatBytes(row.bytesTotal)} (${pct}%)${partsLine ? ` · ${partsLine}` : ''}`}
      </Text>
      {row.responseCode !== undefined ? (
        <Text className="text-xs text-zinc-600 dark:text-zinc-300">{`Response: HTTP ${row.responseCode}${row.responseHeaders?.etag ? ` · ETag ${row.responseHeaders.etag}` : ''}`}</Text>
      ) : null}
      {row.error ? <Text className="text-xs text-rose-600 dark:text-rose-400">{row.error}</Text> : null}

      <View className="flex-row gap-2">
        {isUploading ? <ActionButton flex label="Pause" onPress={onPause} /> : null}
        {isPaused || row.state === 'FAILED' ? (
          <ActionButton flex label="Resume" variant="primary" onPress={onResume} />
        ) : null}
        {isUploading || isPaused || row.state === 'FAILED' ? (
          <ActionButton flex label="Stop" variant="danger" onPress={onStop} />
        ) : null}
        {isFinished && !row.acknowledged ? <ActionButton flex label="Acknowledge" onPress={onAcknowledge} /> : null}
        {onInspect ? <ActionButton flex label="Details" onPress={onInspect} /> : null}
      </View>
      {isFinished && row.acknowledged ? (
        <Text className="text-[11px] text-emerald-600 dark:text-emerald-400">
          Acknowledged: the persisted response is cleared and won't reattach.
        </Text>
      ) : null}
    </View>
  )
}

export function UploadsScreen() {
  const insets = useSafeAreaInsets()
  const navigation = useNavigation<Nav>()
  const {
    rows,
    orderedIds,
    endpoint,
    serverReachable,
    source,
    statusMessage,
    setEndpoint,
    checkServer,
    prepareSource,
    startUpload,
    pauseUpload,
    resumeUpload,
    stopUpload,
    acknowledgeUpload,
    pauseAll,
    resumeAll,
    stopAll,
    reattachUploads,
  } = useUploads()

  const [sourceSize, setSourceSize] = useState(source.size)
  const [rawMethod, setRawMethod] = useState<UploadMethod>('POST')
  const [slowServer, setSlowServer] = useState(false)
  const [partCount, setPartCount] = useState<number>(4)
  const [metered, setMetered] = useState<NetworkChoice>(undefined)
  const [roaming, setRoaming] = useState<NetworkChoice>(undefined)

  const options: UploadDemoOptions = {
    rawMethod,
    slowServer,
    partCount,
    isAllowedOverMetered: metered,
    isAllowedOverRoaming: roaming,
  }
  const start = (demo: UploadDemo) => {
    const row = startUpload(demo, options)
    if (row) navigation.navigate('UploadDetail', { uploadId: row.id })
  }

  const sourceReady = source.status === 'ready'
  const sourceLine =
    source.status === 'ready'
      ? `${formatBytes(source.bytes ?? -1)} at ${source.path}`
      : source.status === 'preparing'
        ? `Downloading ${source.size.label}…`
        : source.status === 'failed'
          ? `Failed: ${source.error}`
          : 'No source file yet. Uploads read a local file, so download one first.'

  return (
    <View className="flex-1 bg-zinc-50 dark:bg-zinc-950 premium:bg-stone-950 ocean:bg-teal-50/40">
      <ScrollView contentInsetAdjustmentBehavior="never">
        <ScrollViewContent
          className="gap-5 px-5"
          layout={{ paddingTop: Platform.OS === 'ios' ? insets.top + 16 : 16, paddingBottom: insets.bottom + 24 }}
        >
          <Text className="text-sm text-zinc-500 dark:text-zinc-400">{statusMessage}</Text>

          <View className={CARD_CLASS}>
            <SectionTitle>ENDPOINT</SectionTitle>
            <View className="flex-row flex-wrap gap-2">
              <PillOption
                label="Local Test Server"
                selected={endpoint === 'local'}
                onPress={() => {
                  setEndpoint('local')
                  void checkServer()
                }}
              />
              <PillOption
                label="httpbin.org"
                selected={endpoint === 'httpbin'}
                onPress={() => setEndpoint('httpbin')}
              />
            </View>
            <Text className="text-[11px] text-zinc-400 dark:text-zinc-500">
              {endpoint === 'local'
                ? `127.0.0.1:8795 ${serverReachable === undefined ? '(checking…)' : serverReachable ? '· reachable' : '· not reachable'}. Start it with \`bun test-server/transfer-server.ts\` in apps/NitroWindExample${Platform.OS === 'android' ? ', then `adb reverse tcp:8795 tcp:8795`' : ''}. It returns checksum ETags for every part.`
                : 'No setup needed. Part responses carry a fixed demo ETag, and large echoes make long response bodies.'}
            </Text>
          </View>

          <View className={CARD_CLASS}>
            <SectionTitle>SOURCE FILE</SectionTitle>
            <View className="flex-row flex-wrap gap-2">
              {SOURCE_SIZES.map((size) => (
                <PillOption
                  key={size.bytes}
                  label={size.label}
                  selected={sourceSize.bytes === size.bytes}
                  onPress={() => setSourceSize(size)}
                />
              ))}
            </View>
            <Text className="text-xs text-zinc-600 dark:text-zinc-300">{sourceLine}</Text>
            <ActionButton
              label={
                sourceReady && source.size.bytes === sourceSize.bytes ? 'Download Source Again' : 'Prepare Source File'
              }
              onPress={() => void prepareSource(sourceSize)}
            />
          </View>

          <View className={CARD_CLASS}>
            <SectionTitle>UPLOAD OPTIONS</SectionTitle>
            <OptionGroup label="Raw Upload Method">
              {RAW_METHODS.map((method) => (
                <PillOption
                  key={method}
                  label={method}
                  selected={rawMethod === method}
                  onPress={() => setRawMethod(method)}
                />
              ))}
            </OptionGroup>
            <OptionGroup label="Part Count (S3-style part upload)">
              {PART_COUNTS.map((count) => (
                <PillOption
                  key={count}
                  label={`${count} parts`}
                  selected={partCount === count}
                  onPress={() => setPartCount(count)}
                />
              ))}
            </OptionGroup>
            {endpoint === 'local' ? (
              <OptionGroup label="Slow Server (time to pause mid-request or mid-part)">
                <PillOption label="Off" selected={!slowServer} onPress={() => setSlowServer(false)} />
                <PillOption label="On" selected={slowServer} onPress={() => setSlowServer(true)} />
              </OptionGroup>
            ) : null}
            <OptionGroup label="Metered Networks (isAllowedOverMetered)">
              <NetworkPills value={metered} onChange={setMetered} />
            </OptionGroup>
            <OptionGroup label="Roaming (isAllowedOverRoaming)">
              <NetworkPills value={roaming} onChange={setRoaming} />
            </OptionGroup>
          </View>

          <View className={CARD_CLASS}>
            <SectionTitle>START AN UPLOAD</SectionTitle>
            <ActionButton label={`Raw ${rawMethod} Upload`} variant="primary" onPress={() => start('raw')} />
            <ActionButton label="Multipart Form-Data Upload" variant="primary" onPress={() => start('multipart')} />
            <ActionButton label={`Part Upload (${partCount} parts)`} variant="primary" onPress={() => start('parts')} />
            {!sourceReady ? (
              <Text className="text-[11px] text-zinc-400 dark:text-zinc-500">Prepare a source file first.</Text>
            ) : null}
          </View>

          <View className={CARD_CLASS}>
            <SectionTitle>SESSION CONTROLS</SectionTitle>
            <View className="flex-row gap-2">
              <ActionButton flex label="Pause All" onPress={() => void pauseAll()} />
              <ActionButton flex label="Resume All" onPress={() => void resumeAll()} />
              <ActionButton flex label="Stop All" variant="danger" onPress={() => void stopAll()} />
            </View>
            <ActionButton label="Get Existing Uploads" onPress={() => void reattachUploads()} />
          </View>

          <View className="gap-3">
            <SectionTitle>{`UPLOADS (${orderedIds.length})`}</SectionTitle>
            {orderedIds.length === 0 ? (
              <Text className="text-xs text-zinc-500 dark:text-zinc-400">No uploads yet.</Text>
            ) : (
              orderedIds.map((id) => {
                const row = rows[id]
                if (!row) return null
                return (
                  <UploadCard
                    key={id}
                    row={row}
                    onPause={() => void pauseUpload(id)}
                    onResume={() => void resumeUpload(id)}
                    onStop={() => void stopUpload(id)}
                    onAcknowledge={() => acknowledgeUpload(id)}
                    onInspect={() => navigation.navigate('UploadDetail', { uploadId: id })}
                  />
                )
              })
            )}
          </View>
        </ScrollViewContent>
      </ScrollView>
    </View>
  )
}
