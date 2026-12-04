/** @jsxImportSource nitrowind */

import { ScrollView, ScrollViewContent, Text, View } from 'nitro-ui-renderer'
import {
  cn,
  getNitroWind,
  ScopedVariables,
  setTheme,
  type ThemePreference,
  updateCSSVariables,
  useCSSVariable,
  useTheme,
} from 'nitrowind'
import { useState } from 'react'
import { DemoBlock, useTap } from '../inspector'
import { useScreenInsets } from '../screenInsets'

const TAB = 'Variables'

const HERO_CARD_CLASS =
  'gap-2 rounded-card border-(length:--card-border-w) border-(--surface-border) bg-(--surface) p-4'
const LIVE_TOKEN_CARD_CLASS = 'gap-3 rounded-card border-2 border-primary bg-primary/15 p-4'
const LIVE_TOKEN_BUTTON_CLASS = 'items-center justify-center rounded-chip bg-primary px-4 py-2.5'
const HEADING_CLASS = 'font-bold text-(length:--heading-size) text-(color:--ink)'
const SOLID_SWATCH_CLASS = 'items-center justify-center rounded-xl bg-(--brand) px-4 py-3'
const OPACITY_50_CLASS = 'items-center justify-center rounded-xl bg-(--brand)/50 px-4 py-3'
const OPACITY_ARB_CLASS = 'items-center justify-center rounded-xl bg-(--brand)/[0.3] px-4 py-3'
const OPACITY_VAR_CLASS = 'items-center justify-center rounded-xl bg-(--brand)/(--alpha-tint) px-4 py-3'
const ALIAS_FALLBACK_CLASS =
  'flex-row items-center justify-between rounded-xl border border-(--accent-alias)/50 bg-[var(--unset-surface,var(--surface))] px-4 py-3'
const SCOPED_CARD_CLASS = 'gap-3 rounded-card border-2 border-(--brand) bg-(--surface) p-4'
const SCOPED_BUTTON_CLASS = 'items-center justify-center rounded-chip bg-primary px-4 py-2.5'
const NESTED_SCOPE_CLASS = 'items-center justify-center rounded-chip bg-(--brand) px-4 py-2.5'

const SCOPED_BRANDS = [
  { label: 'Rose', value: '#e11d48' },
  { label: 'Emerald', value: '#10b981' },
  { label: 'Sky', value: '#0ea5e9' },
] as const

const PRIMARY_SWATCHES = [
  { label: 'Indigo', value: '#4f46e5' },
  { label: 'Rose', value: '#e11d48' },
  { label: 'Emerald', value: '#10b981' },
  { label: 'Amber', value: '#f59e0b' },
  { label: 'Sky', value: '#0ea5e9' },
] as const

const RADIUS_PRESETS = [
  { label: 'Sharp', card: '4px', chip: '4px' },
  { label: 'Soft', card: '16px', chip: '10px' },
  { label: 'Pill', card: '28px', chip: '999px' },
] as const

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
        selected ? 'border-(--brand) bg-(--brand)' : 'border-zinc-300 bg-white dark:border-zinc-700 dark:bg-zinc-900',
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

function PrimarySwatchChip({ label, value, selected }: { label: string; value: string; selected: boolean }) {
  const tap = useTap(() => {
    updateCSSVariables({ '--color-primary': value })
  })

  return (
    <View
      gestureRecognizers={tap}
      className={cn(
        'flex-row items-center gap-2 rounded-full border px-3 py-1.5',
        selected ? 'border-primary bg-primary/15' : 'border-zinc-300 bg-white dark:border-zinc-700 dark:bg-zinc-900',
      )}
    >
      <View className="size-3 rounded-full" style={{ background: Number(`0x${value.slice(1)}ff`) }} />
      <Text className={cn('text-xs font-semibold', selected ? 'text-primary' : 'text-zinc-700 dark:text-zinc-200')}>
        {label}
      </Text>
    </View>
  )
}

function RadiusPresetChip({
  label,
  card,
  chip,
  selected,
}: {
  label: string
  card: string
  chip: string
  selected: boolean
}) {
  const tap = useTap(() => {
    updateCSSVariables({ '--radius-card': card, '--radius-chip': chip })
  })

  return (
    <View
      gestureRecognizers={tap}
      className={cn(
        'rounded-full border px-3.5 py-1.5',
        selected ? 'border-primary bg-primary' : 'border-zinc-300 bg-white dark:border-zinc-700 dark:bg-zinc-900',
      )}
    >
      <Text className={cn('text-xs font-semibold', selected ? 'text-white' : 'text-zinc-700 dark:text-zinc-200')}>
        {`${label} (${card})`}
      </Text>
    </View>
  )
}

function ScopedBrandChip({
  label,
  value,
  selected,
  onSelect,
}: {
  label: string
  value: string
  selected: boolean
  onSelect: (value: string) => void
}) {
  const tap = useTap(() => {
    onSelect(value)
  })

  return (
    <View
      gestureRecognizers={tap}
      className={cn(
        'flex-row items-center gap-2 rounded-full border px-3 py-1.5',
        selected
          ? 'border-zinc-900 dark:border-white'
          : 'border-zinc-300 bg-white dark:border-zinc-700 dark:bg-zinc-900',
      )}
    >
      <View className="size-3 rounded-full" style={{ background: Number(`0x${value.slice(1)}ff`) }} />
      <Text className="text-xs font-semibold text-zinc-700 dark:text-zinc-200">{label}</Text>
    </View>
  )
}

/** Reads variables with useCSSVariable from inside the scope, so it sees the scoped values. */
function ScopedReadout() {
  const [brand, primary, radiusCard] = useCSSVariable(['--brand', '--color-primary', '--radius-card'])
  return (
    <Text className="text-xs text-(--ink)/[0.75]">
      {`useCSSVariable inside: --brand ${brand ?? ''} · --color-primary ${primary ?? ''} · --radius-card ${radiusCard ?? ''}`}
    </Text>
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
  const insets = useScreenInsets()
  const { theme, preference } = useTheme()
  const options: ThemePreference[] = ['system', ...(Object.keys(getNitroWind().themes) as ThemePreference[])]
  const [scopedBrand, setScopedBrand] = useState<string>(SCOPED_BRANDS[0].value)

  const [primary, radiusCard, radiusChip, brand, surface, alias, alphaTint] = useCSSVariable([
    '--color-primary',
    '--radius-card',
    '--radius-chip',
    '--brand',
    '--surface',
    '--accent-alias',
    '--alpha-tint',
  ])

  return (
    <View className="flex-1 bg-zinc-50 dark:bg-zinc-950" layout={{ paddingTop: insets.rootTop }}>
      <ScrollView contentInsetAdjustmentBehavior="never">
        <ScrollViewContent
          className="gap-5 px-5"
          layout={{ paddingTop: insets.contentTop + 16, paddingBottom: insets.bottom + 24 }}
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
            <Text className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
              LIVE TOKENS &amp; RUNTIME UPDATES
            </Text>

            <View className="gap-2">
              <Text className="text-xs font-medium text-zinc-500 dark:text-zinc-400">--color-primary</Text>
              <View className="flex-row flex-wrap gap-2">
                {PRIMARY_SWATCHES.map((swatch) => (
                  <PrimarySwatchChip
                    key={swatch.value}
                    label={swatch.label}
                    value={swatch.value}
                    selected={primary === swatch.value}
                  />
                ))}
              </View>
            </View>

            <View className="gap-2">
              <Text className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                --radius-card &amp; --radius-chip
              </Text>
              <View className="flex-row flex-wrap gap-2">
                {RADIUS_PRESETS.map((preset) => (
                  <RadiusPresetChip
                    key={preset.label}
                    label={preset.label}
                    card={preset.card}
                    chip={preset.chip}
                    selected={radiusCard === preset.card}
                  />
                ))}
              </View>
            </View>

            <DemoBlock label="Token preview card" tab={TAB} className={LIVE_TOKEN_CARD_CLASS}>
              <View className={LIVE_TOKEN_CARD_CLASS}>
                <Text className="text-base font-bold text-primary">bg-primary · border-primary · rounded-card</Text>
                <Text className="text-sm text-(--ink)/[0.75]">
                  Tap a swatch or radius preset above to call updateCSSVariables() live.
                </Text>
                <View className={LIVE_TOKEN_BUTTON_CLASS}>
                  <Text className="text-sm font-semibold text-white">rounded-chip bg-primary</Text>
                </View>
              </View>
            </DemoBlock>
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

          <View className="gap-3">
            <Text className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">SCOPED OVERRIDE</Text>
            <View className="flex-row flex-wrap gap-2">
              {SCOPED_BRANDS.map((swatch) => (
                <ScopedBrandChip
                  key={swatch.value}
                  label={swatch.label}
                  value={swatch.value}
                  selected={scopedBrand === swatch.value}
                  onSelect={setScopedBrand}
                />
              ))}
            </View>

            <DemoBlock label="ScopedVariables box" tab={TAB} className={SCOPED_CARD_CLASS}>
              <ScopedVariables
                variables={{ '--brand': scopedBrand, '--color-primary': scopedBrand, '--radius-card': '28px' }}
              >
                <View className={SCOPED_CARD_CLASS}>
                  <Text className="text-base font-bold text-(--ink)">
                    {`ScopedVariables: --brand & --color-primary = ${scopedBrand}, --radius-card = 28px`}
                  </Text>
                  <Text className="text-sm text-(--ink)/[0.75]">
                    Only this box sees the override. The cards above keep the theme's values, and tw() or
                    getCSSVariable() would too.
                  </Text>
                  <View className={SCOPED_BUTTON_CLASS}>
                    <Text className="text-sm font-semibold text-white">{SCOPED_BUTTON_CLASS}</Text>
                  </View>
                  <ScopedVariables variables={{ '--brand': '#7c3aed' }}>
                    <View className={NESTED_SCOPE_CLASS}>
                      <Text className="text-sm font-semibold text-white">
                        {`nested scope --brand: #7c3aed · ${NESTED_SCOPE_CLASS}`}
                      </Text>
                    </View>
                  </ScopedVariables>
                  <ScopedReadout />
                </View>
              </ScopedVariables>
            </DemoBlock>
          </View>

          <View className="gap-2">
            <Text className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">useCSSVariable() READOUT</Text>
            <View className="rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
              <ReadoutRow name="--color-primary" value={primary} />
              <ReadoutRow name="--radius-card" value={radiusCard} />
              <ReadoutRow name="--radius-chip" value={radiusChip} />
              <ReadoutRow name="--brand" value={brand} />
              <ReadoutRow name="--surface" value={surface} />
              <ReadoutRow name="--accent-alias" value={alias} />
              <ReadoutRow name="--alpha-tint" value={alphaTint} last />
            </View>
          </View>
        </ScrollViewContent>
      </ScrollView>
    </View>
  )
}
