import type { ThemeDefinition } from 'nitrowind'

declare module 'nitrowind' {
  interface NitroWindThemes {
    premium: true
    ocean: true
  }
}

export const themes: Record<string, ThemeDefinition> = {
  premium: { colorScheme: 'dark' },
  ocean: { colorScheme: 'light' },
}
