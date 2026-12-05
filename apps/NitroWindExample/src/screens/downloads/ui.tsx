/** @jsxImportSource nitrowind */

import type { DownloadState, UploadState } from 'nitro-ui-background-downloader'
import { Platform } from 'nitro-ui-core'
import { Text, View } from 'nitro-ui-renderer'
import { cn } from 'nitrowind'
import { useTap } from '../../inspector'

export const CARD_CLASS =
  'gap-3 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900 premium:border-amber-500/40 ocean:border-teal-200'

export const PRIMARY_BUTTON_CLASS =
  'items-center justify-center rounded-xl bg-indigo-600 px-3 py-2.5 dark:bg-indigo-500 premium:bg-amber-500 ocean:bg-teal-600'

export const SECONDARY_BUTTON_CLASS =
  'items-center justify-center rounded-xl border border-zinc-300 bg-zinc-100 px-3 py-2.5 dark:border-zinc-700 dark:bg-zinc-800'

export const DANGER_BUTTON_CLASS = 'items-center justify-center rounded-xl bg-rose-600 px-3 py-2.5 dark:bg-rose-500'

export const INPUT_CLASS =
  'rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-white'

export function formatBytes(bytes: number): string {
  if (bytes < 0) return 'Unknown'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function stateBadgeClass(state: DownloadState | UploadState | 'IDLE'): string {
  switch (state) {
    case 'DONE':
      return 'rounded-full bg-emerald-600 px-2.5 py-0.5'
    case 'DOWNLOADING':
    case 'UPLOADING':
      return 'rounded-full bg-indigo-600 px-2.5 py-0.5'
    case 'PAUSED':
      return 'rounded-full bg-amber-500 px-2.5 py-0.5'
    case 'FAILED':
      return 'rounded-full bg-rose-600 px-2.5 py-0.5'
    case 'STOPPED':
      return 'rounded-full bg-zinc-500 px-2.5 py-0.5'
    default:
      return 'rounded-full bg-zinc-400 px-2.5 py-0.5'
  }
}

// On Android, the layout engine snaps a text's left and right edges to the pixel grid one at a time, so at some
// positions a shrink-wrapped label gets one pixel less than it measured and the TextView wraps it onto a hidden second
// line: the "On" pill showed "O" (#80). A trailing hair space adds about 3 px to the measured width. Android's line
// breaker lets trailing spaces hang past the edge, so the visible text always fits; android:text-center centers it
// without the space.
const HANGING_HAIR_SPACE = '\u200A'
const UNCLIPPED_LABEL_CLASS = 'android:text-center'

function unclippedLabel(label: string): string {
  return Platform.OS === 'android' ? label + HANGING_HAIR_SPACE : label
}

export function ActionButton({
  label,
  variant = 'secondary',
  flex = false,
  onPress,
}: {
  label: string
  variant?: 'primary' | 'secondary' | 'danger'
  flex?: boolean
  onPress: () => void
}) {
  const tap = useTap(onPress)
  const buttonClass =
    variant === 'primary' ? PRIMARY_BUTTON_CLASS : variant === 'danger' ? DANGER_BUTTON_CLASS : SECONDARY_BUTTON_CLASS

  return (
    <View gestureRecognizers={tap} className={cn(buttonClass, flex && 'flex-1')}>
      <Text
        className={cn(
          'text-xs font-semibold',
          UNCLIPPED_LABEL_CLASS,
          variant === 'primary'
            ? 'text-white premium:text-zinc-950'
            : variant === 'danger'
              ? 'text-white'
              : 'text-zinc-800 dark:text-zinc-100',
        )}
      >
        {unclippedLabel(label)}
      </Text>
    </View>
  )
}

export function PillOption({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const tap = useTap(onPress)
  return (
    <View
      gestureRecognizers={tap}
      className={cn(
        'rounded-full border px-3 py-1.5',
        selected
          ? 'border-indigo-600 bg-indigo-600 dark:border-indigo-400 dark:bg-indigo-500 premium:border-amber-400 premium:bg-amber-500 ocean:border-teal-600 ocean:bg-teal-600'
          : 'border-zinc-300 bg-white dark:border-zinc-700 dark:bg-zinc-900',
      )}
    >
      <Text
        className={cn(
          'text-xs font-semibold',
          UNCLIPPED_LABEL_CLASS,
          selected ? 'text-white premium:text-zinc-950' : 'text-zinc-700 dark:text-zinc-200',
        )}
      >
        {unclippedLabel(label)}
      </Text>
    </View>
  )
}

export function SectionTitle({ children }: { children: string }) {
  return <Text className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">{children}</Text>
}
