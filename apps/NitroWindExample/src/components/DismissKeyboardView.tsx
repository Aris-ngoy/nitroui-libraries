/** @jsxImportSource nitrowind */

import { Keyboard, View } from 'nitro-ui-renderer'
import type { ReactNode } from 'react'
import { useTap } from '../inspector'

/**
 * A View that hides the keyboard when the user taps it outside a text input.
 * nitro-ui-renderer 0.2.1 has no Return-key handling on iOS and no `keyboardDismissMode`,
 * so screens with text inputs wrap their content in this to let the keyboard close.
 */
export function DismissKeyboardView({ className, children }: { className?: string; children?: ReactNode }) {
  const tap = useTap(() => void Keyboard.dismiss())
  return (
    <View gestureRecognizers={tap} className={className}>
      {children}
    </View>
  )
}
