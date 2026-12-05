import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const REPO_ROOT = resolve(import.meta.dir, '..')

function extractSection(changelogPath: string, version: string): string {
  const content = readFileSync(changelogPath, 'utf8')
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const headerRe = new RegExp(`^##\\s+${escaped}(?:\\s.*)?$`, 'm')
  const match = headerRe.exec(content)
  if (!match) {
    throw new Error(`Section "## ${version}" not found in ${changelogPath}`)
  }
  const start = match.index + match[0].length
  const rest = content.slice(start)
  const nextHeader = /^##\s+/m.exec(rest)
  const body = (nextHeader ? rest.slice(0, nextHeader.index) : rest).trim()
  return body
}

function main(): void {
  const raw = process.argv[2]
  if (!raw || raw === '--help' || raw === '-h') {
    console.error('Usage: bun run scripts/release-notes.ts <version|vX.Y.Z>')
    process.exit(1)
  }
  const version = raw.startsWith('v') ? raw.slice(1) : raw

  const nitrowindNotes = extractSection(resolve(REPO_ROOT, 'packages/nitrowind/CHANGELOG.md'), version)
  const nativeNotes = extractSection(resolve(REPO_ROOT, 'packages/nitrowind-native/CHANGELOG.md'), version)

  // The downloader carries its own version, so it gets a section only when this release includes it.
  const downloaderDir = resolve(REPO_ROOT, 'packages/nitro-ui-background-downloader')
  const downloaderVersion = (
    JSON.parse(readFileSync(resolve(downloaderDir, 'package.json'), 'utf8')) as { version: string }
  ).version
  const downloaderNotes =
    downloaderVersion === version ? extractSection(resolve(downloaderDir, 'CHANGELOG.md'), version) : undefined

  const published = [
    `[\`nitrowind@${version}\`](https://www.npmjs.com/package/nitrowind/v/${version})`,
    `[\`nitrowind-native@${version}\`](https://www.npmjs.com/package/nitrowind-native/v/${version})`,
  ]
  if (downloaderNotes !== undefined) {
    published.push(
      `[\`nitro-ui-background-downloader@${version}\`](https://www.npmjs.com/package/nitro-ui-background-downloader/v/${version})`,
    )
  }

  const lines = [
    `## \`nitrowind\` (${version})`,
    '',
    nitrowindNotes,
    '',
    `## \`nitrowind-native\` (${version})`,
    '',
    nativeNotes,
    '',
    ...(downloaderNotes !== undefined
      ? [`## \`nitro-ui-background-downloader\` (${version})`, '', downloaderNotes, '']
      : []),
    '---',
    '',
    `Published to npm: ${published.join(' · ')}`,
  ]

  process.stdout.write(`${lines.join('\n')}\n`)
}

main()
