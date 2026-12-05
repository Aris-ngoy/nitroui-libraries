import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { createNitroWind } from '../packages/nitrowind/src/core'
import type { ResolveContext } from '../packages/nitrowind/src/types'
import { DOCS_PACKAGES, type DocsPackageConfig, HUB_SITE } from './docs-config'
import { checkSyncDrift, type MintlifyDocsJson, type MintlifyGroup } from './sync-docs'

const REPO_ROOT = resolve(import.meta.dir, '..')

const SKIP_DOC_ENTRIES = new Set(['docs.json', '.mintignore', 'adr', 'logo', 'urls.json', 'redirects.json'])

interface CodeBlock {
  file: string
  /** 1-based line number of the first line inside the fence. */
  startLine: number
  lang: string
  meta: string[]
  code: string
}

interface ClassExample {
  file: string
  line: number
  source: 'className' | 'tw' | 'cn'
  value: string
}

interface Heading {
  level: number
  text: string
  slug: string
  line: number
}

interface SiteDescriptor {
  name: string
  docsDir: string
  siteUrl: string
}

function walkDocFiles(rootDir: string, currentDir = rootDir): string[] {
  if (!existsSync(currentDir)) return []
  const out: string[] = []
  for (const entry of readdirSync(currentDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (currentDir === rootDir && SKIP_DOC_ENTRIES.has(entry.name)) continue
    const full = join(currentDir, entry.name)
    if (entry.isDirectory()) {
      out.push(...walkDocFiles(rootDir, full))
    } else if (entry.isFile() && (entry.name.endsWith('.mdx') || entry.name.endsWith('.md'))) {
      out.push(relative(rootDir, full))
    }
  }
  return out
}

/** GitHub/Mintlify-compatible heading slugifier. */
function slugifyHeading(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
}

function stripFrontmatter(content: string): { body: string; lineOffset: number } {
  if (!content.startsWith('---\n') && !content.startsWith('---\r\n')) {
    return { body: content, lineOffset: 0 }
  }
  const lines = content.split(/\r?\n/)
  for (let i = 1; i < lines.length; i++) {
    if (lines[i] === '---') {
      return { body: lines.slice(i + 1).join('\n'), lineOffset: i + 1 }
    }
  }
  return { body: content, lineOffset: 0 }
}

function extractHeadings(content: string): Heading[] {
  const { body, lineOffset } = stripFrontmatter(content)
  const lines = body.split(/\r?\n/)
  const headings: Heading[] = []
  const slugCounts = new Map<string, number>()

  let openFenceChar: '`' | '~' | null = null
  let openFenceLen = 0

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    if (openFenceChar === null) {
      const fenceMatch = /^[ \t]*(`{3,}|~{3,})(.*)$/.exec(line)
      if (fenceMatch && !(fenceMatch[1]![0] === '`' && fenceMatch[2]!.includes('`'))) {
        openFenceChar = fenceMatch[1]![0] as '`' | '~'
        openFenceLen = fenceMatch[1]!.length
        continue
      }
      const headingMatch = /^(#{1,6})\s+(.+?)\s*$/.exec(line)
      if (headingMatch) {
        const level = headingMatch[1]!.length
        const text = headingMatch[2]!.replace(/\s+#+\s*$/, '').trim()
        const baseSlug = slugifyHeading(text)
        const count = slugCounts.get(baseSlug) ?? 0
        slugCounts.set(baseSlug, count + 1)
        const slug = count === 0 ? baseSlug : `${baseSlug}-${count}`
        headings.push({ level, text, slug, line: lineOffset + i + 1 })
      }
    } else {
      const closePattern = new RegExp(`^[ \\t]*${openFenceChar}{${openFenceLen},}[ \\t]*$`)
      if (closePattern.test(line)) openFenceChar = null
    }
  }

  return headings
}

function extractExplicitIds(content: string): Set<string> {
  const ids = new Set<string>()
  for (const match of content.matchAll(/\bid="([^"]+)"/g)) {
    ids.add(match[1]!)
  }
  return ids
}

function extractCodeBlocks(file: string, content: string): CodeBlock[] {
  const lines = content.split(/\r?\n/)
  const blocks: CodeBlock[] = []

  let openFenceChar: '`' | '~' | null = null
  let openFenceLen = 0
  let openIndent = 0
  let lang = ''
  let meta: string[] = []
  let startLine = 0
  let body: string[] = []

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    if (openFenceChar === null) {
      const match = /^([ \t]*)(`{3,}|~{3,})(.*)$/.exec(line)
      if (match) {
        const indent = match[1]!
        const fence = match[2]!
        const info = match[3]!.trim()
        if (fence[0] === '`' && info.includes('`')) continue
        openFenceChar = fence[0] as '`' | '~'
        openFenceLen = fence.length
        openIndent = indent.length
        const tokens = info ? info.split(/\s+/) : []
        lang = (tokens[0] ?? '').toLowerCase()
        meta = tokens.slice(1)
        startLine = i + 2
        body = []
      }
    } else {
      const closePattern = new RegExp(`^[ \\t]*${openFenceChar}{${openFenceLen},}[ \\t]*$`)
      if (closePattern.test(line)) {
        blocks.push({ file, startLine, lang, meta, code: body.join('\n') })
        openFenceChar = null
      } else {
        let stripped = line
        if (openIndent > 0) {
          const leadingSpaces = /^ */.exec(line)![0].length
          stripped = line.slice(Math.min(leadingSpaces, openIndent))
        }
        body.push(stripped)
      }
    }
  }

  return blocks
}

function isStaticClassCandidate(value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed) return false
  if (trimmed.includes('${') || trimmed.includes('<') || trimmed.includes('>') || trimmed.includes('...')) {
    return false
  }
  return true
}

function extractClassExamplesFromText(file: string, text: string, baseLine: number): ClassExample[] {
  const examples: ClassExample[] = []

  const lineAt = (offset: number): number => {
    let line = baseLine
    for (let i = 0; i < offset; i++) {
      if (text.charCodeAt(i) === 10) line++
    }
    return line
  }

  const classNameRegex = /\bclassName=(?:"([^"\n]+)"|\{\s*'([^'\n]+)'\s*\}|\{\s*"([^"\n]+)"\s*\})/g
  for (const match of text.matchAll(classNameRegex)) {
    const value = match[1] ?? match[2] ?? match[3] ?? ''
    if (isStaticClassCandidate(value)) {
      examples.push({ file, line: lineAt(match.index), source: 'className', value })
    }
  }

  const twRegex = /\btw\(\s*(?:'([^'\n]+)'|"([^"\n]+)")\s*\)/g
  for (const match of text.matchAll(twRegex)) {
    const value = match[1] ?? match[2] ?? ''
    if (isStaticClassCandidate(value)) {
      examples.push({ file, line: lineAt(match.index), source: 'tw', value })
    }
  }

  const cnCallRegex = /\bcn\(([^()\n]+)\)/g
  for (const match of text.matchAll(cnCallRegex)) {
    const args = match[1]!
    const strRegex = /'([^'\n]+)'|"([^"\n]+)"/g
    for (const strMatch of args.matchAll(strRegex)) {
      const value = strMatch[1] ?? strMatch[2] ?? ''
      if (isStaticClassCandidate(value)) {
        examples.push({ file, line: lineAt(match.index), source: 'cn', value })
      }
    }
  }

  return examples
}

function extractInlineClassExamples(file: string, content: string): ClassExample[] {
  const lines = content.split(/\r?\n/)
  const examples: ClassExample[] = []
  let openFenceChar: '`' | '~' | null = null
  let openFenceLen = 0

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    if (openFenceChar === null) {
      const fenceMatch = /^[ \t]*(`{3,}|~{3,})(.*)$/.exec(line)
      if (fenceMatch && !(fenceMatch[1]![0] === '`' && fenceMatch[2]!.includes('`'))) {
        openFenceChar = fenceMatch[1]![0] as '`' | '~'
        openFenceLen = fenceMatch[1]!.length
        continue
      }
      const inlineRegex = /`([^`\n]+)`/g
      for (const match of line.matchAll(inlineRegex)) {
        examples.push(...extractClassExamplesFromText(file, match[1]!, i + 1))
      }
    } else {
      const closePattern = new RegExp(`^[ \\t]*${openFenceChar}{${openFenceLen},}[ \\t]*$`)
      if (closePattern.test(line)) openFenceChar = null
    }
  }

  return examples
}

function hasModuleSyntax(code: string): boolean {
  return /^\s*(?:import|export)\b/m.test(code)
}

function typecheckCodeBlocks(blocks: CodeBlock[]): { checked: number; skipped: number; errors: string[] } {
  const tsLangs = new Set(['ts', 'tsx', 'typescript'])
  const candidates = blocks.filter((b) => tsLangs.has(b.lang))
  const toCheck = candidates.filter((b) => !b.meta.includes('no-check'))
  const skipped = candidates.length - toCheck.length

  if (toCheck.length === 0) {
    return { checked: 0, skipped, errors: [] }
  }

  const tempDir = mkdtempSync(join(tmpdir(), 'nitrowind-check-docs-'))
  try {
    symlinkSync(join(REPO_ROOT, 'node_modules'), join(tempDir, 'node_modules'), 'dir')
    writeFileSync(join(tempDir, 'App.tsx'), 'export function App() {\n  return null\n}\n')
    writeFileSync(join(tempDir, '_env.d.ts'), "import 'nitrowind'\n")

    const fileMap = new Map<string, CodeBlock>()
    toCheck.forEach((block, index) => {
      const ext = block.lang === 'tsx' ? 'tsx' : 'ts'
      const slug = block.file.replace(/[^a-zA-Z0-9]+/g, '_')
      const fileName = `snippet_${String(index + 1).padStart(3, '0')}_${slug}_L${block.startLine}.${ext}`
      const source = hasModuleSyntax(block.code) ? `${block.code}\n` : `${block.code}\nexport {}\n`
      writeFileSync(join(tempDir, fileName), source)
      fileMap.set(fileName, block)
    })

    const tsconfig = {
      compilerOptions: {
        target: 'esnext',
        module: 'esnext',
        moduleResolution: 'bundler',
        lib: ['ESNext'],
        jsx: 'react-jsx',
        jsxImportSource: 'nitrowind',
        strict: true,
        noEmit: true,
        skipLibCheck: true,
        noUnusedLocals: false,
        noUnusedParameters: false,
        paths: {
          nitrowind: [join(REPO_ROOT, 'packages/nitrowind/src/index.ts')],
          'nitrowind/jsx-runtime': [join(REPO_ROOT, 'packages/nitrowind/src/jsx-runtime.ts')],
          'nitrowind/jsx-dev-runtime': [join(REPO_ROOT, 'packages/nitrowind/src/jsx-dev-runtime.ts')],
          'nitrowind-native': [join(REPO_ROOT, 'packages/nitrowind-native/src/index.ts')],
          'nitro-ui-background-downloader': [join(REPO_ROOT, 'packages/nitro-ui-background-downloader/src/index.ts')],
        },
      },
      include: ['./*.ts', './*.tsx', './*.d.ts'],
    }
    writeFileSync(join(tempDir, 'tsconfig.json'), JSON.stringify(tsconfig, null, 2))

    const tscBin = join(REPO_ROOT, 'node_modules/.bin/tsc')
    const proc = Bun.spawnSync([tscBin, '--noEmit', '-p', join(tempDir, 'tsconfig.json'), '--pretty', 'false'], {
      cwd: REPO_ROOT,
      stdout: 'pipe',
      stderr: 'pipe',
    })

    if (proc.exitCode === 0) {
      return { checked: toCheck.length, skipped, errors: [] }
    }

    const rawOutput = `${proc.stdout.toString()}${proc.stderr.toString()}`.trim()
    const mappedErrors = rawOutput.split(/\r?\n/).map((line) => {
      const match = /^(.+?)\((\d+),(\d+)\): (.+)$/.exec(line)
      if (!match) return line
      const filePath = match[1]!
      const snippetLine = Number(match[2]!)
      const col = match[3]!
      const message = match[4]!
      const rel = relative(tempDir, resolve(REPO_ROOT, filePath))
      const block = fileMap.get(rel)
      if (!block) return line
      const originalLine = block.startLine + snippetLine - 1
      return `${block.file}:${originalLine}:${col}: ${message}`
    })

    return { checked: toCheck.length, skipped, errors: mappedErrors }
  } finally {
    rmSync(tempDir, { recursive: true, force: true })
  }
}

function verifyClassExamples(examples: ClassExample[]): string[] {
  const nw = createNitroWind({
    unknownClasses: 'throw',
    variables: {
      '--brand': '#4f46e5',
      '--surface': '#ffffff',
      '--ink': '#18181b',
      '--radius-card': '16px',
      '--heading-size': '18px',
      '--alpha-tint': 0.2,
      '--color-primary': '#4f46e5',
    },
    themes: {
      dark: {
        colorScheme: 'dark',
        variables: {
          '--brand': '#818cf8',
          '--surface': '#18181b',
          '--ink': '#fafafa',
        },
      },
      premium: {
        colorScheme: 'dark',
        variables: {
          '--brand': '#f59e0b',
          '--surface': '#1c1917',
          '--ink': '#fef3c7',
        },
      },
      ocean: {
        colorScheme: 'light',
      },
    },
  })

  const contexts: ResolveContext[] = [
    {
      theme: 'light',
      colorScheme: 'light',
      platform: 'ios',
      reducedMotion: false,
      viewport: { width: 390, height: 844 },
    },
    {
      theme: 'dark',
      colorScheme: 'dark',
      platform: 'android',
      reducedMotion: true,
      viewport: { width: 1400, height: 900 },
    },
    {
      theme: 'premium',
      colorScheme: 'dark',
      platform: 'ios',
      reducedMotion: false,
      viewport: { width: 1024, height: 768 },
    },
    {
      theme: 'ocean',
      colorScheme: 'light',
      platform: 'android',
      reducedMotion: false,
      viewport: { width: 640, height: 960 },
    },
  ]

  const errors: string[] = []
  const origWarn = console.warn
  const origError = console.error

  for (const example of examples) {
    const warnings: string[] = []
    console.warn = (...args: unknown[]) => {
      warnings.push(args.map(String).join(' '))
    }
    console.error = (...args: unknown[]) => {
      warnings.push(args.map(String).join(' '))
    }

    try {
      for (const ctx of contexts) {
        nw.resolve(example.value, ctx)
      }
      if (warnings.length > 0) {
        errors.push(
          `${example.file}:${example.line}: ${example.source}("${example.value}") emitted warnings: ${warnings.join('; ')}`,
        )
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      errors.push(`${example.file}:${example.line}: ${example.source}("${example.value}") failed: ${msg}`)
    } finally {
      console.warn = origWarn
      console.error = origError
    }
  }

  return errors
}

/** Strips JS/TS comments so export scanning only sees real code declarations. */
function stripTsComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/\/\/[^\n]*/g, '')
}

function resolveRelativeTsFile(fromFile: string, specifier: string): string | null {
  const base = resolve(dirname(fromFile), specifier)
  const candidates = [`${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  return null
}

/** Reads public exported symbol names from a TypeScript entry point (following `export * from`). */
function getPublicExports(entryPointRel: string): Set<string> {
  const visited = new Set<string>()
  const exports = new Set<string>()

  const visit = (fullPath: string) => {
    if (visited.has(fullPath)) return
    visited.add(fullPath)
    const clean = stripTsComments(readFileSync(fullPath, 'utf8'))

    // 1. Named export lists: `export [type] { a, type b as c } [from '...']`
    for (const match of clean.matchAll(/^\s*export\s+(?:type\s+)?\{([^}]+)\}/gm)) {
      const list = match[1]!
      for (const rawItem of list.split(',')) {
        const item = rawItem.trim().replace(/^type\s+/, '')
        if (!item) continue
        const asParts = item.split(/\s+as\s+/)
        const exportedName = (asParts[1] ?? asParts[0] ?? '').trim()
        if (exportedName) exports.add(exportedName)
      }
    }

    // 2. Direct declarations: `export [declare] [async] function|const|let|var|class|interface|type|enum Name`
    for (const match of clean.matchAll(
      /^\s*export\s+(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(?:function|const|let|var|class|interface|type|enum)\s+([A-Za-z_$][A-Za-z0-9_$]*)/gm,
    )) {
      exports.add(match[1]!)
    }

    // 3. Re-exports: `export [type] * from './...'`
    for (const match of clean.matchAll(/^\s*export\s+(?:type\s+)?\*\s+from\s+['"]([^'"]+)['"]/gm)) {
      const target = resolveRelativeTsFile(fullPath, match[1]!)
      if (target) visit(target)
    }
  }

  visit(join(REPO_ROOT, entryPointRel))
  return exports
}

interface ReferenceEntryLocation {
  name: string
  page: string
  anchor: string
  file: string
  line: number
}

function checkCoverageAndCrossLinks(pkg: DocsPackageConfig): {
  exportCount: number
  errors: string[]
} {
  const errors: string[] = []
  const excluded = new Set(pkg.excludedExports ?? [])
  const publicExports = getPublicExports(pkg.entryPoint)
  for (const name of excluded) publicExports.delete(name)

  const docsRoot = join(REPO_ROOT, pkg.docsDir)
  const allDocFiles = walkDocFiles(docsRoot)

  const refEntries = new Map<string, ReferenceEntryLocation>()
  const refFiles = allDocFiles.filter((f) => f.startsWith('reference/'))

  for (const relFile of refFiles) {
    const repoRel = `${pkg.docsDir}/${relFile}`
    const content = readFileSync(join(docsRoot, relFile), 'utf8')
    const page = `/${relFile.replace(/\.(mdx|md)$/, '')}`
    const headings = extractHeadings(content)
    const h2s = headings.filter((h) => h.level === 2)
    const lines = content.split(/\r?\n/)

    for (let i = 0; i < h2s.length; i++) {
      const h = h2s[i]!
      const name = h.text.replace(/^`|`$/g, '').trim()
      if (refEntries.has(name)) {
        errors.push(`${repoRel}:${h.line}: duplicate Reference entry "${name}"`)
      } else {
        refEntries.set(name, { name, page, anchor: h.slug, file: repoRel, line: h.line })
      }

      // Check Reference -> Learn link inside this entry's section body
      const nextLine = h2s[i + 1]?.line ?? lines.length + 1
      const sectionBody = lines.slice(h.line, nextLine - 1).join('\n')
      if (!/\]\(\/learn\/[^)]+\)/.test(sectionBody)) {
        errors.push(`${repoRel}:${h.line}: Reference entry "${name}" must link to at least one /learn/ heading`)
      }
    }
  }

  // Coverage: publicExports <-> refEntries
  for (const exp of [...publicExports].sort()) {
    if (!refEntries.has(exp)) {
      errors.push(`${pkg.docsDir}: public export "${exp}" from ${pkg.entryPoint} has no Reference entry`)
    }
  }
  for (const [entryName, loc] of refEntries) {
    if (!publicExports.has(entryName)) {
      errors.push(`${loc.file}:${loc.line}: Reference entry "${entryName}" is not a public export of ${pkg.entryPoint}`)
    }
  }

  // Cross-links: Learn & Guides -> Reference (every inline-code mention of a public export must link to its entry)
  const teachingFiles = allDocFiles.filter(
    (f) => f.startsWith('learn/') || f.startsWith('guides/') || f.startsWith('quick-start'),
  )
  for (const relFile of teachingFiles) {
    const repoRel = `${pkg.docsDir}/${relFile}`
    const content = readFileSync(join(docsRoot, relFile), 'utf8')
    const lines = content.split(/\r?\n/)
    let openFenceChar: '`' | '~' | null = null
    let openFenceLen = 0
    let inFrontmatter = lines[0] === '---'

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!
      if (inFrontmatter) {
        if (i > 0 && line === '---') inFrontmatter = false
        continue
      }
      if (openFenceChar === null) {
        const fenceMatch = /^[ \t]*(`{3,}|~{3,})(.*)$/.exec(line)
        if (fenceMatch && !(fenceMatch[1]![0] === '`' && fenceMatch[2]!.includes('`'))) {
          openFenceChar = fenceMatch[1]![0] as '`' | '~'
          openFenceLen = fenceMatch[1]!.length
          continue
        }
        // Skip markdown headings (headings don't link their own titles)
        if (/^#{1,6}\s/.test(line)) continue

        // Remove already-linked inline code `[`foo`](url)` before scanning for unlinked `` `foo` ``
        const withoutLinked = line.replace(/\[`[^`\n]+`\]\([^)\s]+\)/g, '')
        for (const match of withoutLinked.matchAll(/`([A-Za-z_][A-Za-z0-9_]*)`/g)) {
          const ident = match[1]!
          if (publicExports.has(ident)) {
            const loc = refEntries.get(ident)
            const expected = loc ? `${loc.page}#${loc.anchor}` : '/reference/...'
            errors.push(`${repoRel}:${i + 1}: unlinked export mention \`${ident}\` (link to ${expected})`)
          }
        }
      } else {
        const closePattern = new RegExp(`^[ \\t]*${openFenceChar}{${openFenceLen},}[ \\t]*$`)
        if (closePattern.test(line)) openFenceChar = null
      }
    }
  }

  return { exportCount: publicExports.size, errors }
}

function collectNavPages(docsJson: MintlifyDocsJson): string[] {
  const pages: string[] = []
  const visitItems = (items?: (string | MintlifyGroup)[]) => {
    if (!items) return
    for (const item of items) {
      if (typeof item === 'string') pages.push(item)
      else visitItems(item.pages)
    }
  }
  const visitGroups = (groups?: MintlifyGroup[]) => {
    if (!groups) return
    for (const g of groups) visitItems(g.pages)
  }
  if (docsJson.navigation.tabs) {
    for (const tab of docsJson.navigation.tabs) {
      visitGroups(tab.groups)
      visitItems(tab.pages)
    }
  }
  if (docsJson.navigation.products) {
    for (const product of docsJson.navigation.products) {
      visitGroups(product.groups)
      visitItems(product.pages)
      if (product.tabs) {
        for (const tab of product.tabs) {
          visitGroups(tab.groups)
          visitItems(tab.pages)
        }
      }
    }
  }
  return pages
}

interface SiteIndex {
  site: SiteDescriptor
  docsJson: MintlifyDocsJson
  /** Map of normalized page path (`/foo/bar`) -> set of valid anchor slugs on that page. */
  pages: Map<string, Set<string>>
  /** Sorted published URLs (page paths and page#anchor). */
  urls: string[]
}

function buildSiteIndex(site: SiteDescriptor): { index: SiteIndex; errors: string[] } {
  const errors: string[] = []
  const root = join(REPO_ROOT, site.docsDir)
  const docsJsonPath = join(root, 'docs.json')

  if (!existsSync(docsJsonPath)) {
    throw new Error(`Missing ${site.docsDir}/docs.json`)
  }
  const docsJson = JSON.parse(readFileSync(docsJsonPath, 'utf8')) as MintlifyDocsJson

  // Basic docs.json schema validation
  if (!docsJson.name) errors.push(`${site.docsDir}/docs.json: missing "name"`)
  if (!docsJson.theme) errors.push(`${site.docsDir}/docs.json: missing "theme"`)
  if (!docsJson.colors?.primary) errors.push(`${site.docsDir}/docs.json: missing "colors.primary"`)
  if (!docsJson.navigation?.tabs && !docsJson.navigation?.products) {
    errors.push(`${site.docsDir}/docs.json: navigation must define "tabs" or "products"`)
  }

  const diskFiles = walkDocFiles(root)
  const pages = new Map<string, Set<string>>()
  const urlSet = new Set<string>()

  for (const relFile of diskFiles) {
    const pagePath = `/${relFile.replace(/\.(mdx|md)$/, '')}`
    const content = readFileSync(join(root, relFile), 'utf8')
    const anchors = new Set<string>()
    for (const h of extractHeadings(content)) {
      anchors.add(h.slug)
      urlSet.add(`${pagePath}#${h.slug}`)
    }
    for (const id of extractExplicitIds(content)) {
      anchors.add(id)
    }
    pages.set(pagePath, anchors)
    urlSet.add(pagePath)
  }

  // Check nav <-> disk parity
  const navPages = collectNavPages(docsJson)
  const navSet = new Set<string>()
  for (const navPage of navPages) {
    const normalized = navPage.startsWith('/') ? navPage : `/${navPage}`
    navSet.add(normalized)
    if (!pages.has(normalized)) {
      errors.push(`${site.docsDir}/docs.json: navigation references missing page "${navPage}"`)
    }
  }
  for (const pagePath of pages.keys()) {
    if (!navSet.has(pagePath)) {
      errors.push(`${site.docsDir}: orphan doc page "${pagePath}" is not listed in docs.json navigation`)
    }
  }

  // Verify logo/favicon assets exist
  for (const asset of [docsJson.favicon, docsJson.logo?.light, docsJson.logo?.dark]) {
    if (asset && !existsSync(join(root, asset.replace(/^\//, '')))) {
      errors.push(`${site.docsDir}/docs.json: missing asset "${asset}"`)
    }
  }

  return {
    index: {
      site,
      docsJson,
      pages,
      urls: [...urlSet].sort(),
    },
    errors,
  }
}

function extractLinksFromMdx(content: string): { url: string; line: number }[] {
  const lines = content.split(/\r?\n/)
  const links: { url: string; line: number }[] = []
  let openFenceChar: '`' | '~' | null = null
  let openFenceLen = 0

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    if (openFenceChar === null) {
      const fenceMatch = /^[ \t]*(`{3,}|~{3,})(.*)$/.exec(line)
      if (fenceMatch && !(fenceMatch[1]![0] === '`' && fenceMatch[2]!.includes('`'))) {
        openFenceChar = fenceMatch[1]![0] as '`' | '~'
        openFenceLen = fenceMatch[1]!.length
        continue
      }
      for (const match of line.matchAll(/!?\[[^\]]*\]\(([^)\s]+)\)/g)) {
        links.push({ url: match[1]!, line: i + 1 })
      }
      for (const match of line.matchAll(/\b(?:href|src)="([^"]+)"/g)) {
        links.push({ url: match[1]!, line: i + 1 })
      }
    } else {
      const closePattern = new RegExp(`^[ \\t]*${openFenceChar}{${openFenceLen},}[ \\t]*$`)
      if (closePattern.test(line)) openFenceChar = null
    }
  }

  return links
}

function verifyLinksForSite(siteIndex: SiteIndex, allSiteIndexes: Map<string, SiteIndex>): string[] {
  const errors: string[] = []
  const root = join(REPO_ROOT, siteIndex.site.docsDir)
  const diskFiles = walkDocFiles(root)

  const checkTarget = (targetSite: SiteIndex, targetPathWithHash: string, sourceFile: string, line: number) => {
    const [rawPath = '', hash] = targetPathWithHash.split('#')
    const normalizedPath = rawPath === '' || rawPath === '/' ? '' : rawPath.replace(/\/$/, '')
    if (!normalizedPath) return

    const anchors = targetSite.pages.get(normalizedPath)
    if (!anchors) {
      errors.push(
        `${sourceFile}:${line}: broken link "${targetPathWithHash}" (page "${normalizedPath}" not found in ${targetSite.site.docsDir})`,
      )
      return
    }
    if (hash && !anchors.has(hash)) {
      errors.push(
        `${sourceFile}:${line}: broken anchor "${targetPathWithHash}" (anchor "#${hash}" not found on ${normalizedPath} in ${targetSite.site.docsDir})`,
      )
    }
  }

  for (const relFile of diskFiles) {
    const repoRel = `${siteIndex.site.docsDir}/${relFile}`
    const content = readFileSync(join(root, relFile), 'utf8')
    const currentPage = `/${relFile.replace(/\.(mdx|md)$/, '')}`

    for (const { url, line } of extractLinksFromMdx(content)) {
      if (url.startsWith('#')) {
        const anchor = url.slice(1)
        const anchors = siteIndex.pages.get(currentPage)
        if (!anchors?.has(anchor)) {
          errors.push(`${repoRel}:${line}: broken same-page anchor "${url}"`)
        }
        continue
      }

      if (url.startsWith('/') && !url.startsWith('//')) {
        if (url.startsWith('/logo/')) continue
        if (/\.(?:png|gif|jpg|jpeg|webp|svg|mp4|webm)$/i.test(url)) {
          const assetPath = join(root, url.replace(/^\//, ''))
          if (!existsSync(assetPath)) {
            errors.push(`${repoRel}:${line}: missing media asset "${url}" in ${siteIndex.site.docsDir}`)
          }
          continue
        }
        checkTarget(siteIndex, url, repoRel, line)
        continue
      }

      if (url.startsWith('http://') || url.startsWith('https://')) {
        // Check cross-package links targeting one of our own Mintlify sites
        for (const [siteUrl, targetSite] of allSiteIndexes) {
          if (url.startsWith(`${siteUrl}/`)) {
            checkTarget(targetSite, url.slice(siteUrl.length), repoRel, line)
            break
          }
        }
        continue
      }

      if (!url.startsWith('mailto:')) {
        errors.push(`${repoRel}:${line}: relative link "${url}" should use a root-relative Mintlify path ("/...")`)
      }
    }
  }

  return errors
}

function checkRedirectsAndUrls(siteIndex: SiteIndex, updateUrls: boolean): string[] {
  const errors: string[] = []
  const manifestPath = join(REPO_ROOT, siteIndex.site.docsDir, 'urls.json')

  if (updateUrls || !existsSync(manifestPath)) {
    writeFileSync(manifestPath, `${JSON.stringify(siteIndex.urls, null, 2)}\n`, 'utf8')
    return errors
  }

  const committed = JSON.parse(readFileSync(manifestPath, 'utf8')) as string[]
  const currentSet = new Set(siteIndex.urls)
  const redirects = siteIndex.docsJson.redirects ?? []
  const redirectSources = new Set(redirects.map((r) => (r.source.startsWith('/') ? r.source : `/${r.source}`)))

  // Validate redirect destinations resolve
  for (const r of redirects) {
    const dest = (r.destination.startsWith('/') ? r.destination : `/${r.destination}`).split('#')[0]!
    if (!siteIndex.pages.has(dest)) {
      errors.push(`${siteIndex.site.docsDir}/docs.json: redirect destination "${r.destination}" does not exist`)
    }
  }

  const removedUrls: string[] = []
  for (const url of committed) {
    if (!currentSet.has(url)) {
      removedUrls.push(url)
    }
  }

  for (const removed of removedUrls) {
    if (removed.includes('#')) {
      const [pagePath = '', anchor = ''] = removed.split('#')
      const pageExists = siteIndex.pages.has(pagePath)
      if (!pageExists && redirectSources.has(pagePath)) {
        continue
      }
      const hasAlias = siteIndex.pages.get(pagePath)?.has(anchor) ?? false
      if (!hasAlias) {
        errors.push(
          `${siteIndex.site.docsDir}/urls.json: removed anchor "${removed}" needs an alias (<span id="${anchor}" />) or page redirect`,
        )
      }
    } else if (!redirectSources.has(removed)) {
      errors.push(
        `${siteIndex.site.docsDir}/urls.json: removed page "${removed}" has no redirect in ${siteIndex.site.docsDir}/docs.json`,
      )
    }
  }

  const addedUrls = siteIndex.urls.filter((u) => !committed.includes(u))
  if (addedUrls.length > 0) {
    errors.push(
      `${siteIndex.site.docsDir}/urls.json: ${addedUrls.length} new URL(s) not in manifest (run \`bun run docs:update-urls\`)`,
    )
  }

  return errors
}

function main() {
  const updateUrls = process.argv.includes('--update-urls')

  // 1. Sync drift check
  const syncErrors = checkSyncDrift()

  // 2. Build site indexes & validate docs.json + nav parity
  const sites: SiteDescriptor[] = [
    ...DOCS_PACKAGES.map((p) => ({ name: p.name, docsDir: p.docsDir, siteUrl: p.siteUrl })),
    { name: HUB_SITE.name, docsDir: HUB_SITE.docsDir, siteUrl: HUB_SITE.siteUrl },
  ]
  const allSiteIndexes = new Map<string, SiteIndex>()
  const structureErrors: string[] = []
  for (const site of sites) {
    const { index, errors } = buildSiteIndex(site)
    allSiteIndexes.set(site.siteUrl, index)
    structureErrors.push(...errors)
  }

  // 3. Links check (standalone + cross-package + unified)
  const linkErrors: string[] = []
  for (const siteIndex of allSiteIndexes.values()) {
    linkErrors.push(...verifyLinksForSite(siteIndex, allSiteIndexes))
  }

  // 4. Coverage & Cross-links check per package
  const coverageErrors: string[] = []
  let totalExports = 0
  const exportsByPackage: string[] = []
  for (const pkg of DOCS_PACKAGES) {
    const result = checkCoverageAndCrossLinks(pkg)
    totalExports += result.exportCount
    exportsByPackage.push(`${pkg.packageName} ${result.exportCount}/${result.exportCount}`)
    coverageErrors.push(...result.errors)
  }

  // 5. Redirects & URL manifest check
  const redirectErrors: string[] = []
  for (const siteIndex of allSiteIndexes.values()) {
    redirectErrors.push(...checkRedirectsAndUrls(siteIndex, updateUrls))
  }

  // 6. Examples check (tsc + runtime createNitroWind class resolution)
  const exampleFiles: string[] = []
  for (const pkg of DOCS_PACKAGES) {
    exampleFiles.push(pkg.readmePath)
    for (const relFile of walkDocFiles(join(REPO_ROOT, pkg.docsDir))) {
      exampleFiles.push(`${pkg.docsDir}/${relFile}`)
    }
  }
  for (const relFile of walkDocFiles(join(REPO_ROOT, HUB_SITE.docsDir, 'hub'))) {
    exampleFiles.push(`${HUB_SITE.docsDir}/hub/${relFile}`)
  }

  const allBlocks: CodeBlock[] = []
  const allClassExamples: ClassExample[] = []
  for (const relPath of exampleFiles) {
    const fullPath = join(REPO_ROOT, relPath)
    if (!existsSync(fullPath)) {
      structureErrors.push(`Missing doc file ${relPath}`)
      continue
    }
    const content = readFileSync(fullPath, 'utf8')
    const blocks = extractCodeBlocks(relPath, content)
    allBlocks.push(...blocks)
    for (const block of blocks) {
      if (block.meta.includes('no-check')) continue
      allClassExamples.push(...extractClassExamplesFromText(relPath, block.code, block.startLine))
    }
    allClassExamples.push(...extractInlineClassExamples(relPath, content))
  }

  const tsResult = typecheckCodeBlocks(allBlocks)
  const classErrors = verifyClassExamples(allClassExamples)

  const groups: [string, string[]][] = [
    ['Sync drift', syncErrors],
    ['Mintlify structure', structureErrors],
    ['Links & anchors', linkErrors],
    ['Coverage & cross-links', coverageErrors],
    ['Redirects & URL manifest', redirectErrors],
    ['TypeScript examples', tsResult.errors],
    ['Class resolution', classErrors],
  ]

  const failing = groups.filter(([, errs]) => errs.length > 0)
  if (failing.length > 0) {
    for (const [label, errs] of failing) {
      console.error(`check:docs: ${label} errors (${errs.length}):`)
      for (const err of errs) {
        console.error(`  ${err}`)
      }
    }
    process.exit(1)
  }

  console.log(
    `check:docs: OK (${exampleFiles.length} files, ${totalExports} exports covered [${exportsByPackage.join(', ')}], ${tsResult.checked} TS/TSX blocks typechecked, ${tsResult.skipped} skipped, ${allClassExamples.length} class examples resolved, ${allSiteIndexes.size} Mintlify sites verified)`,
  )
}

main()
