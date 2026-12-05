/** @jsxImportSource nitrowind */

import type { DownloadPriority, IosDataProtection } from 'nitro-ui-background-downloader'
import { Platform } from 'nitro-ui-core'
import { type StackNavigationProp, useNavigation } from 'nitro-ui-navigation'
import { Keyboard, ScrollView, ScrollViewContent, Text, TextInput, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { useState } from 'react'
import { DismissKeyboardView } from '../../components/DismissKeyboardView'
import { IOS_DATA_PROTECTION_LEVELS, useDownloads } from './DownloadsContext'
import type { DownloadsStackParamList } from './DownloadsNavigator'
import { ActionButton, CARD_CLASS, INPUT_CLASS, PillOption, SectionTitle } from './ui'

type Nav = StackNavigationProp<DownloadsStackParamList, 'CustomDownload'>

interface QuickTemplate {
  readonly name: string
  readonly url: string
  readonly filename: string
  readonly headerKey: string
  readonly headerValue: string
}

const TEMPLATES: readonly QuickTemplate[] = [
  {
    name: 'JSON Payload',
    url: 'https://httpbin.org/json',
    filename: 'custom-payload.json',
    headerKey: 'X-Demo-Client',
    headerValue: 'NitroUI',
  },
  {
    name: 'Header Echo',
    url: 'https://httpbin.org/headers',
    filename: 'headers-echo.json',
    headerKey: 'Authorization',
    headerValue: 'Bearer demo-token-123',
  },
  {
    name: '1 MB File',
    url: 'https://proof.ovh.net/files/1Mb.dat',
    filename: 'custom-1mb.dat',
    headerKey: '',
    headerValue: '',
  },
  {
    name: '404 Error',
    url: 'https://httpbin.org/status/404',
    filename: 'error-404.bin',
    headerKey: '',
    headerValue: '',
  },
  {
    // Three redirects: fails with Max Redirects 0 or 1, completes with 5.
    name: 'Redirect ×3',
    url: 'https://httpbin.org/redirect/3',
    filename: 'redirected.json',
    headerKey: '',
    headerValue: '',
  },
  {
    // With diagnostic logs on, the Diagnostics tab shows the query values and the token as [REDACTED].
    name: 'Signed URL',
    url: 'https://httpbin.org/anything/report.json?X-Amz-Signature=demo-signature&token=demo-secret',
    filename: 'signed.json',
    headerKey: 'Authorization',
    headerValue: 'Bearer demo-secret-token',
  },
]

/** `undefined` follows the platform's own redirect limit. */
const REDIRECT_OPTIONS: readonly (number | undefined)[] = [undefined, 0, 1, 5]

const GROUP_OPTIONS = [
  { id: undefined, name: undefined, label: 'None' },
  { id: 'reports', name: 'Reports', label: 'Reports' },
  { id: 'media', name: 'Media', label: 'Media' },
] as const

type GroupOption = (typeof GROUP_OPTIONS)[number]

function NetworkOverride({
  label,
  value,
  onChange,
}: {
  label: string
  value: boolean | undefined
  onChange: (next: boolean | undefined) => void
}) {
  return (
    <View className="gap-2">
      <Text className="text-xs font-medium text-zinc-600 dark:text-zinc-300">{label}</Text>
      <View className="flex-row flex-wrap gap-2">
        <PillOption label="Cellular Policy" selected={value === undefined} onPress={() => onChange(undefined)} />
        <PillOption label="Allowed" selected={value === true} onPress={() => onChange(true)} />
        <PillOption label="Blocked" selected={value === false} onPress={() => onChange(false)} />
      </View>
    </View>
  )
}

export function CustomDownloadScreen() {
  const insets = useSafeAreaInsets()
  const navigation = useNavigation<Nav>()
  const { startCustomDownload } = useDownloads()

  const [formKey, setFormKey] = useState(0)
  const [url, setUrl] = useState(TEMPLATES[0].url)
  const [filename, setFilename] = useState(TEMPLATES[0].filename)
  const [headerKey, setHeaderKey] = useState(TEMPLATES[0].headerKey)
  const [headerValue, setHeaderValue] = useState(TEMPLATES[0].headerValue)
  const [priority, setPriority] = useState<DownloadPriority>('normal')
  const [directory, setDirectory] = useState<'documents' | 'caches'>('documents')
  const [allowsCellularAccess, setAllowsCellularAccess] = useState(true)
  const [liveActivity, setLiveActivity] = useState<boolean | undefined>(undefined)
  const [isAllowedOverMetered, setIsAllowedOverMetered] = useState<boolean | undefined>(undefined)
  const [isAllowedOverRoaming, setIsAllowedOverRoaming] = useState<boolean | undefined>(undefined)
  const [iosDataProtection, setIosDataProtection] = useState<IosDataProtection | undefined>(undefined)
  const [maxRedirects, setMaxRedirects] = useState<number | undefined>(undefined)
  const [group, setGroup] = useState<GroupOption>(GROUP_OPTIONS[0])
  const [validationError, setValidationError] = useState<string | null>(null)

  const applyTemplate = (template: QuickTemplate) => {
    setUrl(template.url)
    setFilename(template.filename)
    setHeaderKey(template.headerKey)
    setHeaderValue(template.headerValue)
    setFormKey((k) => k + 1)
    setValidationError(null)
  }

  const handleStart = () => {
    void Keyboard.dismiss()
    const trimmedUrl = url.trim()
    const trimmedFile = filename.trim() || `custom-${Date.now()}.bin`
    if (!trimmedUrl.startsWith('http://') && !trimmedUrl.startsWith('https://')) {
      setValidationError('Enter a valid http:// or https:// URL.')
      return
    }
    setValidationError(null)

    const headers: Record<string, string> = {}
    if (headerKey.trim().length > 0 && headerValue.trim().length > 0) {
      headers[headerKey.trim()] = headerValue.trim()
    }

    const id = `custom-${Date.now()}`
    const created = startCustomDownload({
      id,
      label: trimmedFile,
      url: trimmedUrl,
      filename: trimmedFile,
      directory,
      priority,
      allowsCellularAccess,
      headers: Object.keys(headers).length > 0 ? headers : undefined,
      liveActivity,
      isAllowedOverMetered,
      isAllowedOverRoaming,
      iosDataProtection,
      maxRedirects,
      groupId: group.id,
      groupName: group.name,
    })

    if (created) {
      navigation.navigate('DownloadDetail', { taskId: created.id })
    }
  }

  return (
    <DismissKeyboardView className="flex-1 bg-zinc-50 dark:bg-zinc-950 premium:bg-stone-950 ocean:bg-teal-50/40">
      <ScrollView contentInsetAdjustmentBehavior="never">
        <ScrollViewContent
          className="gap-5 px-5"
          layout={{ paddingTop: Platform.OS === 'ios' ? insets.top + 16 : 16, paddingBottom: insets.bottom + 24 }}
        >
          <View className="gap-2">
            <SectionTitle>QUICK TEMPLATES</SectionTitle>
            <View className="flex-row flex-wrap gap-2">
              {TEMPLATES.map((template) => (
                <PillOption
                  key={template.name}
                  label={template.name}
                  selected={url === template.url && filename === template.filename}
                  onPress={() => applyTemplate(template)}
                />
              ))}
            </View>
          </View>

          <View className={CARD_CLASS}>
            <SectionTitle>REQUEST</SectionTitle>
            <View className="gap-1.5">
              <Text className="text-xs font-medium text-zinc-600 dark:text-zinc-300">Download URL</Text>
              <TextInput
                key={`url-${formKey}`}
                className={INPUT_CLASS}
                defaultValue={url}
                placeholder="https://example.com/file.bin"
                onTextChanged={(change) => setUrl(change.text)}
              />
            </View>

            <View className="gap-1.5">
              <Text className="text-xs font-medium text-zinc-600 dark:text-zinc-300">Output Filename</Text>
              <TextInput
                key={`file-${formKey}`}
                className={INPUT_CLASS}
                defaultValue={filename}
                placeholder="download.bin"
                onTextChanged={(change) => setFilename(change.text)}
              />
            </View>

            <View className="gap-1.5">
              <Text className="text-xs font-medium text-zinc-600 dark:text-zinc-300">Custom Header (optional)</Text>
              <View className="flex-row gap-2">
                <TextInput
                  key={`hk-${formKey}`}
                  className={`${INPUT_CLASS} flex-1`}
                  defaultValue={headerKey}
                  placeholder="Header name"
                  onTextChanged={(change) => setHeaderKey(change.text)}
                />
                <TextInput
                  key={`hv-${formKey}`}
                  className={`${INPUT_CLASS} flex-1`}
                  defaultValue={headerValue}
                  placeholder="Header value"
                  onTextChanged={(change) => setHeaderValue(change.text)}
                />
              </View>
            </View>
          </View>

          <View className={CARD_CLASS}>
            <SectionTitle>TRANSFER OPTIONS</SectionTitle>

            <View className="gap-2">
              <Text className="text-xs font-medium text-zinc-600 dark:text-zinc-300">Priority</Text>
              <View className="flex-row gap-2">
                {(['high', 'normal', 'low'] as const).map((level) => (
                  <PillOption
                    key={level}
                    label={level.toUpperCase()}
                    selected={priority === level}
                    onPress={() => setPriority(level)}
                  />
                ))}
              </View>
            </View>

            <View className="gap-2">
              <Text className="text-xs font-medium text-zinc-600 dark:text-zinc-300">Destination Directory</Text>
              <View className="flex-row gap-2">
                <PillOption
                  label="Documents"
                  selected={directory === 'documents'}
                  onPress={() => setDirectory('documents')}
                />
                <PillOption label="Caches" selected={directory === 'caches'} onPress={() => setDirectory('caches')} />
              </View>
            </View>

            <View className="gap-2">
              <Text className="text-xs font-medium text-zinc-600 dark:text-zinc-300">Network Policy</Text>
              <View className="flex-row flex-wrap gap-2">
                <PillOption
                  label="Cellular Allowed"
                  selected={allowsCellularAccess}
                  onPress={() => setAllowsCellularAccess(true)}
                />
                <PillOption
                  label="Wi-Fi Only"
                  selected={!allowsCellularAccess}
                  onPress={() => setAllowsCellularAccess(false)}
                />
              </View>
            </View>

            <View className="gap-2">
              <Text className="text-xs font-medium text-zinc-600 dark:text-zinc-300">
                {Platform.OS === 'ios' ? 'Live Activity' : 'Live Update'}
              </Text>
              <View className="flex-row flex-wrap gap-2">
                <PillOption
                  label="Use Setting"
                  selected={liveActivity === undefined}
                  onPress={() => setLiveActivity(undefined)}
                />
                <PillOption label="On" selected={liveActivity === true} onPress={() => setLiveActivity(true)} />
                <PillOption label="Off" selected={liveActivity === false} onPress={() => setLiveActivity(false)} />
              </View>
            </View>

            <NetworkOverride
              label="Metered Networks (isAllowedOverMetered)"
              value={isAllowedOverMetered}
              onChange={setIsAllowedOverMetered}
            />
            <NetworkOverride
              label="Roaming (isAllowedOverRoaming)"
              value={isAllowedOverRoaming}
              onChange={setIsAllowedOverRoaming}
            />

            <View className="gap-2">
              <Text className="text-xs font-medium text-zinc-600 dark:text-zinc-300">Max Redirects</Text>
              <View className="flex-row flex-wrap gap-2">
                {REDIRECT_OPTIONS.map((option) => (
                  <PillOption
                    key={option ?? 'default'}
                    label={option === undefined ? 'Default' : String(option)}
                    selected={maxRedirects === option}
                    onPress={() => setMaxRedirects(option)}
                  />
                ))}
              </View>
            </View>

            <View className="gap-2">
              <Text className="text-xs font-medium text-zinc-600 dark:text-zinc-300">iOS Data Protection</Text>
              <View className="flex-row flex-wrap gap-2">
                <PillOption
                  label="Use Setting"
                  selected={iosDataProtection === undefined}
                  onPress={() => setIosDataProtection(undefined)}
                />
                {IOS_DATA_PROTECTION_LEVELS.map((level) => (
                  <PillOption
                    key={level}
                    label={level}
                    selected={iosDataProtection === level}
                    onPress={() => setIosDataProtection(level)}
                  />
                ))}
              </View>
            </View>

            <View className="gap-2">
              <Text className="text-xs font-medium text-zinc-600 dark:text-zinc-300">
                Android Notification Group (groupId / groupName)
              </Text>
              <View className="flex-row flex-wrap gap-2">
                {GROUP_OPTIONS.map((option) => (
                  <PillOption
                    key={option.label}
                    label={option.label}
                    selected={group.label === option.label}
                    onPress={() => setGroup(option)}
                  />
                ))}
              </View>
              <Text className="text-[11px] text-zinc-400 dark:text-zinc-500">
                Takes effect when Notification Grouping is on in Settings.
              </Text>
            </View>
          </View>

          {validationError ? <Text className="text-xs font-medium text-rose-600">{validationError}</Text> : null}

          <ActionButton label="Start Background Download" variant="primary" onPress={handleStart} />
        </ScrollViewContent>
      </ScrollView>
    </DismissKeyboardView>
  )
}
