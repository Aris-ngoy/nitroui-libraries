/** @jsxImportSource nitrowind */

import { NotificationPermission, type NotificationPermissionStatus } from 'app-notificationpermission'
import { Platform } from 'nitro-ui-core'
import { Text, View } from 'nitro-ui-renderer'
import { cn } from 'nitrowind'
import { useEffect, useState } from 'react'
import { ActionButton, CARD_CLASS, SectionTitle } from './ui'

// Android 13+ grants POST_NOTIFICATIONS at runtime; the module reports `notRequired` below that.
// The example app posts no notifications on iOS.
const IS_ANDROID = Platform.OS === 'android'

/** Shows the system prompt the first time Downloads opens, while the permission was never asked for. */
export function useAskForNotificationPermission(): void {
  useEffect(() => {
    if (IS_ANDROID && NotificationPermission.status() === 'undetermined') {
      void NotificationPermission.request()
    }
  }, [])
}

const STATUS_LABEL: Record<NotificationPermissionStatus, string> = {
  granted: 'Allowed',
  undetermined: 'Not asked yet',
  denied: 'Denied',
  notRequired: 'Not required',
}

const STATUS_HINT: Record<NotificationPermissionStatus, string> = {
  granted: 'Downloads show a notification with their progress, also on the lock screen.',
  undetermined: 'Android asks before the app can show download notifications.',
  denied:
    'Downloads still run, without notifications. Android stops showing the prompt after two refusals; turn notifications on in the app settings instead.',
  notRequired: '',
}

/** Downloader Settings card: the POST_NOTIFICATIONS status, with ways to ask again or open the system settings. */
export function NotificationPermissionCard() {
  const [status, setStatus] = useState<NotificationPermissionStatus>(() =>
    IS_ANDROID ? NotificationPermission.status() : 'notRequired',
  )
  if (status === 'notRequired') return null

  return (
    <View className={CARD_CLASS}>
      <SectionTitle>NOTIFICATIONS</SectionTitle>
      <View className="flex-row items-center justify-between">
        <Text className="text-xs font-medium text-zinc-600 dark:text-zinc-300">Permission</Text>
        <View
          className={cn(
            'rounded-full px-2.5 py-0.5',
            status === 'granted' ? 'bg-emerald-600' : status === 'denied' ? 'bg-rose-600' : 'bg-zinc-400',
          )}
        >
          <Text className="text-xs font-semibold text-white">{STATUS_LABEL[status]}</Text>
        </View>
      </View>
      <Text className="text-[11px] text-zinc-400 dark:text-zinc-500">{STATUS_HINT[status]}</Text>
      {status !== 'granted' ? (
        <ActionButton
          label={status === 'denied' ? 'Ask Again' : 'Allow Notifications'}
          variant="primary"
          onPress={() => {
            void NotificationPermission.request().then(setStatus)
          }}
        />
      ) : null}
      <ActionButton
        label="Open Notification Settings"
        onPress={() => {
          void NotificationPermission.openSettings().then(setStatus)
        }}
      />
    </View>
  )
}
