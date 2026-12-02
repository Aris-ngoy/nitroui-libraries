import type { CSSVariables, ThemeDefinition } from 'nitrowind'

declare module 'nitrowind' {
  interface NitroWindThemes {
    premium: true
    ocean: true
  }
  interface NitroWindVariables {
    '--color-primary': string
    '--brand': string
    '--surface': string
    '--surface-border': string
    '--ink': string
    '--accent-alias': string
    '--alpha-tint': number
    '--radius-card': string
    '--radius-chip': string
    '--heading-size': string
    '--card-border-w': string
  }
}

export const variables: CSSVariables = {
  '--color-primary': '#4f46e5',
  '--brand': '#4f46e5',
  '--surface': '#ffffff',
  '--surface-border': '#e4e4e7',
  '--ink': '#18181b',
  '--accent-alias': 'var(--brand)',
  '--alpha-tint': 0.2,
  '--radius-card': '16px',
  '--radius-chip': '10px',
  '--heading-size': '18px',
  '--card-border-w': '2px',
}

export const themes: Record<string, ThemeDefinition> = {
  dark: {
    colorScheme: 'dark',
    variables: {
      '--brand': '#818cf8',
      '--surface': '#18181b',
      '--surface-border': '#27272a',
      '--ink': '#fafafa',
    },
  },
  premium: {
    colorScheme: 'dark',
    variables: {
      '--brand': '#f59e0b',
      '--surface': '#1c1917',
      '--surface-border': '#44403c',
      '--ink': '#fef3c7',
    },
  },
  ocean: {
    colorScheme: 'light',
    variables: {
      '--brand': '#0d9488',
      '--surface': '#f0fdfa',
      '--surface-border': '#99f6e4',
      '--ink': '#134e4a',
    },
  },
}
