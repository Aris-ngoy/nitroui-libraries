/** @jsxImportSource nitrowind */
import { ScrollView, ScrollViewContent, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { cn, getCSSVariable, getNitroWind, setTheme, useTheme, type ThemePreference } from 'nitrowind'
import { DemoBlock, useTap } from '../inspector'

const TAB = 'Variables'

const HERO_CARD_CLASS =
  'gap-2 rounded-(--radius-card) border-(length:--card-border-w) border-(--surface-border) bg-(--surface) p-4'
const HEADING_CLASS = 'font-bold text-(length:--heading-size) text-(color:--ink)'
const SOLID_SWATCH_CLASS = 'items-center justify-center rounded-xl bg-(--brand) px-4 py-3'
const OPACITY_50_CLASS = 'items-center justify-center rounded-xl bg-(--brand)/50 px-4 py-3'
const OPACITY_ARB_CLASS = 'items-center justify-center rounded-xl bg-(--brand)/[0.3] px-4 py-3'
const OPACITY_VAR_CLASS = 'items-center justify-center rounded-xl bg-(--brand)/(--alpha-tint) px-4 py-3'
const ALIAS_FALLBACK_CLASS =
  'flex-row items-center justify-between rounded-xl border border-(--accent-alias)/50 bg-[var(--unset-surface,var(--surface))] px-4 py-3'

const THEME_LABELS: Record<string, string> = {
  system: 'System',
  light: 'Light',
  dark: 'Dark',
  premium: 'Premium',
  ocean: 'Ocean',
}

function ThemeChip({ option, selected }: { option: ThemePreference; selected: boolean }) {
  const tap = useTap(() => {
    void setTheme(option)
  })

  return (
    <View
      gestureRecognizers={tap}
      className={cn(
        'rounded-full border px-3.5 py-1.5',
        selected
          ? 'border-(--brand) bg-(--brand)'
          : 'border-zinc-300 bg-white dark:border-zinc-700 dark:bg-zinc-900',
      )}
    >
      <Text
        className={cn(
          'text-xs font-semibold',
          selected ? 'text-white premium:text-zinc-950' : 'text-zinc-700 dark:text-zinc-200',
        )}
      >
        {THEME_LABELS[option] ?? option}
      </Text>
    </View>
  )
}

function ReadoutRow({ name, value, last = false }: { name: string; value: string | undefined; last?: boolean }) {
  return (
    <View className="px-4">
      <View className="flex-row items-center justify-between py-3">
        <Text className="text-sm font-medium text-zinc-900 dark:text-white">{name}</Text>
        <Text className="text-sm text-zinc-500 dark:text-zinc-400">{value ?? 'undefined'}</Text>
      </View>
      {!last ? <View className="h-px bg-zinc-200 dark:bg-zinc-800" /> : null}
    </View>
  )
}

export function VariablesScreen() {
  const insets = useSafeAreaInsets()
  const { theme, preference } = useTheme()
  const options: ThemePreference[] = ['system', ...(Object.keys(getNitroWind().themes) as ThemePreference[])]

  const brand = getCSSVariable('--brand')
  const surface = getCSSVariable('--surface')
  const alias = getCSSVariable('--accent-alias')
  const radius = getCSSVariable('--radius-card')
  const alphaTint = getCSSVariable('--alpha-tint')

  return (
    <View className="flex-1 bg-zinc-50 dark:bg-zinc-950">
      <ScrollView contentInsetAdjustmentBehavior="never">
        <ScrollViewContent
          className="gap-5 px-5"
          layout={{ paddingTop: insets.top + 16, paddingBottom: insets.bottom + 24 }}
        >
          <View className="gap-1">
            <Text className="text-3xl font-bold text-zinc-900 dark:text-white">Variables</Text>
            <Text className="text-sm text-zinc-500 dark:text-zinc-400">
              {`Active theme: ${theme} · bg-(--x), type hints and /opacity forms`}
            </Text>
          </View>

          <View className="gap-2">
            <Text className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">SWITCH THEME</Text>
            <View className="flex-row flex-wrap gap-2">
              {options.map((option) => (
                <ThemeChip key={option} option={option} selected={preference === option} />
              ))}
            </View>
          </View>

          <View className="gap-3">
            <Text className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">TYPE HINTS &amp; SHORTHAND</Text>

            <DemoBlock label="Variable card" tab={TAB} className={HERO_CARD_CLASS}>
              <View className={HERO_CARD_CLASS}>
                <Text className={HEADING_CLASS}>Themed with CSS variables</Text>
                <Text className="text-sm text-(--ink)/[0.75]">
                  Switch themes above: --brand, --surface and --ink re-resolve without theme-name variants.
                </Text>
              </View>
            </DemoBlock>

            <DemoBlock label="Heading type hints" tab={TAB} className={HEADING_CLASS}>
              <View className="rounded-xl border border-zinc-200 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900">
                <Text className={HEADING_CLASS}>text-(length:--heading-size) text-(color:--ink)</Text>
              </View>
            </DemoBlock>
          </View>

          <View className="gap-3">
            <Text className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">OPACITY FORMS</Text>

            <DemoBlock label="Solid bg-(--brand)" tab={TAB} className={SOLID_SWATCH_CLASS}>
              <View className={SOLID_SWATCH_CLASS}>
                <Text className="text-sm font-semibold text-white premium:text-zinc-950">bg-(--brand) · 100%</Text>
              </View>
            </DemoBlock>

            <DemoBlock label="Scale opacity /50" tab={TAB} className={OPACITY_50_CLASS}>
              <View className={OPACITY_50_CLASS}>
                <Text className="text-sm font-semibold text-zinc-900 dark:text-white">bg-(--brand)/50 · 50%</Text>
              </View>
            </DemoBlock>

            <DemoBlock label="Arbitrary opacity /[0.3]" tab={TAB} className={OPACITY_ARB_CLASS}>
              <View className={OPACITY_ARB_CLASS}>
                <Text className="text-sm font-semibold text-zinc-900 dark:text-white">bg-(--brand)/[0.3] · 30%</Text>
              </View>
            </DemoBlock>

            <DemoBlock label="Variable opacity /(--alpha-tint)" tab={TAB} className={OPACITY_VAR_CLASS}>
              <View className={OPACITY_VAR_CLASS}>
                <Text className="text-sm font-semibold text-zinc-900 dark:text-white">
                  {`bg-(--brand)/(--alpha-tint) · ${alphaTint ?? ''}`}
                </Text>
              </View>
            </DemoBlock>

            <DemoBlock label="Alias + fallback" tab={TAB} className={ALIAS_FALLBACK_CLASS}>
              <View className={ALIAS_FALLBACK_CLASS}>
                <Text className="text-sm font-medium text-(--ink)">var(--unset-surface, var(--surface))</Text>
                <Text className="text-xs font-semibold text-(--accent-alias)">{alias ?? ''}</Text>
              </View>
            </DemoBlock>
          </View>

          <View className="gap-2">
            <Text className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">getCSSVariable() READOUT</Text>
            <View className="rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
              <ReadoutRow name="--brand" value={brand} />
              <ReadoutRow name="--surface" value={surface} />
              <ReadoutRow name="--accent-alias" value={alias} />
              <ReadoutRow name="--radius-card" value={radius} />
              <ReadoutRow name="--alpha-tint" value={alphaTint} last />
            </View>
          </View>
        </ScrollViewContent>
      </ScrollView>
    </View>
  )
}
