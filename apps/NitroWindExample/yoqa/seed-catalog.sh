#!/usr/bin/env bash
# Idempotent Yoqa catalog seed for the NitroWindExample smoke test (script mode, no AI).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
SCRIPT="$ROOT/apps/NitroWindExample/yoqa/smoke.yoqa.yaml"
APP_PREFIX="${YOQA_APP_PREFIX:-NITROWIND}"
APP_ID="com.example.nitrowindexample"

if ! yoqa apps get "$APP_PREFIX" >/dev/null 2>&1; then
  yoqa apps create \
    --name "NitroWind Example" \
    --prefix "$APP_PREFIX" \
    --ios-bundle-id "$APP_ID" \
    --android-application-id "$APP_ID"
else
  yoqa apps update "$APP_PREFIX" \
    --ios-bundle-id "$APP_ID" \
    --android-application-id "$APP_ID"
fi

if ! yoqa cases get "$APP_PREFIX" 1 >/dev/null 2>&1; then
  yoqa cases create "$APP_PREFIX" --title "Smoke" --script-file "$SCRIPT"
else
  yoqa cases update "$APP_PREFIX" 1 --script-file "$SCRIPT"
fi
