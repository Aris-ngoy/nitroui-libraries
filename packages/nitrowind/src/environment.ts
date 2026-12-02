/** Reads the platform and color scheme from NitroUI. Kept apart from core.ts so tests can run without native modules. */
import { Platform as NitroPlatform } from 'nitro-ui-core'
import { Appearance, useColorScheme } from 'nitro-ui-renderer'
import type { ColorScheme, Platform } from './types'

// Release bundles inline `Platform.OS`, so this is a constant there.
export const platform: Platform = NitroPlatform.OS

export function getColorScheme(): ColorScheme {
  return Appearance.getColorScheme()
}

export { useColorScheme }
