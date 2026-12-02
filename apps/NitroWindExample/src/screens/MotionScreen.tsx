/** @jsxImportSource nitrowind */
import { ScrollView, ScrollViewContent, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { DemoBlock } from '../inspector'

const CARD_CLASS = 'gap-2 rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900'
const MOTION_BANNER_CLASS =
  'gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 p-4 dark:border-emerald-800 dark:bg-emerald-950 motion-reduce:border-amber-400 motion-reduce:bg-amber-50 dark:motion-reduce:border-amber-700 dark:motion-reduce:bg-amber-950'
const MOTION_PILL_CLASS =
  'self-start rounded-full bg-emerald-600 px-3 py-1 motion-reduce:bg-amber-600 motion-safe:scale-100'

export function MotionScreen() {
  const insets = useSafeAreaInsets()

  return (
    <View className="flex-1 bg-zinc-50 dark:bg-zinc-950">
      <ScrollView contentInsetAdjustmentBehavior="never">
        <ScrollViewContent
          className="gap-5 px-5"
          layout={{ paddingTop: insets.top + 16, paddingBottom: insets.bottom + 24 }}
        >
          <View className="gap-1">
            <Text className="text-3xl font-bold text-zinc-900 dark:text-white">Motion</Text>
            <Text className="text-sm text-zinc-500 dark:text-zinc-400">
              Reduced-motion variants and animated theme transitions.
            </Text>
          </View>

          <DemoBlock label="Reduced-motion banner" tab="Motion" className={MOTION_BANNER_CLASS}>
            <View className={MOTION_BANNER_CLASS}>
              <View className={MOTION_PILL_CLASS}>
                <Text className="text-xs font-semibold text-white">motion-safe: / motion-reduce:</Text>
              </View>
              <Text className="text-base font-semibold text-zinc-900 dark:text-white">
                OS Reduce Motion listener
              </Text>
              <Text className="text-sm text-zinc-600 dark:text-zinc-300">
                Green when motion is allowed (motion-safe:), amber when Reduce Motion is enabled in system settings
                (motion-reduce:).
              </Text>
            </View>
          </DemoBlock>

          <DemoBlock label="Motion transitions placeholder" tab="Motion" className={CARD_CLASS}>
            <View className={CARD_CLASS}>
              <Text className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">COMING SOON</Text>
              <Text className="text-base font-semibold text-zinc-900 dark:text-white">Animated theme transitions</Text>
              <Text className="text-sm text-zinc-600 dark:text-zinc-400">
                Will show transition style controls (instant, fade, circle, slide, blur) and a button to switch themes
                with a native snapshot reveal.
              </Text>
            </View>
          </DemoBlock>
        </ScrollViewContent>
      </ScrollView>
    </View>
  )
}
