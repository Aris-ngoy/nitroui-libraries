/** @jsxImportSource nitrowind */
import { useEffect, useMemo, useState } from 'react'
import { Linking, Platform } from 'nitro-ui-core'
import { isLiquidGlassSupported, LiquidGlassView } from 'nitro-ui-glass'
import { createBottomTabNavigator, NavigationContainer } from 'nitro-ui-navigation'
import { Appearance, Image, TapGestureRecognizer, Text, useColorScheme, View } from 'nitro-ui-renderer'
import { ThemeSnapshot } from 'app-themesnapshot'
import { cn } from 'nitrowind'
import exploreIcon from './assets/icons/explore.svg'
import homeIcon from './assets/icons/home.svg'
import logo from './assets/logo.svg'

const Tab = createBottomTabNavigator()

function useTap(onTap: () => void) {
  return useMemo(() => {
    const gesture = new TapGestureRecognizer()
    gesture.onTap = onTap
    return [gesture]
  }, [onTap])
}

// PROTOTYPE, throw away: Android theme change across Activity recreation (issue #10)
// and How the animated theme change works (issue #8).
const snap = new ThemeSnapshot()
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

async function switchScheme(target: 'light' | 'dark', mode: string, originY: number) {
  snap.mark(`switch to ${target} (${mode})`)
  const ok = await snap.begin(mode, 0.5, originY, 450)
  snap.mark(`begin resolved ${ok}`)
  if (Appearance.getColorScheme() !== target) {
    const changed = new Promise<void>((resolve) => {
      const sub = Appearance.addOnColorSchemeChangedListener((scheme) => {
        snap.mark(`listener fired: ${scheme}`)
        sub.remove()
        resolve()
      })
    })
    Appearance.setColorScheme(target)
    snap.mark('setColorScheme returned')
    await Promise.race([changed, wait(3000).then(() => snap.mark('listener timeout'))])
  }
  await wait(48) // let React commit and NitroUI draw the new scheme
  snap.finish()
}

function SchemeLab() {
  const scheme = useColorScheme()
  useEffect(() => { snap.mark(`react committed scheme=${scheme}`) }, [scheme])
  const cases: [string, () => void][] = [
    ['Dark, fade', () => void switchScheme('dark', 'fade', 0.8)],
    ['Light, reveal', () => void switchScheme('light', 'reveal', 0.85)],
    ['Interrupt: dark then light', () => { void switchScheme('dark', 'fade', 0.8); setTimeout(() => void switchScheme('light', 'fade', 0.8), 60) }],
    ['Same scheme (no recreation)', () => void switchScheme(scheme, 'reveal', 0.9)],
    ['Toggle, slide', () => void switchScheme(scheme === 'dark' ? 'light' : 'dark', 'slide', 0.8)],
    ['Toggle, blur', () => void switchScheme(scheme === 'dark' ? 'light' : 'dark', 'blur', 0.8)],
  ]
  return (
    <View className="gap-2">
      <Text className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">{`PROTOTYPE · scheme=${scheme}`}</Text>
      <View className="flex-row flex-wrap gap-2">
        {cases.map(([label, run]) => <LabButton key={label} label={label} run={run} />)}
      </View>
    </View>
  )
}

function LabButton({ label, run }: { label: string; run: () => void }) {
  const tap = useTap(run)
  return (
    <View gestureRecognizers={tap} className="rounded-lg bg-indigo-600 px-3 py-2 dark:bg-amber-500">
      <Text className="text-xs font-semibold text-white dark:text-zinc-900">{label}</Text>
    </View>
  )
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <View className="flex-1 items-center gap-1 rounded-xl border border-zinc-200 bg-white p-3 dark:border-zinc-700 dark:bg-zinc-800">
      <Text className="text-xl font-bold text-zinc-900 dark:text-white">{value}</Text>
      <Text className="text-xs text-zinc-500 dark:text-zinc-400">{label}</Text>
    </View>
  )
}

function HomeScreen() {
  const [compact, setCompact] = useState(false)
  const toggle = useTap(useMemo(() => () => setCompact((value) => !value), []))

  return (
    <View className="flex-1 gap-5 bg-zinc-50 px-5 pt-24 dark:bg-zinc-950">
      <View className="flex-row items-center gap-3">
        <Image image={logo} className="h-10 w-[88px]" />
        <View className="flex-1">
          <Text className="text-3xl font-bold text-zinc-900 dark:text-white">NitroWind</Text>
          <Text className="text-sm text-zinc-500 dark:text-zinc-400">Tailwind classes, native views</Text>
        </View>
      </View>

      <View className="gap-2 rounded-2xl bg-linear-to-br from-indigo-500 via-purple-500 to-pink-500 p-5 shadow-lg shadow-purple-500/40">
        <Text className="text-xs font-semibold text-white/70">CLASSNAME → LAYOUT + STYLE</Text>
        <Text className="text-2xl font-bold text-white">Write Tailwind, render UIKit.</Text>
        <Text className="text-sm/6 text-white/90 line-clamp-2">
          Every class on this screen compiles to NitroUI layout, style and text props, cached per class string.
        </Text>
      </View>

      <View className="flex-row gap-3">
        <Stat value="4pt" label="spacing" />
        <Stat value="v4" label="palette" />
        <Stat value="0" label="stylesheets" />
      </View>

      <View className="flex-row items-center gap-2">
        <View className="rounded-full px-3 py-1 ios:bg-blue-100 android:bg-green-100">
          <Text className="text-xs font-semibold ios:text-blue-700 android:text-green-700">{`ios: / android: → ${Platform.OS}`}</Text>
        </View>
        <View className="rounded-full bg-zinc-200 px-3 py-1 dark:bg-zinc-700">
          <Text className="text-xs font-semibold text-zinc-700 light:text-zinc-700 dark:text-zinc-100">dark: / light:</Text>
        </View>
      </View>

      <SchemeLab />

      <View
        gestureRecognizers={toggle}
        className={cn(
          'items-center rounded-xl border-2 border-indigo-300 squircle',
          compact ? 'bg-indigo-100 py-2 dark:bg-indigo-950' : 'bg-white py-5 dark:bg-zinc-900',
        )}
      >
        <Text className="font-medium text-indigo-600 dark:text-indigo-300">
          {compact ? 'Compact (tap to expand)' : 'Tap to toggle classes with cn()'}
        </Text>
      </View>
    </View>
  )
}

const GRID = ['red', 'orange', 'amber', 'lime', 'emerald', 'cyan', 'blue', 'violet', 'fuchsia', 'rose'] as const
const SHADES = ['200', '400', '600', '800'] as const

function ExploreScreen() {
  const openDocs = useTap(useMemo(() => () => {
    Linking.openURL('https://nitro-ui.com').catch(console.error)
  }, []))

  return (
    <View className="flex-1 items-center justify-center gap-6 bg-white px-6 dark:bg-zinc-950">
      <Text className="text-lg font-semibold text-zinc-900 dark:text-white">Tailwind v4 palette</Text>
      <View className="gap-1.5">
        {SHADES.map((shade) => (
          <View key={shade} className="flex-row gap-1.5">
            {GRID.map((color) => (
              <View key={color} className={`size-7 rounded-md bg-${color}-${shade}`} />
            ))}
          </View>
        ))}
      </View>
      <View className="size-24 items-center justify-center rounded-3xl bg-white shadow-xl dark:bg-zinc-800 rotate-6">
        <Text className="text-4xl">🎨</Text>
      </View>
      <LiquidGlassView
        interactive
        gestureRecognizers={openDocs}
        className={cn('rounded-[22px] px-5 py-3', !isLiquidGlassSupported && 'bg-zinc-500/15')}
      >
        <Text className="text-zinc-900 dark:text-white">Read the NitroUI docs</Text>
      </LiquidGlassView>
    </View>
  )
}

export function App() {
  return (
    <NavigationContainer>
      <Tab.Navigator>
        <Tab.Screen name="Home" component={HomeScreen} options={{ tabBarIcon: Platform.select({ ios: { sfSymbol: 'house' }, android: homeIcon }) }} />
        <Tab.Screen name="Explore" component={ExploreScreen} options={{ tabBarIcon: Platform.select({ ios: { sfSymbol: 'paintpalette' }, android: exploreIcon }) }} />
      </Tab.Navigator>
    </NavigationContainer>
  )
}
