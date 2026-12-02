// Type-only checks, run by `tsc --noEmit` with `jsxImportSource: "nitrowind"`.
import { Image, Text, TextInput, View } from 'nitro-ui-renderer'
import { cn, tw, type ResolvedClasses } from 'nitrowind'

export const elements = [
  <View className="flex-1 p-4 bg-white dark:bg-zinc-900" />,
  <Text className="text-lg font-semibold">Hello</Text>,
  <Image className="size-8 tint-blue-600" />,
  <TextInput className={cn('border rounded-md', false)} />,
  <View layout={tw('p-4').layout} style={tw('bg-white').style} />,
  // @ts-expect-error className is a string
  <View className={1} />,
]

export const resolved: ResolvedClasses = tw('p-2')
