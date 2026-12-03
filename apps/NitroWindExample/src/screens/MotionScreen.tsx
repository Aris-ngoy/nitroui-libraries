/** @jsxImportSource nitrowind */

import { ScrollView, ScrollViewContent, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import {
  cn,
  setTheme,
  type ThemePreference,
  type ThemeTransition,
  type ThemeTransitionDirection,
  useTheme,
} from 'nitrowind'
import { useState } from 'react'
import { DemoBlock, useTap } from '../inspector'

const TAB = 'Motion'

const CARD_CLASS =
  'gap-3 rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900 premium:border-amber-500/40 ocean:border-teal-200'
const SWITCH_BUTTON_CLASS =
  'items-center justify-center rounded-xl bg-indigo-600 px-4 py-3 dark:bg-indigo-500 premium:bg-amber-500 ocean:bg-teal-600'
const MOTION_BANNER_CLASS =
  'gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 p-4 dark:border-emerald-800 dark:bg-emerald-950 motion-reduce:border-amber-400 motion-reduce:bg-amber-50 dark:motion-reduce:border-amber-700 dark:motion-reduce:bg-amber-950'
const MOTION_PILL_CLASS =
  'self-start rounded-full bg-emerald-600 px-3 py-1 motion-reduce:bg-amber-600 motion-safe:scale-100'

const REVEAL_BUTTON_CLASS =
  'flex-1 items-center justify-center rounded-xl border border-zinc-200 bg-zinc-100 px-3 py-4 dark:border-zinc-700 dark:bg-zinc-800 premium:border-amber-500/40 premium:bg-stone-900 ocean:border-teal-200 ocean:bg-teal-50'

const THEME_CYCLE: readonly ThemePreference[] = ['light', 'dark', 'premium', 'ocean']

const TRANSITION_OPTIONS: readonly { label: string; value: ThemeTransition }[] = [
  { label: 'Instant', value: false },
  { label: 'Fade', value: 'fade' },
  { label: 'Circle', value: 'circle' },
  { label: 'Slide', value: 'slide' },
  { label: 'Blur', value: 'blur' },
]

const DIRECTION_OPTIONS: readonly { label: string; value: ThemeTransitionDirection }[] = [
  { label: 'Left', value: 'left' },
  { label: 'Right', value: 'right' },
]

function TransitionOption({ label, selected, onSelect }: { label: string; selected: boolean; onSelect: () => void }) {
  const tap = useTap(onSelect)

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
        {label}
      </Text>
    </View>
  )
}

function RevealButton({ theme }: { theme: ThemePreference }) {
  // The tap recognizer passes the tapped view, so the circle grows from this button's center.
  const tap = useTap((view) => {
    void setTheme(theme, { transition: 'circle', origin: view })
  })

  return (
    <View gestureRecognizers={tap} className={REVEAL_BUTTON_CLASS}>
      <Text className="text-sm font-semibold text-zinc-900 dark:text-white premium:text-amber-200 ocean:text-teal-800">
        {theme}
      </Text>
    </View>
  )
}

export function MotionScreen() {
  const insets = useSafeAreaInsets()
  const { theme, colorScheme } = useTheme()
  const [transition, setTransition] = useState<ThemeTransition>('fade')
  const [direction, setDirection] = useState<ThemeTransitionDirection>('left')

  const currentIndex = THEME_CYCLE.indexOf(theme)
  const nextTheme = THEME_CYCLE[(currentIndex + 1) % THEME_CYCLE.length]!

  const switchTap = useTap((view) => {
    // `origin` only matters for 'circle' and `direction` only for 'slide'; the other styles ignore them.
    void setTheme(nextTheme, { transition, origin: view, direction })
  })

  return (
    <View className="flex-1 bg-zinc-50 dark:bg-zinc-950 premium:bg-stone-950 ocean:bg-teal-50/40">
      <ScrollView contentInsetAdjustmentBehavior="never">
        <ScrollViewContent
          className="gap-5 px-5"
          layout={{ paddingTop: insets.top + 16, paddingBottom: insets.bottom + 24 }}
        >
          <View className="gap-1">
            <Text className="text-3xl font-bold text-zinc-900 dark:text-white">Motion</Text>
            <Text className="text-sm text-zinc-500 dark:text-zinc-400 premium:text-amber-200/80 ocean:text-teal-700">
              {`theme: ${theme} · colorScheme: ${colorScheme} · transition: ${transition === false ? 'instant' : transition}`}
            </Text>
          </View>

          <DemoBlock label="Theme transition card" tab={TAB} className={CARD_CLASS}>
            <View className={CARD_CLASS}>
              <Text className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">TRANSITION STYLE</Text>
              <View className="flex-row flex-wrap gap-2">
                {TRANSITION_OPTIONS.map((option) => (
                  <TransitionOption
                    key={option.label}
                    label={option.label}
                    selected={transition === option.value}
                    onSelect={() => setTransition(option.value)}
                  />
                ))}
              </View>

              {transition === 'slide' ? (
                <View className="flex-row flex-wrap gap-2">
                  {DIRECTION_OPTIONS.map((option) => (
                    <TransitionOption
                      key={option.label}
                      label={option.label}
                      selected={direction === option.value}
                      onSelect={() => setDirection(option.value)}
                    />
                  ))}
                </View>
              ) : null}

              <View gestureRecognizers={switchTap} className={SWITCH_BUTTON_CLASS}>
                <Text className="text-sm font-semibold text-white premium:text-zinc-950">
                  {`Switch to ${nextTheme} (${transition === false ? 'instant' : transition})`}
                </Text>
              </View>

              <Text className="text-xs text-zinc-500 dark:text-zinc-400">
                Covers the screen with a native snapshot of the old frame, switches the theme underneath, then animates
                the snapshot away once the new frame has drawn. Circle grows from this button.
              </Text>
            </View>
          </DemoBlock>

          <DemoBlock label="Reveal from the tapped button" tab={TAB} className={REVEAL_BUTTON_CLASS}>
            <View className={CARD_CLASS}>
              <Text className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                REVEAL FROM THE TAPPED BUTTON
              </Text>
              <View className="flex-row gap-2">
                <RevealButton theme="light" />
                <RevealButton theme="dark" />
              </View>
              <View className="flex-row gap-2">
                <RevealButton theme="premium" />
                <RevealButton theme="ocean" />
              </View>
              <Text className="text-xs text-zinc-500 dark:text-zinc-400">
                {
                  "setTheme(name, { transition: 'circle', origin: view }) — onTap passes the tapped view, and the circle grows from its center."
                }
              </Text>
            </View>
          </DemoBlock>

          <DemoBlock label="Reduced-motion note" tab={TAB} className={MOTION_BANNER_CLASS}>
            <View className={MOTION_BANNER_CLASS}>
              <View className={MOTION_PILL_CLASS}>
                <Text className="text-xs font-semibold text-white">motion-safe: / motion-reduce:</Text>
              </View>
              <Text className="text-base font-semibold text-zinc-900 dark:text-white">Reduced-motion preference</Text>
              <Text className="text-sm text-zinc-600 dark:text-zinc-300">
                Green when motion is allowed (motion-safe:), amber when Reduce Motion is enabled in system settings
                (motion-reduce:). Animated theme transitions automatically switch instantly under Reduce Motion.
              </Text>
            </View>
          </DemoBlock>
        </ScrollViewContent>
      </ScrollView>
    </View>
  )
}
