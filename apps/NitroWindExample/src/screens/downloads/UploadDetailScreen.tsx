/** @jsxImportSource nitrowind */

import type { RouteProp } from '@react-navigation/core'
import { Platform } from 'nitro-ui-core'
import { useRoute } from 'nitro-ui-navigation'
import { ScrollView, ScrollViewContent, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { useDownloads } from './DownloadsContext'
import type { DownloadsStackParamList } from './DownloadsNavigator'
import { useUploads } from './UploadsContext'
import { UploadCard } from './UploadsScreen'
import { ActionButton, CARD_CLASS, formatBytes, SectionTitle } from './ui'

type DetailRoute = RouteProp<DownloadsStackParamList, 'UploadDetail'>

/** Response bodies can be large echoes (httpbin returns the whole upload); show the start only. */
const BODY_PREVIEW_CHARS = 1200

function MetaRow({ label, value, last = false }: { label: string; value: string; last?: boolean }) {
  return (
    <View className="gap-1 py-2">
      <Text className="text-[11px] font-semibold text-zinc-400 dark:text-zinc-500">{label}</Text>
      <Text className="text-xs text-zinc-800 dark:text-zinc-200">{value}</Text>
      {!last ? <View className="mt-2 h-px bg-zinc-200 dark:bg-zinc-800" /> : null}
    </View>
  )
}

function preview(body: string | undefined): string {
  if (body === undefined) return '—'
  if (body.length <= BODY_PREVIEW_CHARS) return body
  return `${body.slice(0, BODY_PREVIEW_CHARS)}… (${body.length} characters)`
}

export function UploadDetailScreen() {
  const insets = useSafeAreaInsets()
  const route = useRoute<DetailRoute>()
  const { uploadId } = route.params
  const { events } = useDownloads()
  const { rows, pauseUpload, resumeUpload, stopUpload, refreshUpload, acknowledgeUpload } = useUploads()

  const row = rows[uploadId]
  const taskEvents = events.filter((entry) => entry.kind === 'upload' && entry.taskId === uploadId)

  if (!row) {
    return (
      <View className="flex-1 items-center justify-center bg-zinc-50 p-6 dark:bg-zinc-950">
        <Text className="text-sm text-zinc-500 dark:text-zinc-400">{`No upload record for "${uploadId}".`}</Text>
      </View>
    )
  }

  const headers = Object.entries(row.responseHeaders ?? {}).sort(([a], [b]) => a.localeCompare(b))

  return (
    <View className="flex-1 bg-zinc-50 dark:bg-zinc-950 premium:bg-stone-950 ocean:bg-teal-50/40">
      <ScrollView contentInsetAdjustmentBehavior="never">
        <ScrollViewContent
          className="gap-5 px-5"
          layout={{ paddingTop: Platform.OS === 'ios' ? insets.top + 16 : 16, paddingBottom: insets.bottom + 24 }}
        >
          <UploadCard
            row={row}
            onPause={() => void pauseUpload(row.id)}
            onResume={() => void resumeUpload(row.id)}
            onStop={() => void stopUpload(row.id)}
            onAcknowledge={() => acknowledgeUpload(row.id)}
          />

          <View className="flex-row gap-2">
            <ActionButton flex label="Refresh Snapshot" onPress={() => void refreshUpload(row.id)} />
            <ActionButton flex label="completeUploadHandler()" onPress={() => acknowledgeUpload(row.id)} />
          </View>

          {row.uploadType === 'parts' ? (
            <View className={CARD_CLASS}>
              <SectionTitle>{`ACCEPTED PARTS (${row.parts?.length ?? 0}${row.partCount ? ` OF ${row.partCount}` : ''})`}</SectionTitle>
              {row.parts && row.parts.length > 0 ? (
                row.parts.map((part) => (
                  <View
                    key={part.partNumber}
                    className="gap-0.5 rounded-xl border border-zinc-200 bg-zinc-50 p-2.5 dark:border-zinc-800 dark:bg-zinc-950"
                  >
                    <View className="flex-row items-center justify-between">
                      <Text className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">{`Part ${part.partNumber}`}</Text>
                      <Text className="text-[11px] text-zinc-400">{`HTTP ${part.responseCode} · ${formatBytes(part.bytes)}`}</Text>
                    </View>
                    <Text className="text-xs text-zinc-700 dark:text-zinc-300">{`ETag ${part.responseHeaders.etag ?? '—'}`}</Text>
                  </View>
                ))
              ) : (
                <Text className="text-xs text-zinc-500 dark:text-zinc-400">No part accepted yet.</Text>
              )}
              <Text className="text-[11px] text-zinc-400 dark:text-zinc-500">
                In part order, as S3 CompleteMultipartUpload expects them. Pausing keeps accepted parts; resuming skips
                them.
              </Text>
            </View>
          ) : null}

          <View className={CARD_CLASS}>
            <SectionTitle>RESPONSE</SectionTitle>
            <MetaRow label="STATUS" value={row.responseCode !== undefined ? `HTTP ${row.responseCode}` : '—'} />
            <MetaRow
              label="HEADERS"
              value={headers.length > 0 ? headers.map(([name, value]) => `${name}: ${value}`).join('\n') : '—'}
            />
            <MetaRow label="BODY" value={preview(row.responseBody)} last />
          </View>

          <View className={CARD_CLASS}>
            <SectionTitle>TASK SNAPSHOT</SectionTitle>
            <MetaRow label="TASK ID" value={row.id} />
            <MetaRow label="URL" value={row.url || '—'} />
            <MetaRow label="SOURCE" value={row.source} />
            <MetaRow label="METHOD · TYPE" value={`${row.method} · ${row.uploadType}`} />
            <MetaRow
              label="ERROR"
              value={row.error ? `${row.error}${row.errorCode !== undefined ? ` (${row.errorCode})` : ''}` : '—'}
            />
            <MetaRow label="METADATA" value={row.metadata ? JSON.stringify(row.metadata) : '—'} last />
          </View>

          <View className={CARD_CLASS}>
            <SectionTitle>{`TASK EVENTS (${taskEvents.length})`}</SectionTitle>
            {taskEvents.length === 0 ? (
              <Text className="text-xs text-zinc-500 dark:text-zinc-400">No events recorded for this upload yet.</Text>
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
