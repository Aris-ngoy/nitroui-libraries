#!/bin/sh
# Regenerates nitrowind-native's nitrogen output and fails if it differs from
# the index (unstaged edits or new untracked files).
set -eu

cd "$(git rev-parse --show-toplevel)"
out=packages/nitrowind-native/nitrogen

bun run --cwd packages/nitrowind-native codegen >/dev/null

untracked=$(git ls-files --others --exclude-standard -- "$out")
if ! git diff --exit-code --stat -- "$out" || [ -n "$untracked" ]; then
  [ -n "$untracked" ] && printf 'untracked:\n%s\n' "$untracked"
  echo "check:codegen: $out is out of date. Review and stage the regenerated files." >&2
  exit 1
fi
echo "check:codegen: $out is up to date"
