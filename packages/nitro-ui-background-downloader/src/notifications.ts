import type {
  NativeNotificationGroupingTexts,
  NativeNotificationGroupText,
  NativeNotificationsGrouping,
  NativeNotificationTexts,
  NotificationGroupingMode,
} from './specs/BackgroundDownloader.nitro'
import type {
  NotificationGroupingTexts,
  NotificationGroupText,
  NotificationsGroupingConfig,
  NotificationTexts,
} from './types'

/**
 * Android notification text defaults. `downloadTitle` has no default: native falls back to the
 * destination file name when neither `notificationTitle` nor `downloadTitle` is set.
 */
export const DEFAULT_NOTIFICATION_TEXTS: NativeNotificationTexts = {
  downloadStarting: 'Starting download…',
  downloadProgress: 'Downloading… {progress}%',
  downloadPaused: 'Download paused',
  downloadFinished: 'Download complete',
  downloadCancel: 'Cancel',
}

/** Group summary text defaults. */
export const DEFAULT_GROUPING_TEXTS: Required<Record<keyof NotificationGroupingTexts, string>> = {
  groupTitle: 'Transfers',
  groupText: '{count} in progress',
}

export const DEFAULT_GROUPING_MODE: NotificationGroupingMode = 'individual'

/**
 * Number of counts (`0` to `PLURALIZATION_RANGE - 1`) for which JS evaluates a pluralization
 * callback when `setConfig` runs. Native never calls back into JS: for a larger count it takes the
 * string computed for `100 + (count % 100)` and swaps that number for the real count. CLDR plural
 * rules for integers depend only on `n % 10` and `n % 100` above 100, so this keeps the grammatical
 * form right.
 */
export const PLURALIZATION_RANGE = 200

const NOTIFICATION_TEXT_KEYS = [
  'downloadTitle',
  'downloadStarting',
  'downloadProgress',
  'downloadPaused',
  'downloadFinished',
  'downloadCancel',
] as const satisfies readonly (keyof NotificationTexts)[]

const GROUPING_MODES = new Set<NotificationGroupingMode>(['individual', 'summaryOnly'])

/**
 * Replaces `{progress}` and `{count}` placeholders. Native Kotlin applies the same rules to the
 * templates it receives (`TransferNotificationConfig.formatTemplate`).
 */
export function formatNotificationTemplate(template: string, values: { progress?: number; count?: number }): string {
  let result = template
  if (values.progress !== undefined) {
    result = result.split('{progress}').join(String(Math.round(values.progress)))
  }
  if (values.count !== undefined) {
    result = result.split('{count}').join(String(values.count))
  }
  return result
}

function assertString(value: unknown, field: string): asserts value is string {
  if (typeof value !== 'string') {
    throw new Error(`${field} must be a string (received ${typeof value}).`)
  }
}

/** Merges notification text overrides over the current texts, validating every value. */
export function resolveNotificationTexts(
  current: NativeNotificationTexts,
  overrides: NotificationTexts,
): NativeNotificationTexts {
  const merged: NativeNotificationTexts = { ...current }
  for (const key of NOTIFICATION_TEXT_KEYS) {
    if (!(key in overrides)) continue
    const value = overrides[key]
    if (value === undefined) {
      if (key === 'downloadTitle') {
        delete merged.downloadTitle
      } else {
        merged[key] = DEFAULT_NOTIFICATION_TEXTS[key]
      }
      continue
    }
    assertString(value, `notificationTexts.${key}`)
    merged[key] = value
  }
  return merged
}

/**
 * Resolves a group text for the native bridge. A string becomes a `{count}` template. A function is
 * evaluated here, in JS, for every count below {@link PLURALIZATION_RANGE}.
 */
export function resolveGroupText(text: NotificationGroupText, field: string): NativeNotificationGroupText {
  if (typeof text === 'string') {
    return { pattern: text }
  }
  if (typeof text !== 'function') {
    throw new Error(`${field} must be a string or a (count: number) => string function.`)
  }
  const values: string[] = []
  for (let count = 0; count < PLURALIZATION_RANGE; count++) {
    const value: unknown = text(count)
    assertString(value, `${field}(${count})`)
    values.push(formatNotificationTemplate(value, { count }))
  }
  return { values }
}

function resolveGroupingTexts(
  current: NativeNotificationGroupingTexts | undefined,
  overrides: NotificationGroupingTexts | undefined,
): NativeNotificationGroupingTexts {
  const merged: NativeNotificationGroupingTexts = {
    groupTitle: current?.groupTitle ?? { pattern: DEFAULT_GROUPING_TEXTS.groupTitle },
    groupText: current?.groupText ?? { pattern: DEFAULT_GROUPING_TEXTS.groupText },
  }
  if (!overrides) return merged
  for (const key of ['groupTitle', 'groupText'] as const) {
    if (!(key in overrides)) continue
    const value = overrides[key]
    merged[key] =
      value === undefined
        ? { pattern: DEFAULT_GROUPING_TEXTS[key] }
        : resolveGroupText(value, `notificationsGrouping.texts.${key}`)
  }
  return merged
}

/** Merges grouping overrides over the current grouping config and fills every default. */
export function resolveNotificationsGrouping(
  current: NativeNotificationsGrouping | undefined,
  overrides: NotificationsGroupingConfig,
): NativeNotificationsGrouping {
  if (overrides.mode !== undefined && !GROUPING_MODES.has(overrides.mode)) {
    throw new Error(
      `notificationsGrouping.mode must be 'individual' or 'summaryOnly' (received "${String(overrides.mode)}").`,
    )
  }
  if (overrides.enabled !== undefined && typeof overrides.enabled !== 'boolean') {
    throw new Error('notificationsGrouping.enabled must be a boolean.')
  }
  return {
    enabled: overrides.enabled ?? current?.enabled ?? false,
    mode: overrides.mode ?? current?.mode ?? DEFAULT_GROUPING_MODE,
    texts: resolveGroupingTexts(current?.texts, overrides.texts),
  }
}

/** Trims an optional per-task notification string; blank values become `undefined`. */
export function normalizeOptionalText(value: string | undefined, field: string): string | undefined {
  if (value === undefined) return undefined
  assertString(value, field)
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}
