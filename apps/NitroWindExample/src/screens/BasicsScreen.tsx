/** @jsxImportSource nitrowind */

import { Linking, Platform } from 'nitro-ui-core'
import { isLiquidGlassSupported, LiquidGlassView } from 'nitro-ui-glass'
import { Image, ScrollView, ScrollViewContent, Text, View } from 'nitro-ui-renderer'
import { cn } from 'nitrowind'
import { useState } from 'react'
import logo from '../assets/logo.svg'
import { ClassCaption, DemoBlock, useInspector, useTap } from '../inspector'
import { useScreenInsets } from '../screenInsets'

const TAB = 'Basics'

const HERO_CLASS =
  'gap-2 rounded-2xl bg-linear-to-br from-indigo-500 via-purple-500 to-pink-500 p-5 shadow-lg shadow-purple-500/40'
const STAT_CLASS =
  'flex-1 items-center gap-1 rounded-xl border border-zinc-200 bg-white p-3 dark:border-zinc-700 dark:bg-zinc-800'
const PLATFORM_PILL_CLASS = 'self-start rounded-full px-3 py-1 ios:bg-blue-100 android:bg-green-100'
const SCHEME_PILL_CLASS = 'self-start rounded-full bg-zinc-200 px-3 py-1 dark:bg-zinc-700'
const BADGE_CLASS = 'size-24 items-center justify-center rounded-3xl bg-white shadow-xl dark:bg-zinc-800 rotate-6'

const GRID = ['red', 'orange', 'amber', 'lime', 'emerald', 'cyan', 'blue', 'violet', 'fuchsia', 'rose'] as const
const SHADES = ['200', '400', '600', '800'] as const

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <View className={STAT_CLASS}>
      <Text className="text-xl font-bold text-zinc-900 dark:text-white">{value}</Text>
      <Text className="text-xs text-zinc-500 dark:text-zinc-400">{label}</Text>
    </View>
  )
}

function Swatch({ color, shade, onSelect }: { color: string; shade: string; onSelect: (cls: string) => void }) {
  const cls = `size-7 rounded-md bg-${color}-${shade}`
  const tap = useTap(() => onSelect(cls))
  return <View gestureRecognizers={tap} className={cls} />
}

export function BasicsScreen() {
  const insets = useScreenInsets()
  const { selected, select } = useInspector()
  const [compact, setCompact] = useState(false)
  const [swatchClass, setSwatchClass] = useState('size-7 rounded-md bg-indigo-500')

  const toggleClassName = cn(
    'items-center rounded-xl border-2 border-indigo-300 squircle',
    compact ? 'bg-indigo-100 py-2 dark:bg-indigo-950' : 'bg-white py-5 dark:bg-zinc-900',
  )

  const docsClassName = cn('self-start rounded-[22px] px-5 py-3', !isLiquidGlassSupported && 'bg-zinc-500/15')

  const onToggle = useTap(() => {
    const nextCompact = !compact
    setCompact(nextCompact)
    const nextClass = cn(
      'items-center rounded-xl border-2 border-indigo-300 squircle',
      nextCompact ? 'bg-indigo-100 py-2 dark:bg-indigo-950' : 'bg-white py-5 dark:bg-zinc-900',
    )
    select({ label: 'cn() toggle', tab: TAB, className: nextClass })
  })

  const onOpenDocs = useTap(() => {
    select({ label: 'Liquid glass docs link', tab: TAB, className: docsClassName })
    Linking.openURL('https://nitro-ui.com').catch(console.error)
  })

  const onSelectSwatch = (cls: string) => {
    setSwatchClass(cls)
    select({ label: 'Palette swatch', tab: TAB, className: cls })
  }

  return (
    <View className="flex-1 bg-zinc-50 dark:bg-zinc-950" layout={{ paddingTop: insets.rootTop }}>
      <ScrollView contentInsetAdjustmentBehavior="never">
        <ScrollViewContent
          className="gap-5 px-5"
          layout={{ paddingTop: insets.contentTop + 16, paddingBottom: insets.bottom + 24 }}
        >
          <View className="flex-row items-center gap-3">
            <Image image={logo} className="h-10 w-[88px]" />
            <View className="flex-1">
              <Text className="text-3xl font-bold text-zinc-900 dark:text-white">NitroWind</Text>
              <Text className="text-sm text-zinc-500 dark:text-zinc-400">
                Tailwind classes, native views · tap any demo to inspect
              </Text>
            </View>
          </View>

          <DemoBlock label="Hero card" tab={TAB} className={HERO_CLASS}>
            <View className={HERO_CLASS}>
              <Text className="text-xs font-semibold text-white/70">CLASSNAME → LAYOUT + STYLE</Text>
              <Text className="text-2xl font-bold text-white">Write Tailwind, render UIKit.</Text>
              <Text className="text-sm/6 text-white/90 line-clamp-2">
                Every class on this screen compiles to NitroUI layout, style and text props, cached per class string.
              </Text>
            </View>
          </DemoBlock>

          <DemoBlock label="Stat card" tab={TAB} className={STAT_CLASS}>
            <View className="flex-row gap-3">
              <Stat value="4pt" label="spacing" />
              <Stat value="v4" label="palette" />
              <Stat value="0" label="stylesheets" />
            </View>
          </DemoBlock>

          <View className="gap-3">
            <DemoBlock label="Platform pill" tab={TAB} className={PLATFORM_PILL_CLASS}>
              <View className={PLATFORM_PILL_CLASS}>
                <Text className="text-xs font-semibold ios:text-blue-700 android:text-green-700">
                  {`ios: / android: → ${Platform.OS}`}
                </Text>
              </View>
            </DemoBlock>

            <DemoBlock label="Color scheme pill" tab={TAB} className={SCHEME_PILL_CLASS}>
              <View className={SCHEME_PILL_CLASS}>
                <Text className="text-xs font-semibold text-zinc-700 light:text-zinc-700 dark:text-zinc-100">
                  dark: / light:
                </Text>
              </View>
            </DemoBlock>
          </View>

          <DemoBlock label="cn() toggle" tab={TAB} className={toggleClassName} handlesTap>
            <View gestureRecognizers={onToggle} className={toggleClassName}>
              <Text className="font-medium text-indigo-600 dark:text-indigo-300">
                {compact ? 'Compact (tap to expand)' : 'Tap to toggle classes with cn()'}
              </Text>
            </View>
          </DemoBlock>

          <View className="gap-2">
            <Text className="text-lg font-semibold text-zinc-900 dark:text-white">Tailwind v4 palette</Text>
            <View className="gap-1.5">
              {SHADES.map((shade) => (
                <View key={shade} className="flex-row gap-1.5">
                  {GRID.map((color) => (
                    <Swatch key={color} color={color} shade={shade} onSelect={onSelectSwatch} />
                  ))}
                </View>
              ))}
            </View>
            <ClassCaption
              className={swatchClass}
              active={selected?.label === 'Palette swatch' && selected?.tab === TAB}
            />
          </View>

          <View className="items-center gap-4">
            <DemoBlock label="Rotated badge" tab={TAB} className={BADGE_CLASS} containerClassName="items-center">
              <View className={BADGE_CLASS}>
                <Text className="text-4xl">🎨</Text>
              </View>
            </DemoBlock>

            <DemoBlock
              label="Liquid glass docs link"
              tab={TAB}
              className={docsClassName}
              containerClassName="items-center"
              handlesTap
            >
              <LiquidGlassView interactive gestureRecognizers={onOpenDocs} className={docsClassName}>
                <Text className="text-zinc-900 dark:text-white">Read the NitroUI docs</Text>
              </LiquidGlassView>
            </DemoBlock>
          </View>
        </ScrollViewContent>
      </ScrollView>
    </View>
  )
}
