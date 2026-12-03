// Type-only checks, run by `tsc --noEmit` with `jsxImportSource: "nitrowind"`.
import { createListDataSource, Image, List, MaskedView, ScrollView, Text, TextInput, View } from 'nitro-ui-renderer'
import {
  cn,
  configure,
  getCSSVariable,
  getTheme,
  ScopedTheme,
  ScopedVariables,
  setTheme,
  subscribeTheme,
  tw,
  updateCSSVariables,
  useCSSVariable,
  useTheme,
  withNitroWind,
  type EdgeInsets,
  type LayoutProps,
  type ResolvedClasses,
  type StyleOutput,
  type ThemeState,
} from 'nitrowind'

declare module 'nitrowind' {
  interface NitroWindThemes {
    premium: true
    ocean: true
  }
  interface NitroWindVariables {
    '--brand': string
    '--radius-card': number | string
  }
}

export const elements = [
  <View className="flex-1 p-4 bg-white dark:bg-zinc-900 premium:bg-amber-950" />,
  <Text className="text-lg font-semibold">Hello</Text>,
  <Image className="size-8 tint-blue-600" />,
  <TextInput className={cn('border rounded-md', false)} />,
  <ScrollView className="bg-white p-4" />,
  <MaskedView className="w-20 h-20 rounded-full" maskElement={<View className="bg-black" />}>
    <View className="flex-1 bg-blue-500" />
  </MaskedView>,
  <View layout={tw('p-4').layout} style={tw('bg-white').style} />,
  // @ts-expect-error className is a string
  <View className={1} />,
  // @ts-expect-error contentPaddingClassName is only on List, not View
  <View contentPaddingClassName="p-4" />,
]

export function listAndWithNitroWindTypeChecks() {
  const dataSource = createListDataSource<{ row: { label: string } }>()
  const listElements = [
    <List
      dataSource={dataSource}
      renderers={{ row: ({ item }) => <Text>{item.data.label}</Text> }}
      className="bg-white"
      contentPaddingClassName="px-4 py-2"
    />,
    <List
      dataSource={dataSource}
      renderers={{ row: ({ item }) => <Text>{item.data.label}</Text> }}
      contentPaddingClassName="p-4"
      contentPadding={{ top: 20 }}
    />,
    <List
      dataSource={dataSource}
      renderers={{ row: ({ item }) => <Text>{item.data.label}</Text> }}
      // @ts-expect-error contentPaddingClassName must be a string
      contentPaddingClassName={16}
    />,
  ]

  interface CardProps {
    title: string
    layout?: LayoutProps
    style?: StyleOutput
    headerLayout?: LayoutProps
    headerStyle?: StyleOutput
    contentPadding?: Partial<EdgeInsets>
  }
  function Card(_props: CardProps) {
    return null
  }

  const StyledCard = withNitroWind(Card)
  const MappedCard = withNitroWind(Card, {
    headerClassName: { layout: 'headerLayout', style: 'headerStyle' },
    contentPaddingClassName: { edgeInsets: 'contentPadding' },
  })

  const wrappedElements = [
    <StyledCard title="Hello" className="p-4 bg-white" />,
    <MappedCard
      title="Hello"
      className="p-4 bg-white"
      headerClassName="px-2 bg-zinc-100"
      contentPaddingClassName="p-3"
    />,
    // @ts-expect-error missing required title prop
    <StyledCard className="p-4" />,
    // @ts-expect-error className must be a string
    <StyledCard title="Hello" className={42} />,
    // @ts-expect-error headerClassName must be a string
    <MappedCard title="Hello" headerClassName={42} />,
  ]

  return { listElements, wrappedElements }
}

export const resolved: ResolvedClasses = tw('p-2')

export function themeTypeChecks() {
  configure({
    themes: {
      premium: { colorScheme: 'dark' },
      ocean: { colorScheme: 'light' },
    },
    initialTheme: 'premium',
  })
  void setTheme('system')
  void setTheme('light')
  void setTheme('dark')
  void setTheme('premium')
  void setTheme('ocean')
  // @ts-expect-error unregistered theme name
  void setTheme('typo')

  const state: ThemeState = getTheme()
  const hookState: ThemeState = useTheme()
  const unsub = subscribeTheme((next: ThemeState) => {
    void next.theme
    void next.colorScheme
    void next.preference
  })

  const scoped = [
    <ScopedTheme theme="light">
      <View className="bg-white" />
    </ScopedTheme>,
    <ScopedTheme theme="dark">
      <View className="dark:bg-black" />
    </ScopedTheme>,
    <ScopedTheme theme="premium">
      <View className="premium:bg-amber-500" />
    </ScopedTheme>,
    <ScopedTheme theme="ocean">
      <View className="ocean:bg-teal-500" />
    </ScopedTheme>,
    // @ts-expect-error system is not allowed in ScopedTheme
    <ScopedTheme theme="system">
      <View />
    </ScopedTheme>,
    // @ts-expect-error unregistered theme name
    <ScopedTheme theme="typo">
      <View />
    </ScopedTheme>,
  ]

  return { state, hookState, unsub, scoped }
}

export function variableTypeChecks() {
  configure({
    variables: {
      '--brand': '#4f46e5',
      '--radius-card': 16,
      '--any-other': '10px',
    },
    themes: {
      premium: {
        colorScheme: 'dark',
        variables: {
          '--brand': '#f59e0b',
        },
      },
    },
  })
  const brand: string | undefined = getCSSVariable('--brand')
  const radius: string | undefined = getCSSVariable('--radius-card')
  const dynamic: string | undefined = getCSSVariable('--unlisted-custom')
  const hookSingle: string | undefined = useCSSVariable('--brand')
  const hookTuple: [string | undefined, string | undefined] = useCSSVariable(['--brand', '--radius-card'])
  updateCSSVariables({ '--brand': '#0ea5e9', '--radius-card': 20 })
  updateCSSVariables({ '--brand': '#f59e0b' }, { theme: 'premium' })
  // @ts-expect-error variable names must start with --
  getCSSVariable('brand')
  // @ts-expect-error variable names must start with --
  useCSSVariable('brand')
  // @ts-expect-error unregistered theme name
  updateCSSVariables({ '--brand': '#000' }, { theme: 'typo' })

  const scopedVars = [
    <ScopedVariables variables={{ '--brand': '#e11d48', '--radius-card': 24, '--custom': '12px' }}>
      <View className="bg-(--brand) rounded-card" />
    </ScopedVariables>,
    <ScopedTheme theme="premium">
      <ScopedVariables variables={{ '--brand': '#10b981' }}>
        <View className="bg-(--brand)" />
      </ScopedVariables>
    </ScopedTheme>,
    // @ts-expect-error variable names must start with --
    <ScopedVariables variables={{ brand: '#000' }}>
      <View />
    </ScopedVariables>,
  ]

  return { brand, radius, dynamic, hookSingle, hookTuple, scopedVars }
}
