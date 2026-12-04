/** @jsxImportSource nitrowind */

import { Keyboard, View } from 'nitro-ui-renderer'
import type { ComponentProps, ReactNode } from 'react'
import { useTap } from '../inspector'

/**
 * A View that hides the keyboard when the user taps it outside a text input.
 * nitro-ui-renderer 0.2.1 has no Return-key handling on iOS and no `keyboardDismissMode`,
 * so screens with text inputs wrap their content in this to let the keyboard close.
 */
export function DismissKeyboardView({
  className,
  layout,
  children,
}: {
  className?: string
  layout?: ComponentProps<typeof View>['layout']
  children?: ReactNode
}) {
  const tap = useTap(() => void Keyboard.dismiss())
  return (
    <View gestureRecognizers={tap} className={className} layout={layout}>
      {children}
    </View>
  )
}
