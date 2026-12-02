/** NitroUI-backed runtime environment. Kept apart from core.ts so tests can run without native modules. */
import { Platform as NitroPlatform } from 'nitro-ui-core'
import { Appearance } from 'nitro-ui-renderer'
import { setDefaultEnvironment } from './core'
import type { ColorScheme, NitroWindEnvironment, Unsubscribe, ViewportSize } from './types'

export function createNitroUIEnvironment(): NitroWindEnvironment {
  return {
    // Release bundles inline `Platform.OS`, so this is a constant there.
    platform: NitroPlatform.OS,
    getColorScheme(): ColorScheme {
      return Appearance.getColorScheme()
    },
    setColorScheme(colorScheme: ColorScheme | 'auto'): void {
      Appearance.setColorScheme(colorScheme)
    },
    subscribeColorScheme(listener: (colorScheme: ColorScheme) => void): Unsubscribe {
      const subscription = Appearance.addOnColorSchemeChangedListener(listener)
      return () => subscription.remove()
    },
    getViewportSize(): ViewportSize | undefined {
      return undefined
    },
    subscribeViewportSize(_listener: (size: ViewportSize) => void): Unsubscribe {
      return () => {}
    },
    native: undefined,
  }
}

let registered = false

export function registerNitroUIEnvironment(): void {
  if (registered) return
  registered = true
  setDefaultEnvironment(createNitroUIEnvironment())
}
