import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const REPO_ROOT = resolve(import.meta.dir, '..')

const SEMVER_RE =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/

const EXPECTED_REPO_URL = 'git+https://github.com/Aris-ngoy/nitroui-libraries.git'

interface PackageJson {
  name: string
  version: string
  license?: string
  main?: string
  types?: string
  exports?: Record<string, string | Record<string, string>>
  dependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  repository?: { type?: string; url?: string; directory?: string }
  publishConfig?: { access?: string }
}

interface PackageSpec {
  dir: string
  relDir: string
  expectedName: string
  /** Package-relative files the packed tarball must contain, beyond the ones every package needs. */
  requiredPackedFiles?: readonly string[]
}

/** Package-relative directories of a Nitro module whose git-tracked files must ship exactly as tracked. */
const NITRO_SOURCE_DIRS = ['src', 'ios', 'android', 'nitrogen/generated'] as const

/** Kinds of file a Nitro module's tarball must contain at least one of, by directory prefix. */
const NITRO_REQUIRED_KINDS: ReadonlyArray<{ prefix: string; suffix: string; label: string }> = [
  { prefix: 'ios/', suffix: '.swift', label: 'Swift sources' },
  { prefix: 'android/src/main/java/', suffix: '.kt', label: 'Kotlin sources' },
  { prefix: 'nitrogen/generated/apple/', suffix: '.swift', label: 'generated Swift bindings' },
  { prefix: 'nitrogen/generated/android/', suffix: '.kt', label: 'generated Kotlin bindings' },
  { prefix: 'nitrogen/generated/shared/c++/', suffix: '.hpp', label: 'generated C++ bindings' },
  { prefix: 'nitrogen/generated/shared/javascript/', suffix: '.cjs', label: 'generated JavaScript bindings' },
]

const PACKAGES: readonly PackageSpec[] = [
  {
    dir: resolve(REPO_ROOT, 'packages/nitrowind'),
    relDir: 'packages/nitrowind',
    expectedName: 'nitrowind',
  },
  {
    dir: resolve(REPO_ROOT, 'packages/nitrowind-native'),
    relDir: 'packages/nitrowind-native',
    expectedName: 'nitrowind-native',
  },
  {
    dir: resolve(REPO_ROOT, 'packages/nitro-ui-background-downloader'),
    relDir: 'packages/nitro-ui-background-downloader',
    expectedName: 'nitro-ui-background-downloader',
    requiredPackedFiles: [
      'nitro.json',
      'Package.swift',
      // Applied by nitro-ui-runtime to bundle the module's Android resources.
      'android/nitro-ui.gradle',
      // FileProvider paths referenced by the host manifest's NitroTransferFileProvider entry.
      'android/src/main/res/xml/nitro_bg_transfer_file_paths.xml',
      'nitrogen/generated/hybrid-classes.json',
    ],
  },
]

function parseArgs(argv: string[]): { tag: string | undefined; packCheck: boolean; checkDist: boolean } {
  let tag: string | undefined
  let packCheck = false
  let checkDist = false

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (arg === '--tag') {
      tag = argv[++i]
      if (!tag) throw new Error('--tag requires a value (e.g. --tag v0.1.0)')
    } else if (arg.startsWith('--tag=')) {
      tag = arg.slice('--tag='.length)
    } else if (arg === '--pack-check') {
      packCheck = true
      checkDist = true
    } else if (arg === '--check-dist') {
      checkDist = true
    } else if (arg === '--help' || arg === '-h') {
      console.log('Usage: bun run check:release [--tag vX.Y.Z] [--check-dist] [--pack-check]')
      process.exit(0)
    } else {
      throw new Error(`Unknown option: ${arg}`)
    }
  }

  return { tag, packCheck, checkDist }
}

function collectExportPaths(pkg: PackageJson): string[] {
  const paths = new Set<string>()
  if (pkg.main) paths.add(pkg.main)
  if (pkg.types) paths.add(pkg.types)
  if (pkg.exports) {
    for (const target of Object.values(pkg.exports)) {
      if (typeof target === 'string') {
        paths.add(target)
      } else if (target && typeof target === 'object') {
        for (const sub of Object.values(target)) {
          if (typeof sub === 'string') paths.add(sub)
        }
      }
    }
  }
  return [...paths].map((p) => p.replace(/^\.\//, ''))
}

function hasChangelogSection(changelogPath: string, version: string): boolean {
  if (!existsSync(changelogPath)) return false
  const content = readFileSync(changelogPath, 'utf8')
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`^##\\s+${escaped}(?:\\s|$)`, 'm').test(content)
}

function runCommand(cmd: string[], cwd: string): { exitCode: number; stdout: string; stderr: string } {
  const result = Bun.spawnSync(cmd, { cwd, stdout: 'pipe', stderr: 'pipe' })
  return {
    exitCode: result.exitCode,
    stdout: result.stdout.toString('utf8'),
    stderr: result.stderr.toString('utf8'),
  }
}

function checkPackedTarball(spec: PackageSpec, pkg: PackageJson, errors: string[]): void {
  const tmp = mkdtempSync(join(tmpdir(), `nitroui-pack-${spec.expectedName}-`))
  try {
    const pack = runCommand(['bun', 'pm', 'pack', '--destination', tmp], spec.dir)
    if (pack.exitCode !== 0) {
      errors.push(`${spec.relDir}: bun pm pack failed:\n${pack.stderr || pack.stdout}`)
      return
    }

    const tarballs = readdirSync(tmp).filter((f) => f.endsWith('.tgz'))
    if (tarballs.length !== 1) {
      errors.push(`${spec.relDir}: expected 1 packed tarball, found ${tarballs.length}`)
      return
    }
    const tgzPath = join(tmp, tarballs[0]!)

    const list = runCommand(['tar', '-tzf', tgzPath], tmp)
    if (list.exitCode !== 0) {
      errors.push(`${spec.relDir}: failed to list tarball contents: ${list.stderr}`)
      return
    }
    const entries = new Set(
      list.stdout
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => line.replace(/^package\//, '')),
    )

    for (const required of ['package.json', 'LICENSE', 'README.md', 'CHANGELOG.md']) {
      if (!entries.has(required)) {
        errors.push(`${spec.relDir}: packed tarball is missing ${required}`)
      }
    }

    for (const exportPath of collectExportPaths(pkg)) {
      if (!entries.has(exportPath)) {
        errors.push(`${spec.relDir}: exported path "${exportPath}" is missing from packed tarball`)
      }
    }

    for (const required of spec.requiredPackedFiles ?? []) {
      if (!entries.has(required)) {
        errors.push(`${spec.relDir}: packed tarball is missing ${required}`)
      }
    }

    if (existsSync(join(spec.dir, 'nitro.json'))) {
      checkNitroModuleContents(spec, entries, errors)
    }

    const manifestRead = runCommand(['tar', '-xOf', tgzPath, 'package/package.json'], tmp)
    if (manifestRead.exitCode !== 0) {
      errors.push(`${spec.relDir}: failed to read package/package.json from tarball: ${manifestRead.stderr}`)
      return
    }

    const packedPkg = JSON.parse(manifestRead.stdout) as PackageJson
    for (const section of ['dependencies', 'peerDependencies', 'devDependencies'] as const) {
      const deps = packedPkg[section]
      if (!deps) continue
      for (const [depName, depRange] of Object.entries(deps)) {
        if (depRange.startsWith('workspace:')) {
          errors.push(`${spec.relDir}: packed tarball still contains "${depName}": "${depRange}" in ${section}`)
        }
      }
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

/**
 * A Nitro module ships its native sources and generated bindings as source. Checks that the tarball
 * holds every git-tracked file under those directories, nothing untracked (build output, IDE or
 * Gradle caches), and at least one file of each kind the native build needs.
 */
function checkNitroModuleContents(spec: PackageSpec, entries: Set<string>, errors: string[]): void {
  const tracked = runCommand(['git', 'ls-files', '-z', '--', ...NITRO_SOURCE_DIRS], spec.dir)
  if (tracked.exitCode !== 0) {
    errors.push(`${spec.relDir}: git ls-files failed: ${tracked.stderr}`)
    return
  }
  const trackedFiles = new Set(tracked.stdout.split('\0').filter(Boolean))

  for (const file of [...trackedFiles].sort()) {
    if (!entries.has(file)) {
      errors.push(`${spec.relDir}: tracked file ${file} is missing from packed tarball`)
    }
  }

  const inSourceDirs = (entry: string) => NITRO_SOURCE_DIRS.some((dir) => entry.startsWith(`${dir}/`))
  for (const entry of [...entries].sort()) {
    if (inSourceDirs(entry) && !entry.endsWith('/') && !trackedFiles.has(entry)) {
      errors.push(`${spec.relDir}: packed tarball contains untracked file ${entry} (build output or stray file?)`)
    }
  }

  for (const kind of NITRO_REQUIRED_KINDS) {
    const found = [...entries].some((entry) => entry.startsWith(kind.prefix) && entry.endsWith(kind.suffix))
    if (!found) {
      errors.push(`${spec.relDir}: packed tarball has no ${kind.label} (${kind.prefix}*${kind.suffix})`)
    }
  }
}

function main(): void {
  const { tag, packCheck, checkDist } = parseArgs(process.argv.slice(2))
  const errors: string[] = []

  const rootLicensePath = resolve(REPO_ROOT, 'LICENSE')
  const rootLicense = existsSync(rootLicensePath) ? readFileSync(rootLicensePath, 'utf8') : null
  if (rootLicense === null) {
    errors.push('Root LICENSE file is missing')
  }

  const nitrowindPkg = JSON.parse(
    readFileSync(resolve(REPO_ROOT, 'packages/nitrowind/package.json'), 'utf8'),
  ) as PackageJson
  const nativePkg = JSON.parse(
    readFileSync(resolve(REPO_ROOT, 'packages/nitrowind-native/package.json'), 'utf8'),
  ) as PackageJson

  const nitrowindVersionFile = readFileSync(resolve(REPO_ROOT, 'packages/nitrowind/src/version.ts'), 'utf8')
  const nitrowindSrcVersion = /export const VERSION = '([^']+)'/.exec(nitrowindVersionFile)?.[1]

  const nativeIndexFile = readFileSync(resolve(REPO_ROOT, 'packages/nitrowind-native/src/index.ts'), 'utf8')
  const nativeSrcVersion = /const VERSION = '([^']+)'/.exec(nativeIndexFile)?.[1]

  const nativePeerVersion = nativePkg.peerDependencies?.nitrowind

  const versions: Array<[string, string | undefined]> = [
    ['packages/nitrowind/package.json#version', nitrowindPkg.version],
    ['packages/nitrowind/src/version.ts#VERSION', nitrowindSrcVersion],
    ['packages/nitrowind-native/package.json#version', nativePkg.version],
    ['packages/nitrowind-native/package.json#peerDependencies.nitrowind', nativePeerVersion],
    ['packages/nitrowind-native/src/index.ts#VERSION', nativeSrcVersion],
  ]

  const expectedVersion = nitrowindPkg.version
  if (!SEMVER_RE.test(expectedVersion)) {
    errors.push(`packages/nitrowind/package.json#version ("${expectedVersion}") is not valid semver`)
  }

  for (const [label, value] of versions) {
    if (value !== expectedVersion) {
      errors.push(`Version mismatch: ${label} is "${value ?? '<missing>'}", expected "${expectedVersion}"`)
    }
  }

  if (tag !== undefined) {
    if (!tag.startsWith('v')) {
      errors.push(`Release tag "${tag}" must start with "v" (expected "v${expectedVersion}")`)
    } else if (tag.slice(1) !== expectedVersion) {
      errors.push(`Release tag "${tag}" does not match package version "${expectedVersion}"`)
    }
  }

  const bgDownloaderPkg = JSON.parse(
    readFileSync(resolve(REPO_ROOT, 'packages/nitro-ui-background-downloader/package.json'), 'utf8'),
  ) as PackageJson

  const pkgByDir = new Map<string, PackageJson>([
    ['packages/nitrowind', nitrowindPkg],
    ['packages/nitrowind-native', nativePkg],
    ['packages/nitro-ui-background-downloader', bgDownloaderPkg],
  ])

  for (const spec of PACKAGES) {
    const pkg = pkgByDir.get(spec.relDir)!

    if (!SEMVER_RE.test(pkg.version)) {
      errors.push(`${spec.relDir}/package.json#version ("${pkg.version}") is not valid semver`)
    }
    if (pkg.name !== spec.expectedName) {
      errors.push(`${spec.relDir}: package name is "${pkg.name}", expected "${spec.expectedName}"`)
    }
    if (pkg.publishConfig?.access !== 'public') {
      errors.push(`${spec.relDir}: publishConfig.access must be "public"`)
    }
    if (pkg.repository?.url !== EXPECTED_REPO_URL) {
      errors.push(`${spec.relDir}: repository.url must be "${EXPECTED_REPO_URL}" (required for npm provenance)`)
    }
    if (pkg.repository?.directory !== spec.relDir) {
      errors.push(`${spec.relDir}: repository.directory must be "${spec.relDir}"`)
    }

    const pkgLicensePath = join(spec.dir, 'LICENSE')
    if (!existsSync(pkgLicensePath)) {
      errors.push(`${spec.relDir}: missing LICENSE file`)
    } else if (rootLicense !== null && readFileSync(pkgLicensePath, 'utf8') !== rootLicense) {
      errors.push(`${spec.relDir}: LICENSE differs from repository root LICENSE`)
    }

    const changelogPath = join(spec.dir, 'CHANGELOG.md')
    if (!hasChangelogSection(changelogPath, pkg.version)) {
      errors.push(`${spec.relDir}/CHANGELOG.md: missing "## ${pkg.version}" section`)
    }

    if (checkDist) {
      for (const exportPath of collectExportPaths(pkg)) {
        if (!existsSync(join(spec.dir, exportPath))) {
          errors.push(`${spec.relDir}: exported path "${exportPath}" does not exist (did you run bun run build?)`)
        }
      }
    }

    if (packCheck) {
      checkPackedTarball(spec, pkg, errors)
    }
  }

  if (errors.length > 0) {
    console.error(`check:release failed with ${errors.length} error(s):`)
    for (const err of errors) {
      console.error(`  - ${err}`)
    }
    process.exit(1)
  }

  const extras = [tag ? `tag=${tag}` : null, checkDist ? 'dist' : null, packCheck ? 'pack' : null]
    .filter(Boolean)
    .join(', ')
  console.log(`check:release: OK (version ${expectedVersion}${extras ? `; verified: ${extras}` : ''})`)
}

main()
