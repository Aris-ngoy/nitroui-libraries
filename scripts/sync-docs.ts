import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { DOCS_BRAND, DOCS_PACKAGES, type DocsPackageConfig, HUB_SITE } from './docs-config'

const REPO_ROOT = resolve(import.meta.dir, '..')

export interface MintlifyGroup {
  group: string
  pages: (string | MintlifyGroup)[]
}

export interface MintlifyTab {
  tab: string
  groups?: MintlifyGroup[]
  pages?: (string | MintlifyGroup)[]
}

export interface MintlifyRedirect {
  source: string
  destination: string
}

export interface MintlifyDocsJson {
  $schema: string
  theme: string
  name: string
  colors: {
    primary: string
    light: string
    dark: string
  }
  favicon: string
  logo: {
    light: string
    dark: string
  }
  navbar?: {
    links?: { label: string; href: string }[]
    primary?: { type: string; href: string }
  }
  navigation: {
    tabs?: MintlifyTab[]
    products?: {
      product: string
      description?: string
      icon?: string
      groups?: MintlifyGroup[]
      tabs?: MintlifyTab[]
      pages?: (string | MintlifyGroup)[]
    }[]
  }
  footer?: {
    socials?: Record<string, string>
  }
  redirects?: MintlifyRedirect[]
}

const SKIP_ENTRIES = new Set(['docs.json', '.mintignore', 'adr', 'logo', 'urls.json'])

function walkMdxFiles(rootDir: string, currentDir = rootDir): string[] {
  if (!existsSync(currentDir)) return []
  const results: string[] = []
  for (const entry of readdirSync(currentDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (currentDir === rootDir && SKIP_ENTRIES.has(entry.name)) continue
    const fullPath = join(currentDir, entry.name)
    if (entry.isDirectory()) {
      results.push(...walkMdxFiles(rootDir, fullPath))
    } else if (entry.isFile() && (entry.name.endsWith('.mdx') || entry.name.endsWith('.md'))) {
      results.push(relative(rootDir, fullPath))
    }
  }
  return results
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Rewrites markdown/JSX links when copying a package's `.mdx` file into `apps/docs/<slug>/`:
 * - Cross-package `https://<other-pkg>.mintlify.app/...` -> `/<other-slug>/...`
 * - Hub `https://nitroui-libraries.mintlify.app/...` -> `/...`
 * - Same-package root-relative `/foo/bar` -> `/<slug>/foo/bar` (skipping `/logo/` and already-prefixed paths)
 */
export function rewriteLinksForHub(content: string, pkg: DocsPackageConfig): string {
  const lines = content.split('\n')
  let openFenceChar: '`' | '~' | null = null
  let openFenceLen = 0

  const rewritten = lines.map((line) => {
    if (openFenceChar === null) {
      const fenceMatch = /^[ \t]*(`{3,}|~{3,})(.*)$/.exec(line)
      if (fenceMatch && !(fenceMatch[1]![0] === '`' && fenceMatch[2]!.includes('`'))) {
        openFenceChar = fenceMatch[1]![0] as '`' | '~'
        openFenceLen = fenceMatch[1]!.length
        return line
      }
      return rewriteLineLinks(line, pkg)
    }
    const closePattern = new RegExp(`^[ \\t]*${openFenceChar}{${openFenceLen},}[ \\t]*$`)
    if (closePattern.test(line)) {
      openFenceChar = null
    }
    return line
  })

  return rewritten.join('\n')
}

function rewriteTargetUrl(rawUrl: string, pkg: DocsPackageConfig): string {
  // Rewrite hub site URL to internal root path
  const hubPrefix = HUB_SITE.siteUrl
  if (rawUrl === hubPrefix || rawUrl === `${hubPrefix}/`) {
    return '/hub/overview'
  }
  if (rawUrl.startsWith(`${hubPrefix}/`)) {
    return rawUrl.slice(hubPrefix.length)
  }

  // Rewrite any package siteUrl to internal `/<target.slug>/...`
  for (const target of DOCS_PACKAGES) {
    if (rawUrl === target.siteUrl || rawUrl === `${target.siteUrl}/`) {
      return `/${target.slug}`
    }
    if (rawUrl.startsWith(`${target.siteUrl}/`)) {
      return `/${target.slug}${rawUrl.slice(target.siteUrl.length)}`
    }
  }

  // Rewrite same-package root-relative links `/...` -> `/<pkg.slug>/...`
  if (rawUrl.startsWith('/') && !rawUrl.startsWith('//') && !rawUrl.startsWith('/logo/')) {
    const alreadyPrefixed = DOCS_PACKAGES.some((p) => rawUrl === `/${p.slug}` || rawUrl.startsWith(`/${p.slug}/`))
    if (!alreadyPrefixed && !rawUrl.startsWith('/hub/')) {
      return `/${pkg.slug}${rawUrl}`
    }
  }

  return rawUrl
}

const MEDIA_EXTENSIONS = new Set(['.png', '.gif', '.jpg', '.jpeg', '.webp', '.svg', '.mp4', '.webm'])

function walkMediaFiles(rootDir: string, subDir = 'images'): string[] {
  const dir = join(rootDir, subDir)
  if (!existsSync(dir)) return []
  const results: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const rel = `${subDir}/${entry.name}`
    if (entry.isDirectory()) {
      results.push(...walkMediaFiles(rootDir, rel))
    } else if (entry.isFile()) {
      const ext = entry.name.slice(entry.name.lastIndexOf('.')).toLowerCase()
      if (MEDIA_EXTENSIONS.has(ext)) results.push(rel)
    }
  }
  return results
}

function rewriteLineLinks(line: string, pkg: DocsPackageConfig): string {
  // 1. Markdown links and images `[label](url)` / `![alt](url)`
  let out = line.replace(/(\[[^\]]*\]\()([^)\s]+)(\))/g, (_match, pre: string, url: string, post: string) => {
    return `${pre}${rewriteTargetUrl(url, pkg)}${post}`
  })
  // 2. JSX `href="..."` and `src="..."` attributes (e.g., `<Card href="...">`, `<img src="/images/..." />`)
  out = out.replace(/(\b(?:href|src)=")([^"]+)(")/g, (_match, pre: string, url: string, post: string) => {
    return `${pre}${rewriteTargetUrl(url, pkg)}${post}`
  })
  return out
}

function prefixPages(pages: (string | MintlifyGroup)[], slug: string): (string | MintlifyGroup)[] {
  return pages.map((item) => {
    if (typeof item === 'string') {
      return `${slug}/${item}`
    }
    return {
      group: item.group,
      pages: prefixPages(item.pages, slug),
    }
  })
}

function prefixGroups(groups: MintlifyGroup[], slug: string): MintlifyGroup[] {
  return groups.map((group) => ({
    group: group.group,
    pages: prefixPages(group.pages, slug),
  }))
}

function prefixTabs(tabs: MintlifyTab[], slug: string): MintlifyTab[] {
  return tabs.map((tab) => ({
    tab: tab.tab,
    ...(tab.groups ? { groups: prefixGroups(tab.groups, slug) } : {}),
    ...(tab.pages ? { pages: prefixPages(tab.pages, slug) } : {}),
  }))
}

function prefixRedirectPath(path: string, slug: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`
  if (normalized.startsWith(`/${slug}/`) || normalized === `/${slug}`) return normalized
  return `/${slug}${normalized}`
}

export interface SyncOutput {
  /** Map of repo-relative file path -> expected UTF-8 content or raw bytes. */
  files: Map<string, string | Buffer>
  /** Repo-relative directories owned by sync (stale files inside them are removed). */
  ownedDirs: string[]
}

export function computeSyncedFiles(): SyncOutput {
  const files = new Map<string, string | Buffer>()
  const ownedDirs: string[] = []

  // 1. Sync shared logo assets from apps/docs/logo/ into each package's docs/logo/
  const sharedLogoDir = join(REPO_ROOT, HUB_SITE.docsDir, 'logo')
  const logoAssets = existsSync(sharedLogoDir)
    ? readdirSync(sharedLogoDir)
        .filter((f) => f.endsWith('.svg') || f.endsWith('.png'))
        .sort()
    : []

  const products: NonNullable<MintlifyDocsJson['navigation']['products']> = [
    {
      product: HUB_SITE.overview.product,
      description: HUB_SITE.overview.description,
      icon: HUB_SITE.overview.icon,
      groups: HUB_SITE.overview.groups.map((g) => ({ group: g.group, pages: [...g.pages] })),
    },
  ]

  const mergedRedirects: MintlifyRedirect[] = []

  // Include hub-level redirects if a hub-redirects.json exists
  const hubRedirectsPath = join(REPO_ROOT, HUB_SITE.docsDir, 'hub', 'redirects.json')
  if (existsSync(hubRedirectsPath)) {
    const hubRedirects = JSON.parse(readFileSync(hubRedirectsPath, 'utf8')) as MintlifyRedirect[]
    mergedRedirects.push(...hubRedirects)
  }

  for (const pkg of DOCS_PACKAGES) {
    const pkgDocsRoot = join(REPO_ROOT, pkg.docsDir)
    const pkgDocsJsonPath = join(pkgDocsRoot, 'docs.json')
    if (!existsSync(pkgDocsJsonPath)) {
      throw new Error(`Missing ${pkg.docsDir}/docs.json`)
    }

    // Sync logos into package docs/logo/
    const pkgLogoRelDir = `${pkg.docsDir}/logo`
    ownedDirs.push(pkgLogoRelDir)
    for (const asset of logoAssets) {
      const content = readFileSync(join(sharedLogoDir, asset), 'utf8')
      files.set(`${pkgLogoRelDir}/${asset}`, content)
    }

    // Read package docs.json and build hub product entry
    const pkgDocsJson = JSON.parse(readFileSync(pkgDocsJsonPath, 'utf8')) as MintlifyDocsJson
    const tabs = pkgDocsJson.navigation.tabs ?? []
    products.push({
      product: pkg.name,
      description: pkg.description,
      icon: pkg.icon,
      tabs: prefixTabs(tabs, pkg.slug),
    })

    if (pkgDocsJson.redirects && pkgDocsJson.redirects.length > 0) {
      for (const redirect of pkgDocsJson.redirects) {
        mergedRedirects.push({
          source: prefixRedirectPath(redirect.source, pkg.slug),
          destination: prefixRedirectPath(redirect.destination, pkg.slug),
        })
      }
    }

    // Copy and rewrite all .mdx/.md pages into apps/docs/<slug>/
    const hubPkgRelDir = `${HUB_SITE.docsDir}/${pkg.slug}`
    ownedDirs.push(hubPkgRelDir)
    for (const relFile of walkMdxFiles(pkgDocsRoot)) {
      const sourceContent = readFileSync(join(pkgDocsRoot, relFile), 'utf8')
      const rewritten = rewriteLinksForHub(sourceContent, pkg)
      files.set(`${hubPkgRelDir}/${relFile}`, rewritten)
    }

    // Copy binary media assets under images/ into apps/docs/<slug>/images/
    for (const relMedia of walkMediaFiles(pkgDocsRoot)) {
      files.set(`${hubPkgRelDir}/${relMedia}`, readFileSync(join(pkgDocsRoot, relMedia)))
    }
  }

  const hubDocsJson: MintlifyDocsJson = {
    $schema: 'https://mintlify.com/docs.json',
    theme: DOCS_BRAND.theme,
    name: HUB_SITE.name,
    colors: { ...DOCS_BRAND.colors },
    favicon: '/logo/favicon.svg',
    logo: {
      light: '/logo/light.svg',
      dark: '/logo/dark.svg',
    },
    navbar: {
      primary: {
        type: 'github',
        href: DOCS_BRAND.githubUrl,
      },
    },
    navigation: {
      products,
    },
    footer: {
      socials: {
        github: DOCS_BRAND.githubUrl,
      },
    },
    ...(mergedRedirects.length > 0 ? { redirects: mergedRedirects } : {}),
  }

  files.set(`${HUB_SITE.docsDir}/docs.json`, `${JSON.stringify(hubDocsJson, null, 2)}\n`)

  return { files, ownedDirs }
}

function walkAllFiles(dir: string, base = dir): string[] {
  if (!existsSync(dir)) return []
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      out.push(...walkAllFiles(full, base))
    } else if (entry.isFile()) {
      out.push(relative(base, full))
    }
  }
  return out
}

function contentMatches(fullPath: string, expected: string | Buffer): boolean {
  if (!existsSync(fullPath)) return false
  if (typeof expected === 'string') {
    return readFileSync(fullPath, 'utf8') === expected
  }
  return readFileSync(fullPath).equals(expected)
}

export function checkSyncDrift(): string[] {
  const { files, ownedDirs } = computeSyncedFiles()
  const errors: string[] = []

  for (const [relPath, expected] of files) {
    const fullPath = join(REPO_ROOT, relPath)
    if (!existsSync(fullPath)) {
      errors.push(`Missing synced file: ${relPath} (run \`bun run docs:sync\`)`)
      continue
    }
    if (!contentMatches(fullPath, expected)) {
      errors.push(`Out-of-date synced file: ${relPath} (run \`bun run docs:sync\`)`)
    }
  }

  for (const ownedDir of ownedDirs) {
    const fullOwned = join(REPO_ROOT, ownedDir)
    for (const relFile of walkAllFiles(fullOwned)) {
      const repoRel = `${ownedDir}/${relFile}`
      if (!files.has(repoRel)) {
        errors.push(`Stale synced file: ${repoRel} (run \`bun run docs:sync\`)`)
      }
    }
  }

  // Silence unused helper warning if needed
  void escapeRegExp

  return errors
}

export function applySync(): { written: number; removed: number } {
  const { files, ownedDirs } = computeSyncedFiles()
  let written = 0
  let removed = 0

  for (const ownedDir of ownedDirs) {
    const fullOwned = join(REPO_ROOT, ownedDir)
    for (const relFile of walkAllFiles(fullOwned)) {
      const repoRel = `${ownedDir}/${relFile}`
      if (!files.has(repoRel)) {
        rmSync(join(REPO_ROOT, repoRel), { force: true })
        removed++
      }
    }
  }

  for (const [relPath, content] of files) {
    const fullPath = join(REPO_ROOT, relPath)
    mkdirSync(dirname(fullPath), { recursive: true })
    if (!contentMatches(fullPath, content)) {
      if (typeof content === 'string') {
        writeFileSync(fullPath, content, 'utf8')
      } else {
        writeFileSync(fullPath, content)
      }
      written++
    }
  }

  return { written, removed }
}

if (import.meta.main) {
  const checkOnly = process.argv.includes('--check')
  if (checkOnly) {
    const errors = checkSyncDrift()
    if (errors.length > 0) {
      console.error('docs:sync --check failed:')
      for (const err of errors) console.error(`  ${err}`)
      process.exit(1)
    }
    console.log('docs:sync --check: OK')
  } else {
    const { written, removed } = applySync()
    console.log(`docs:sync: updated ${written} file(s), removed ${removed} stale file(s)`)
  }
}
