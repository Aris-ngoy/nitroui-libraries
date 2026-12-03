/** @jsxImportSource nitrowind */
import { ScrollView, ScrollViewContent, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { DemoBlock } from '../inspector'

const CARD_CLASS = 'gap-2 rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900'

export interface PlaceholderScreenProps {
  title: string
  summary: string
  upcoming: string
}

export function PlaceholderScreen({ title, summary, upcoming }: PlaceholderScreenProps) {
  const insets = useSafeAreaInsets()

  return (
    <View className="flex-1 bg-zinc-50 dark:bg-zinc-950">
      <ScrollView contentInsetAdjustmentBehavior="never">
        <ScrollViewContent
          className="gap-5 px-5"
          layout={{ paddingTop: insets.top + 16, paddingBottom: insets.bottom + 24 }}
        >
          <View className="gap-1">
            <Text className="text-3xl font-bold text-zinc-900 dark:text-white">{title}</Text>
            <Text className="text-sm text-zinc-500 dark:text-zinc-400">{summary}</Text>
          </View>

          <DemoBlock label={`${title} placeholder`} tab={title} className={CARD_CLASS}>
            <View className={CARD_CLASS}>
              <Text className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">COMING SOON</Text>
              <Text className="text-base font-semibold text-zinc-900 dark:text-white">{title}</Text>
              <Text className="text-sm text-zinc-600 dark:text-zinc-400">{upcoming}</Text>
            </View>
          </DemoBlock>
        </ScrollViewContent>
      </ScrollView>
    </View>
  )
}
