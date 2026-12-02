#!/bin/sh
# Usage: scripts/adb-check.sh <serial>
# Checks that `adb shell` answers on <serial> within 10 s. If it fails or
# hangs, runs `adb reconnect`, waits for the device (60 s limit), and probes
# again. Exit 0 with one OK line, or non-zero with the reason.
# macOS has no `timeout`, so limits use perl's alarm.
set -u

if [ $# -ne 1 ] || [ -z "$1" ]; then
  echo "usage: scripts/adb-check.sh <serial>   (serials: adb devices)" >&2
  exit 2
fi
serial=$1

command -v adb >/dev/null 2>&1 || { echo "adb-check: adb is not on PATH" >&2; exit 2; }

# limit <seconds> <command...>: runs the command, killed by SIGALRM after <seconds>.
limit() {
  secs=$1
  shift
  perl -e 'alarm shift; exec @ARGV or exit 127' "$secs" "$@"
}

# A serial adb has never listed won't come back from a reconnect.
if ! limit 10 adb devices | awk -v s="$serial" '$1 == s { found = 1 } END { exit !found }'; then
  echo "adb-check: $serial is not attached. Attached: $(limit 10 adb devices | awk 'NR > 1 && NF { printf "%s(%s) ", $1, $2 }')" >&2
  exit 1
fi

probe() {
  out=$(limit 10 adb -s "$serial" shell echo ok 2>&1)
  [ "$(printf '%s' "$out" | tr -d '\r')" = ok ]
}

if probe; then
  echo "adb-check: $serial OK"
  exit 0
fi
echo "adb-check: $serial did not answer within 10 s (${out:-no output}); reconnecting" >&2

limit 10 adb -s "$serial" reconnect >/dev/null 2>&1
if ! limit 60 adb -s "$serial" wait-for-device >/dev/null 2>&1; then
  echo "adb-check: $serial is not attached after reconnect (60 s). Check 'adb devices'." >&2
  exit 1
fi

if probe; then
  echo "adb-check: $serial OK (after reconnect)"
  exit 0
fi
echo "adb-check: $serial still not answering after reconnect (${out:-no output}). Restart the emulator or 'adb kill-server'." >&2
exit 1
