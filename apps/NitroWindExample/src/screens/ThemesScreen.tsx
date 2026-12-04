/** @jsxImportSource nitrowind */
import { ScrollView, ScrollViewContent, Text, TextInput, View } from 'nitro-ui-renderer'
import { cn, getNitroWind, ScopedTheme, setTheme, type ThemePreference, useTheme } from 'nitrowind'
import { DismissKeyboardView } from '../components/DismissKeyboardView'
import { DemoBlock, useTap } from '../inspector'
import { useScreenInsets } from '../screenInsets'

const TAB = 'Themes'

const PRIMARY_BUTTON_CLASS =
  'premium:bg-amber-500 ocean:bg-teal-600 items-center justify-center rounded-xl bg-indigo-600 px-4 py-3 dark:bg-indigo-500'
const SECONDARY_BUTTON_CLASS =
  'items-center justify-center rounded-xl border border-zinc-300 bg-white px-4 py-3 dark:border-zinc-700 dark:bg-zinc-900 premium:border-amber-500/50 premium:bg-amber-950/60 ocean:border-teal-300 ocean:bg-teal-50'
const PREVIEW_CARD_CLASS =
  'gap-2 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900 premium:border-amber-500/40 premium:bg-zinc-900 ocean:border-teal-200 ocean:bg-white'
const INPUT_CLASS =
  'rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 dark:border-zinc-700 dark:bg-zinc-900 premium:border-amber-500/50 premium:bg-zinc-900 ocean:border-teal-300 ocean:bg-teal-50/50'
const SETTINGS_CARD_CLASS =
  'rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900 premium:border-amber-500/30 ocean:border-teal-200'
const SCOPED_CARD_CLASS =
  'gap-3 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900 premium:border-amber-500/50 premium:bg-stone-950 ocean:border-teal-200 ocean:bg-white'

const THEME_LABELS: Record<string, string> = {
  system: 'System',
  light: 'Light',
  dark: 'Dark',
  premium: 'Premium',
  ocean: 'Ocean',
}

function ThemeOption({ option, selected }: { option: ThemePreference; selected: boolean }) {
  const tap = useTap(() => {
    void setTheme(option)
  })

  return (
    <View
      gestureRecognizers={tap}
      className={cn(
        'rounded-full border px-3.5 py-1.5',
        selected
          ? 'border-indigo-600 bg-indigo-600 dark:border-indigo-400 dark:bg-indigo-500 premium:border-amber-400 premium:bg-amber-500 ocean:border-teal-600 ocean:bg-teal-600'
          : 'border-zinc-300 bg-white dark:border-zinc-700 dark:bg-zinc-900 premium:border-amber-500/40 ocean:border-teal-200',
      )}
    >
      <Text
        className={cn(
          'text-xs font-semibold',
          selected
            ? 'text-white premium:text-zinc-950'
            : 'text-zinc-700 dark:text-zinc-200 premium:text-amber-200 ocean:text-teal-800',
        )}
      >
        {THEME_LABELS[option] ?? option}
      </Text>
    </View>
  )
}

function SettingsRow({ title, value, last = false }: { title: string; value: string; last?: boolean }) {
  return (
    <View className="px-4">
      <View className="flex-row items-center justify-between py-3.5">
        <Text className="text-sm font-medium text-zinc-900 dark:text-white">{title}</Text>
        <Text className="text-sm text-zinc-500 dark:text-zinc-400 premium:text-amber-300 ocean:text-teal-700">
          {value}
        </Text>
      </View>
      {!last ? <View className="h-px bg-zinc-200 dark:bg-zinc-800 premium:bg-amber-500/20 ocean:bg-teal-100" /> : null}
    </View>
  )
}

export function ThemesScreen() {
  const insets = useScreenInsets()
  const { theme, colorScheme, preference } = useTheme()
  const options: ThemePreference[] = ['system', ...(Object.keys(getNitroWind().themes) as ThemePreference[])]

  return (
    <DismissKeyboardView
      className="flex-1 bg-zinc-50 dark:bg-zinc-950 premium:bg-stone-950 ocean:bg-teal-50/40"
      layout={{ paddingTop: insets.rootTop }}
    >
      <ScrollView contentInsetAdjustmentBehavior="never">
        <ScrollViewContent
          className="gap-5 px-5"
          layout={{ paddingTop: insets.contentTop + 16, paddingBottom: insets.bottom + 24 }}
        >
          <View className="gap-1">
            <Text className="text-3xl font-bold text-zinc-900 dark:text-white">Themes</Text>
            <Text className="text-sm text-zinc-500 dark:text-zinc-400 premium:text-amber-200/80 ocean:text-teal-700">
              {`theme: ${theme} · colorScheme: ${colorScheme} · preference: ${preference}`}
            </Text>
          </View>

          <View className="gap-2">
            <Text className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">THEME PICKER</Text>
            <View className="flex-row flex-wrap gap-2">
              {options.map((option) => (
                <ThemeOption key={option} option={option} selected={preference === option} />
              ))}
            </View>
          </View>

          <View className="gap-3">
            <Text className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">PREVIEW</Text>

            <DemoBlock label="Primary button" tab={TAB} className={PRIMARY_BUTTON_CLASS}>
              <View className={PRIMARY_BUTTON_CLASS}>
                <Text className="text-sm font-semibold text-white premium:text-zinc-950">
                  Continue with {THEME_LABELS[theme] ?? theme}
                </Text>
              </View>
            </DemoBlock>

            <DemoBlock label="Secondary button" tab={TAB} className={SECONDARY_BUTTON_CLASS}>
              <View className={SECONDARY_BUTTON_CLASS}>
                <Text className="text-sm font-semibold text-zinc-900 dark:text-white premium:text-amber-300 ocean:text-teal-800">
                  Secondary action
                </Text>
              </View>
            </DemoBlock>

            <DemoBlock label="Themed card" tab={TAB} className={PREVIEW_CARD_CLASS}>
              <View className={PREVIEW_CARD_CLASS}>
                <View className="flex-row items-center justify-between">
                  <Text className="text-base font-semibold text-zinc-900 dark:text-white">Scheme + theme variants</Text>
                  <View className="rounded-full bg-indigo-100 px-2.5 py-0.5 dark:bg-indigo-950 premium:bg-amber-500/20 ocean:bg-teal-100">
                    <Text className="text-xs font-semibold text-indigo-700 dark:text-indigo-300 premium:text-amber-300 ocean:text-teal-800">
                      {colorScheme}
                    </Text>
                  </View>
                </View>
                <Text className="text-sm text-zinc-600 dark:text-zinc-400">
                  dark: and light: match the active theme&apos;s color scheme. Named variants like premium: and ocean:
                  override them wherever they appear.
                </Text>
              </View>
            </DemoBlock>

            <DemoBlock label="Themed input" tab={TAB} className={INPUT_CLASS}>
              <TextInput className={INPUT_CLASS} placeholder="Type a note in the active theme..." defaultValue="" />
            </DemoBlock>
          </View>

          <View className="gap-2">
            <Text className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">SETTINGS LIST</Text>
            <DemoBlock label="Settings list" tab={TAB} className={SETTINGS_CARD_CLASS}>
              <View className={SETTINGS_CARD_CLASS}>
                <SettingsRow title="Appearance" value={THEME_LABELS[preference] ?? preference} />
                <SettingsRow title="Active theme" value={THEME_LABELS[theme] ?? theme} />
                <SettingsRow title="Native chrome" value={colorScheme} last />
              </View>
            </DemoBlock>
          </View>

          <View className="gap-2">
            <Text className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">SCOPED THEME</Text>
            <DemoBlock label="ScopedTheme (premium)" tab={TAB} className={SCOPED_CARD_CLASS}>
              <ScopedTheme theme="premium">
                <View className={SCOPED_CARD_CLASS}>
                  <View className="flex-row items-center justify-between">
                    <Text className="text-base font-semibold text-zinc-900 dark:text-white">ScopedTheme: premium</Text>
                    <View className="rounded-full bg-indigo-100 px-2.5 py-0.5 dark:bg-indigo-950 premium:bg-amber-500/20">
                      <Text className="text-xs font-semibold text-indigo-700 dark:text-indigo-300 premium:text-amber-300">
                        premium
                      </Text>
                    </View>
                  </View>
                  <Text className="text-sm text-zinc-600 dark:text-zinc-400">
                    This box stays in the premium theme (dark scheme) even while the rest of the app is in light or
                    ocean, without changing native chrome.
                  </Text>
                  <View className="premium:bg-amber-500 items-center justify-center rounded-xl bg-indigo-600 px-3.5 py-2.5 dark:bg-indigo-500">
                    <Text className="text-xs font-semibold text-white premium:text-zinc-950">
                      Always rendered in Premium
                    </Text>
                  </View>
                </View>
              </ScopedTheme>
            </DemoBlock>
          </View>
        </ScrollViewContent>
      </ScrollView>
    </DismissKeyboardView>
  )
}
