import { configure } from 'nitrowind'

declare module 'nitrowind' {
  interface NitroWindThemes {
    premium: true
    ocean: true
  }
}

configure({
  themes: {
    premium: { colorScheme: 'dark' },
    ocean: { colorScheme: 'light' },
  },
})
