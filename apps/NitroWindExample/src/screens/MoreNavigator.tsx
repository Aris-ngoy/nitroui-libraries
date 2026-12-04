/** @jsxImportSource nitrowind */

import { createStackNavigator, type StackNavigationProp, useNavigation } from 'nitro-ui-navigation'
import { ScrollView, ScrollViewContent, Text, View } from 'nitro-ui-renderer'
import { useTap } from '../inspector'
import { useScreenInsets } from '../screenInsets'
import { InspectorScreen } from './InspectorScreen'
import { MotionScreen } from './MotionScreen'
import { ResponsiveScreen } from './ResponsiveScreen'

export type MoreStackParamList = {
  MoreHome: undefined
  Responsive: undefined
  Motion: undefined
  Inspector: undefined
}

const Stack = createStackNavigator<MoreStackParamList>()

type Nav = StackNavigationProp<MoreStackParamList, 'MoreHome'>

function MenuRow({ title, subtitle, onPress }: { title: string; subtitle: string; onPress: () => void }) {
  const tap = useTap(onPress)
  return (
    <View
      gestureRecognizers={tap}
      className="flex-row items-center justify-between rounded-2xl border border-zinc-200 bg-white px-4 py-4 dark:border-zinc-800 dark:bg-zinc-900"
    >
      <View className="flex-1 gap-0.5">
        <Text className="text-base font-semibold text-zinc-900 dark:text-white">{title}</Text>
        <Text className="text-xs text-zinc-500 dark:text-zinc-400">{subtitle}</Text>
      </View>
      <Text className="text-lg font-semibold text-zinc-400">›</Text>
    </View>
  )
}

function MoreHomeScreen() {
  const insets = useScreenInsets()
  const navigation = useNavigation<Nav>()

  return (
    <View className="flex-1 bg-zinc-50 dark:bg-zinc-950" layout={{ paddingTop: insets.rootTop }}>
      <ScrollView contentInsetAdjustmentBehavior="never">
        <ScrollViewContent
          className="gap-4 px-5"
          layout={{ paddingTop: insets.contentTop + 16, paddingBottom: insets.bottom + 24 }}
        >
          <View className="gap-1">
            <Text className="text-3xl font-bold text-zinc-900 dark:text-white">More Demos</Text>
            <Text className="text-sm text-zinc-500 dark:text-zinc-400">
              Additional NitroWind feature screens and class inspector
            </Text>
          </View>

          <MenuRow
            title="Responsive"
            subtitle="Breakpoint variants and live container resizing"
            onPress={() => navigation.navigate('Responsive')}
          />
          <MenuRow
            title="Motion"
            subtitle="Transitions, animations, and reduced-motion variants"
            onPress={() => navigation.navigate('Motion')}
          />
          <MenuRow
            title="Inspector"
            subtitle="Inspect compiled NitroWind classes from any demo block"
            onPress={() => navigation.navigate('Inspector')}
          />
        </ScrollViewContent>
      </ScrollView>
    </View>
  )
}

export function MoreNavigator() {
  return (
    <Stack.Navigator>
      <Stack.Screen name="MoreHome" component={MoreHomeScreen} options={{ headerShown: false }} />
      <Stack.Screen name="Responsive" component={ResponsiveScreen} options={{ title: 'Responsive' }} />
      <Stack.Screen name="Motion" component={MotionScreen} options={{ title: 'Motion' }} />
      <Stack.Screen name="Inspector" component={InspectorScreen} options={{ title: 'Inspector' }} />
    </Stack.Navigator>
  )
}
