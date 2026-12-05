/** @jsxImportSource nitrowind */

import { createStackNavigator } from 'nitro-ui-navigation'
import { CustomDownloadScreen } from './CustomDownloadScreen'
import { DownloadDetailScreen } from './DownloadDetailScreen'
import { DownloaderSettingsScreen } from './DownloaderSettingsScreen'
import { DownloadLogsScreen } from './DownloadLogsScreen'
import { DownloadsProvider } from './DownloadsContext'
import { DownloadsHomeScreen } from './DownloadsHomeScreen'
import { useAskForNotificationPermission } from './NotificationPermissionCard'
import { UploadDetailScreen } from './UploadDetailScreen'
import { UploadsProvider } from './UploadsContext'
import { UploadsScreen } from './UploadsScreen'

export type DownloadsStackParamList = {
  DownloadsHome: undefined
  CustomDownload: undefined
  DownloadDetail: { taskId: string }
  DownloaderSettings: undefined
  DownloadLogs: undefined
  Uploads: undefined
  UploadDetail: { uploadId: string }
}

const Stack = createStackNavigator<DownloadsStackParamList>()

export function DownloadsNavigator() {
  useAskForNotificationPermission()
  return (
    <DownloadsProvider>
      <UploadsProvider>
        <Stack.Navigator>
          <Stack.Screen
            name="DownloadsHome"
            component={DownloadsHomeScreen}
            options={{ headerShown: false, title: 'Downloads' }}
          />
          <Stack.Screen name="CustomDownload" component={CustomDownloadScreen} options={{ title: 'Custom Download' }} />
          <Stack.Screen name="DownloadDetail" component={DownloadDetailScreen} options={{ title: 'Task Details' }} />
          <Stack.Screen
            name="DownloaderSettings"
            component={DownloaderSettingsScreen}
            options={{ title: 'Settings & Storage' }}
          />
          <Stack.Screen name="DownloadLogs" component={DownloadLogsScreen} options={{ title: 'Event Log' }} />
          <Stack.Screen name="Uploads" component={UploadsScreen} options={{ title: 'Uploads' }} />
          <Stack.Screen name="UploadDetail" component={UploadDetailScreen} options={{ title: 'Upload Details' }} />
        </Stack.Navigator>
      </UploadsProvider>
    </DownloadsProvider>
  )
}
