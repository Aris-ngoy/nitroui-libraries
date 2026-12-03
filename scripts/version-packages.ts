import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const REPO_ROOT = resolve(import.meta.dir, '..')

const SEMVER_RE =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/

const PATHS = {
  nitrowindPkg: resolve(REPO_ROOT, 'packages/nitrowind/package.json'),
  nitrowindVersion: resolve(REPO_ROOT, 'packages/nitrowind/src/version.ts'),
  nativePkg: resolve(REPO_ROOT, 'packages/nitrowind-native/package.json'),
  nativeIndex: resolve(REPO_ROOT, 'packages/nitrowind-native/src/index.ts'),
}

function usage(): never {
  console.error('Usage: bun run release:version <major|minor|patch|X.Y.Z[-prerelease]>')
  process.exit(1)
}

function computeNextVersion(current: string, input: string): string {
  const match = SEMVER_RE.exec(current)
  if (!match) {
    throw new Error(`Current version "${current}" in packages/nitrowind/package.json is not valid semver.`)
  }
  const major = Number(match[1])
  const minor = Number(match[2])
  const patch = Number(match[3])

  switch (input) {
    case 'major':
      return `${major + 1}.0.0`
    case 'minor':
      return `${major}.${minor + 1}.0`
    case 'patch':
      return `${major}.${minor}.${patch + 1}`
    default: {
      const normalized = input.startsWith('v') ? input.slice(1) : input
      if (!SEMVER_RE.test(normalized)) {
        throw new Error(
          `Invalid version "${input}". Expected major, minor, patch, or semver (e.g. 0.2.0 or 0.2.0-rc.1).`,
        )
      }
      return normalized
    }
  }
}

function replaceExactlyOnce(filePath: string, pattern: RegExp, replacement: string, label: string): void {
  const original = readFileSync(filePath, 'utf8')
  const matches = original.match(new RegExp(pattern.source, `${pattern.flags.replace('g', '')}g`))
  if (!matches || matches.length !== 1) {
    throw new Error(`Expected exactly 1 match for ${label} in ${filePath}, found ${matches?.length ?? 0}.`)
  }
  const updated = original.replace(pattern, replacement)
  writeFileSync(filePath, updated, 'utf8')
}

function main(): void {
  const arg = process.argv[2]
  if (!arg || arg === '--help' || arg === '-h') usage()

  const nitrowindPkg = JSON.parse(readFileSync(PATHS.nitrowindPkg, 'utf8')) as { version: string }
  const currentVersion = nitrowindPkg.version
  const nextVersion = computeNextVersion(currentVersion, arg)

  if (nextVersion === currentVersion) {
    console.log(`Packages are already at version ${currentVersion}.`)
    return
  }

  replaceExactlyOnce(
    PATHS.nitrowindPkg,
    /"version":\s*"[^"]+"/,
    `"version": "${nextVersion}"`,
    'packages/nitrowind/package.json version',
  )
  replaceExactlyOnce(
    PATHS.nitrowindVersion,
    /export const VERSION = '[^']+'/,
    `export const VERSION = '${nextVersion}'`,
    'packages/nitrowind/src/version.ts VERSION',
  )
  replaceExactlyOnce(
    PATHS.nativePkg,
    /"version":\s*"[^"]+"/,
    `"version": "${nextVersion}"`,
    'packages/nitrowind-native/package.json version',
  )
  replaceExactlyOnce(
    PATHS.nativePkg,
    /"nitrowind":\s*"(?!workspace:)[^"]+"/,
    `"nitrowind": "${nextVersion}"`,
    'packages/nitrowind-native/package.json peerDependencies.nitrowind',
  )
  replaceExactlyOnce(
    PATHS.nativeIndex,
    /const VERSION = '[^']+'/,
    `const VERSION = '${nextVersion}'`,
    'packages/nitrowind-native/src/index.ts VERSION',
  )

  console.log(`Bumped nitrowind and nitrowind-native: ${currentVersion} -> ${nextVersion}`)
  console.log('')
  console.log('Updated files:')
  console.log('  - packages/nitrowind/package.json')
  console.log('  - packages/nitrowind/src/version.ts')
  console.log('  - packages/nitrowind-native/package.json')
  console.log('  - packages/nitrowind-native/src/index.ts')
  console.log('')
  console.log('Next steps:')
  console.log(
    `  1. Add a "## ${nextVersion}" section to packages/nitrowind/CHANGELOG.md and packages/nitrowind-native/CHANGELOG.md.`,
  )
  console.log('  2. Run: bun run build && bun run check:release --pack-check')
  console.log(
    '  3. Run the iOS & Android device harness and manual checklist (see packages/nitrowind-native/RELEASING.md).',
  )
  console.log(
    `  4. Merge the release PR to main, then tag and push: git tag v${nextVersion} && git push origin v${nextVersion}`,
  )
}

main()
