#!/usr/bin/env bash
# Connect Yoqa to a booted iOS Simulator and run the NitroWindExample smoke test.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
cd "$ROOT"

APP_PREFIX="${YOQA_APP_PREFIX:-NITROWIND}"
BUNDLE_ID="com.example.nitrowindexample"

UDID="${1:-}"
if [ -z "$UDID" ]; then
  UDID="$(xcrun simctl list devices booted -j | python3 -c '
import json, sys
data = json.load(sys.stdin)
for rows in data.get("devices", {}).values():
    for device in rows:
        if device.get("state") == "Booted" and "iPhone" in device.get("name", ""):
            print(device["udid"])
            raise SystemExit
raise SystemExit("No booted iPhone simulator")
')"
fi

if [ -z "$UDID" ]; then
  echo "No iOS Simulator UDID" >&2
  xcrun simctl list devices booted >&2 || true
  exit 1
fi

echo "Using iOS Simulator ${UDID}"

capture_failure() {
  mkdir -p artifacts
  yoqa doctor >artifacts/ios-doctor.txt 2>&1 || true
  yoqa screenshot artifacts/ios-failure.png || true
  yoqa screen --json --pretty --limit 1000 >artifacts/ios-screen.json || true
}

trap capture_failure ERR

# A simulator boot can wedge under CI load. Retry connect, rebooting between attempts.
connect_device() {
  local attempt
  for attempt in 1 2 3; do
    if yoqa devices connect "$UDID" --platform ios --bundle-id "$BUNDLE_ID"; then
      return 0
    fi
    echo "devices connect attempt ${attempt} failed; retrying"
    sleep 15
    xcrun simctl shutdown "$UDID" >/dev/null 2>&1 || true
    xcrun simctl boot "$UDID" >/dev/null 2>&1
    xcrun simctl bootstatus "$UDID" -b >/dev/null
  done
  return 1
}

connect_device

# A reboot between attempts closes the app — bring it back to the foreground.
xcrun simctl launch "$UDID" "$BUNDLE_ID" >/dev/null 2>&1 || true

yoqa devices connect "$UDID" --platform ios --bundle-id "$BUNDLE_ID"
bash apps/NitroWindExample/yoqa/seed-catalog.sh
yoqa runs create "$APP_PREFIX" --cases 1 --mode script --wait --github-output
