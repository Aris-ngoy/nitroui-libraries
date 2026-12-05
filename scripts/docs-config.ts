export interface DocsPackageConfig {
  /** URL prefix in the unified hub site (`apps/docs/<slug>/...`). */
  readonly slug: string
  /** Display name in navigation and titles. */
  readonly name: string
  /** Short description shown in the Mintlify product switcher. */
  readonly description: string
  /** Mintlify icon name for the product switcher. */
  readonly icon: string
  /** Repo-relative path to the package's Mintlify docs root. */
  readonly docsDir: string
  /** Repo-relative path to the package's public TypeScript entry point. */
  readonly entryPoint: string
  /** npm package name. */
  readonly packageName: string
  /** Repo-relative path to the package's README.md. */
  readonly readmePath: string
  /** Standalone Mintlify deployment URL (no trailing slash). */
  readonly siteUrl: string
  /** Exports from `entryPoint` intentionally excluded from Reference coverage. */
  readonly excludedExports?: readonly string[]
}

export const DOCS_BRAND = {
  theme: 'mint' as const,
  colors: {
    primary: '#0284C7',
    light: '#38BDF8',
    dark: '#0369A1',
  },
  githubUrl: 'https://github.com/Aris-ngoy/nitroui-libraries',
}

export const HUB_SITE = {
  name: 'NitroUI Libraries',
  docsDir: 'apps/docs',
  siteUrl: 'https://nitroui-libraries.mintlify.app',
  overview: {
    product: 'Overview',
    description: 'Libraries and native companions for NitroUI.',
    icon: 'book-open',
    groups: [
      {
        group: 'Getting started',
        pages: ['hub/overview', 'hub/packages'],
      },
    ],
  },
} as const

export const DOCS_PACKAGES: readonly DocsPackageConfig[] = [
  {
    slug: 'nitrowind',
    name: 'NitroWind',
    description: 'Tailwind CSS classes for NitroUI views.',
    icon: 'wind',
    docsDir: 'packages/nitrowind/docs',
    entryPoint: 'packages/nitrowind/src/index.ts',
    packageName: 'nitrowind',
    readmePath: 'packages/nitrowind/README.md',
    siteUrl: 'https://nitrowind.mintlify.app',
  },
  {
    slug: 'nitrowind-native',
    name: 'NitroWind Native',
    description: 'Reduced-motion variants and animated theme transitions for NitroWind.',
    icon: 'sparkles',
    docsDir: 'packages/nitrowind-native/docs',
    entryPoint: 'packages/nitrowind-native/src/index.ts',
    packageName: 'nitrowind-native',
    readmePath: 'packages/nitrowind-native/README.md',
    siteUrl: 'https://nitrowind-native.mintlify.app',
  },
  {
    slug: 'nitro-ui-background-downloader',
    name: 'Background Downloader',
    description: 'Background file downloads and uploads with pause, resume, and relaunch reattachment.',
    icon: 'download',
    docsDir: 'packages/nitro-ui-background-downloader/docs',
    entryPoint: 'packages/nitro-ui-background-downloader/src/index.ts',
    packageName: 'nitro-ui-background-downloader',
    readmePath: 'packages/nitro-ui-background-downloader/README.md',
    siteUrl: 'https://nitro-ui-background-downloader.mintlify.app',
  },
]
