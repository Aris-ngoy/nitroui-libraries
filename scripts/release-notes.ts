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

  const lines = [
    `## \`nitrowind\` (${version})`,
    '',
    nitrowindNotes,
    '',
    `## \`nitrowind-native\` (${version})`,
    '',
    nativeNotes,
    '',
    '---',
    '',
    `Published to npm: [\`nitrowind@${version}\`](https://www.npmjs.com/package/nitrowind/v/${version}) · [\`nitrowind-native@${version}\`](https://www.npmjs.com/package/nitrowind-native/v/${version})`,
  ]

  process.stdout.write(`${lines.join('\n')}\n`)
}

main()
