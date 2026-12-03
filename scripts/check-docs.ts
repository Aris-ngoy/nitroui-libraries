import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { createNitroWind } from '../packages/nitrowind/src/core'
import type { ResolveContext } from '../packages/nitrowind/src/types'

const REPO_ROOT = resolve(import.meta.dir, '..')

const DOC_FILES = [
  'packages/nitrowind/README.md',
  ...readdirSync(join(REPO_ROOT, 'packages/nitrowind/docs'))
    .filter((entry) => entry.endsWith('.md'))
    .sort()
    .map((entry) => `packages/nitrowind/docs/${entry}`),
  'packages/nitrowind-native/README.md',
]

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
        // CommonMark: backtick info strings cannot contain backticks
        if (fence[0] === '`' && info.includes('`')) continue
        openFenceChar = fence[0] as '`' | '~'
        openFenceLen = fence.length
        openIndent = indent.length
        const tokens = info ? info.split(/\s+/) : []
        lang = (tokens[0] ?? '').toLowerCase()
        meta = tokens.slice(1)
        startLine = i + 2 // 1-based line of first code line
        body = []
      }
    } else {
      const closePattern = new RegExp(`^[ \\t]*${openFenceChar}{${openFenceLen},}[ \\t]*$`)
      if (closePattern.test(line)) {
        blocks.push({
          file,
          startLine,
          lang,
          meta,
          code: body.join('\n'),
        })
        openFenceChar = null
      } else {
        // Strip up to openIndent leading spaces so list-indented blocks compile cleanly.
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
  // Skip template expressions or placeholder patterns like `<name>:` or `...`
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

  // 1. className="..." or className={'...'} or className={"..."}
  const classNameRegex = /\bclassName=(?:"([^"\n]+)"|\{\s*'([^'\n]+)'\s*\}|\{\s*"([^"\n]+)"\s*\})/g
  for (const match of text.matchAll(classNameRegex)) {
    const value = match[1] ?? match[2] ?? match[3] ?? ''
    if (isStaticClassCandidate(value)) {
      examples.push({ file, line: lineAt(match.index), source: 'className', value })
    }
  }

  // 2. tw('...') or tw("...")
  const twRegex = /\btw\(\s*(?:'([^'\n]+)'|"([^"\n]+)")\s*\)/g
  for (const match of text.matchAll(twRegex)) {
    const value = match[1] ?? match[2] ?? ''
    if (isStaticClassCandidate(value)) {
      examples.push({ file, line: lineAt(match.index), source: 'tw', value })
    }
  }

  // 3. cn(...) — extract string literal arguments inside the call
  const cnCallRegex = /\bcn\(([^()\n]+)\)/g
  for (const match of text.matchAll(cnCallRegex)) {
    const args = match[1]!
    const strRegex = /'([^'\n]+)'|"([^"\n]+)"/g
    for (const strMatch of args.matchAll(strRegex)) {
      const value = strMatch[1] ?? strMatch[2] ?? ''
      if (isStaticClassCandidate(value)) {
        examples.push({
          file,
          line: lineAt(match.index),
          source: 'cn',
          value,
        })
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
      // Extract inline code spans `...`
      const inlineRegex = /`([^`\n]+)`/g
      for (const match of line.matchAll(inlineRegex)) {
        examples.push(...extractClassExamplesFromText(file, match[1]!, i + 1))
      }
    } else {
      const closePattern = new RegExp(`^[ \\t]*${openFenceChar}{${openFenceLen},}[ \\t]*$`)
      if (closePattern.test(line)) {
        openFenceChar = null
      }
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
    // Link workspace node_modules so bundler resolution finds nitro-ui-renderer, react, etc.
    symlinkSync(join(REPO_ROOT, 'node_modules'), join(tempDir, 'node_modules'), 'dir')

    // Provide a stub ./App for usage snippets that import `{ App } from './App'`.
    writeFileSync(join(tempDir, 'App.tsx'), 'export function App() {\n  return null\n}\n')

    // Ensure nitrowind's `nitro-ui-renderer` ViewPropsExtension augmentation is loaded
    // even for snippets that only use JSX (`jsxImportSource: "nitrowind"`).
    writeFileSync(join(tempDir, '_env.d.ts'), "import 'nitrowind'\n")

    const fileMap = new Map<string, CodeBlock>()
    toCheck.forEach((block, index) => {
      const ext = block.lang === 'tsx' ? 'tsx' : 'ts'
      const slug = block.file.replace(/[^a-zA-Z0-9]+/g, '_')
      const fileName = `snippet_${String(index + 1).padStart(2, '0')}_${slug}_L${block.startLine}.${ext}`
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

  // Resolve under multiple contexts so every variant branch (dark/light, themes,
  // breakpoints, orientation, platform, reducedMotion) actually executes.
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

function main() {
  const allBlocks: CodeBlock[] = []
  const allClassExamples: ClassExample[] = []

  for (const relPath of DOC_FILES) {
    const fullPath = join(REPO_ROOT, relPath)
    if (!existsSync(fullPath)) {
      console.error(`check:docs: missing doc file ${relPath}`)
      process.exit(1)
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

  if (tsResult.errors.length > 0 || classErrors.length > 0) {
    if (tsResult.errors.length > 0) {
      console.error('check:docs: TypeScript errors in doc code blocks:')
      for (const err of tsResult.errors) {
        console.error(`  ${err}`)
      }
    }
    if (classErrors.length > 0) {
      console.error('check:docs: className/tw/cn resolution errors:')
      for (const err of classErrors) {
        console.error(`  ${err}`)
      }
    }
    process.exit(1)
  }

  console.log(
    `check:docs: OK (${DOC_FILES.length} files, ${tsResult.checked} TS/TSX blocks typechecked, ${tsResult.skipped} skipped, ${allClassExamples.length} class examples resolved)`,
  )
}

main()
