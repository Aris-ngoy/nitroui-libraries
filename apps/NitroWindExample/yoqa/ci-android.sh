#!/usr/bin/env bash
# Install the NitroWindExample release APK on the booted Android emulator and run the Yoqa smoke test.
# Invoked from GitHub Actions via `bash` (android-emulator-runner uses /bin/sh).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
cd "$ROOT"

APP_PREFIX="${YOQA_APP_PREFIX:-NITROWIND}"
APP_ID="com.example.nitrowindexample"

SERIAL="$(adb devices | awk 'NR>1 && $2=="device" {print $1; exit}')"
if [ -z "$SERIAL" ]; then
  echo "No Android emulator serial found" >&2
  adb devices -l >&2 || true
  exit 1
fi

echo "Using Android device ${SERIAL}"
adb devices -l

capture_failure() {
  mkdir -p artifacts
  {
    echo "=== window focus ==="
    adb -s "$SERIAL" shell dumpsys window 2>/dev/null | awk '/mCurrentFocus|mFocusedApp/' || true
    echo "=== uiautomator dump (head) ==="
    adb -s "$SERIAL" shell uiautomator dump /sdcard/yoqa-dump.xml >/dev/null 2>&1 || true
    adb -s "$SERIAL" shell cat /sdcard/yoqa-dump.xml 2>/dev/null | head -c 8000 || true
    echo
    echo "=== logcat NitroUI / AndroidRuntime ==="
    adb -s "$SERIAL" logcat -d -t 150 -s NitroUI:V AndroidRuntime:E libc:F || true
  } >artifacts/android-diagnostics.txt 2>&1 || true
  yoqa doctor >artifacts/android-doctor.txt 2>&1 || true
  yoqa screenshot artifacts/android-failure.png || true
  yoqa screen --json --pretty --limit 1000 >artifacts/android-screen.json || true
}

trap capture_failure ERR

# Hide system ANR dialogs that can appear on cold CI emulators and cover the app mid-run.
adb -s "$SERIAL" shell settings put global hide_error_dialogs 1 || true

APK_PATH="${NITROWIND_APK:-}"
if [ -n "$APK_PATH" ]; then
  if [ ! -f "$APK_PATH" ]; then
    echo "Prebuilt APK not found: ${APK_PATH}" >&2
    exit 1
  fi
  echo "Installing prebuilt APK ${APK_PATH}"
  adb -s "$SERIAL" install -r "$APK_PATH"
else
  bun --cwd apps/NitroWindExample nitro-ui android --release --device "$SERIAL"
fi

# Resolve launcher activity and start the app cleanly.
LAUNCHER="$(
  adb -s "$SERIAL" shell cmd package resolve-activity --brief --query-flags 0 \
    -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -p "$APP_ID" |
    tr -d '\r' | tail -n 1
)"
adb -s "$SERIAL" shell am start -W -S -n "${LAUNCHER:-$APP_ID/.MainActivity}" >/dev/null || true

echo "Waiting briefly for ${APP_ID} to render..."
for _ in $(seq 1 30); do
  adb -s "$SERIAL" shell uiautomator dump /sdcard/yoqa-dump.xml >/dev/null 2>&1 || true
  dump="$(adb -s "$SERIAL" shell cat /sdcard/yoqa-dump.xml 2>/dev/null || true)"
  if printf '%s' "$dump" | grep -q "NitroWind"; then
    echo "Found NitroWind on screen"
    break
  fi
  case "$dump" in
  *"isn't responding"*)
    echo "Dismissing ANR dialog"
    bounds="$(
      printf '%s' "$dump" | tr '>' '\n' | grep 'aerr_wait' |
        sed -n 's/.*bounds="\[\([0-9]*\),\([0-9]*\)\]\[\([0-9]*\),\([0-9]*\)\]".*/\1 \2 \3 \4/p'
    )"
    if [ -n "$bounds" ]; then
      # shellcheck disable=SC2086
      set -- $bounds
      adb -s "$SERIAL" shell input tap $((($1 + $3) / 2)) $((($2 + $4) / 2))
    fi
    ;;
  esac
  sleep 2
done

yoqa devices connect "$SERIAL" --platform android --app-package "$APP_ID"
bash apps/NitroWindExample/yoqa/seed-catalog.sh
yoqa runs create "$APP_PREFIX" --cases 1 --mode script --wait --github-output
