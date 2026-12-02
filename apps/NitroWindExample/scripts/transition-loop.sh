#!/bin/sh
# Theme-transition diagnostics for the example app on an Android emulator or device.
#
#   transition-loop.sh cold --serial S --runs N [--theme dark|light] [--style fade|circle|slide|blur]
#                           [--stress K] [--host-stress K] [--port P] [--out DIR] [--no-verbose]
#                           [--ready-timeout SEC] [--result-timeout SEC]
#       Each run: force-stop, start, wait for the app's `[nwdiag] ready` line, trigger setTheme with an
#       NW_DIAG broadcast, then wait for a finish, instant, timeout or crash line. A run that never logs
#       ready is NOT-READY. Needs the worktree's dev server running and the current debug build installed.
#   transition-loop.sh harness --serial S --runs N [--stress K] [--host-stress K] [--port P] [--out DIR] [--build]
#       Runs `nitro-ui test … nitrowind-native` (--skip-build unless --build) and counts animated,
#       instant, timeout and cancel lines in each run's logcat.
#   transition-loop.sh timeline <logcat file>
#       Prints each setTheme generation's steps relative to its start, without nitro-ui-renderer's
#       `Layout … took` lines.
#
#   --stress K       K busy loops in the guest while the runs go. They're stopped on exit, Ctrl-C included.
#   --host-stress K  K busy loops on this machine, stopped the same way.
#   --port P         Dev server port (default: the port in NITRO_DEV_SERVER_URL, else 8082).
#   --no-verbose     cold: leave log.tag.NitroWindCover alone. By default it's set to VERBOSE for the
#                    loop, which turns on the native and JS step logs, and restored on exit.
#
# Each run's full logcat is saved under a temporary directory (or --out). One summary line per run,
# then totals. Every adb call has a perl alarm, because macOS has no `timeout`.
set -u

APP=com.example.nitrowindexample
ACTIVITY=$APP/.MainActivity
ACTION=$APP.NW_DIAG
BUSY=/data/local/tmp/nwdiag-busy.sh

here=$(cd "$(dirname "$0")" && pwd)
app_dir=$(dirname "$here")
repo=$(cd "$app_dir/../.." && pwd)

usage() {
  sed -n '2,24p' "$0" | sed 's/^# \{0,1\}//' >&2
  exit 2
}

die() {
  echo "transition-loop: $*" >&2
  exit 1
}

# limit <seconds> <command...>: runs the command, killed by SIGALRM after <seconds>.
limit() {
  secs=$1
  shift
  perl -e 'alarm shift; exec @ARGV or exit 127' "$secs" "$@"
}

a() { limit 20 adb -s "$serial" "$@"; }
ash() { a shell "$@" | tr -d '\r'; }

now_ms() { perl -MTime::HiRes=time -e 'printf "%d\n", time * 1000'; }

# ---------------------------------------------------------------- timeline

# timeline <file>: one block per generation. A generation starts at nitrowind's verbose
# `gen=N +0ms start` line, or at `[nwdiag] trigger` when the JS step logs are off.
timeline() {
  [ -r "$1" ] || die "can't read $1"
  awk '
    NR == FNR { if (/NitroWindCover: gen=[0-9]+ \+0ms start/) verboseJs = 1; next }
    / Layout .* took / { next }
    !/ (NitroWindCover|NitroUI|AndroidRuntime) *: / { next }
    {
      t = int($1 * 1000 + 0.5)
      msg = $0
      sub(/^[^:]*: /, "", msg)
      src = ($0 ~ / AndroidRuntime *: /) ? "CRASH" : ($0 ~ / NitroUI *: /) ? "js" : "native"
      if (src == "js") sub(/^\[nitrowind\] NitroWindCover: gen=[0-9]+ \+[0-9]+ms /, "", msg)
      sub(/^\[nitrowind\] NitroWindCover: /, "", msg)
      starts = verboseJs ? ($0 ~ /NitroWindCover: gen=[0-9]+ \+0ms start/) : ($0 ~ /\[nwdiag\] trigger/)
      if (starts) {
        gen++
        g = $0
        if (match(g, /gen=[0-9]+/)) label = substr(g, RSTART, RLENGTH); else label = "gen=" gen
        t0 = t
        printf "\n%s at %.3f\n", label, t / 1000
      } else if (t0 == "") {
        t0 = t
        printf "before the first setTheme, from %.3f\n", t / 1000
      }
      printf "  %+7dms  %-6s %s\n", t - t0, src, msg
    }
  ' "$1" "$1"
}

# ---------------------------------------------------------------- load

host_pids=""
stress_started=0
old_prop=""
prop_set=0
reader_pid=""

guest_busy_count() { ash "pgrep -f 'nwdiag-busy[.]sh' | wc -l" | tr -d ' '; }

start_guest_stress() {
  ash "echo 'while :; do :; done' > $BUSY" >/dev/null || die "can't write $BUSY"
  stress_started=1
  ash "i=0; while [ \$i -lt $1 ]; do nohup sh $BUSY >/dev/null 2>&1 & i=\$((i + 1)); done" >/dev/null
  echo "stress: $(guest_busy_count) busy loops running in the guest"
}

stop_guest_stress() {
  ash "pkill -f 'nwdiag-busy[.]sh'" >/dev/null 2>&1
  left=$(guest_busy_count)
  echo "stress: guest busy loops stopped (${left:-?} left)"
}

start_host_stress() {
  i=0
  while [ "$i" -lt "$1" ]; do
    sh -c 'while :; do :; done' &
    host_pids="$host_pids $!"
    i=$((i + 1))
  done
  echo "host-stress: $1 busy loops on this machine"
}

# Guest CPU busy percentage over one second, from /proc/stat.
guest_busy_pct() {
  ash "head -1 /proc/stat; sleep 1; head -1 /proc/stat" | awk '
    { idle = $5 + $6; total = 0; for (i = 2; i <= NF; i++) total += $i
      if (NR == 1) { i0 = idle; t0 = total } else { i1 = idle; t1 = total } }
    END { if (t1 > t0) printf "%d\n", 100 * (1 - (i1 - i0) / (t1 - t0)); else print 100 }'
}

# settle: waits (up to 90 s) until the guest is under 35% busy twice in a row.
settle() {
  foreign=$(ash "ps -A -o ARGS | grep -c 'while :; do :; don[e]'" | tr -d ' ')
  [ "${foreign:-0}" -gt 0 ] && echo "settle: warning: busy loops not started by this script are running in the guest"
  calm=0
  start=$(now_ms)
  while :; do
    pct=$(guest_busy_pct)
    if [ "${pct:-100}" -lt 35 ]; then calm=$((calm + 1)); else calm=0; fi
    [ "$calm" -ge 2 ] && return 0
    if [ $(($(now_ms) - start)) -gt 90000 ]; then
      echo "settle: guest still ${pct}% busy after 90 s; running anyway"
      return 1
    fi
  done
}

cleanup() {
  [ -n "$reader_pid" ] && kill "$reader_pid" 2>/dev/null
  for p in $host_pids; do kill "$p" 2>/dev/null; done
  [ -n "$host_pids" ] && echo "host-stress: stopped"
  if [ "$stress_started" = 1 ]; then
    stop_guest_stress
    printf 'stress: waiting for the guest to settle... '
    if settle; then echo settled; fi
  fi
  if [ "$prop_set" = 1 ]; then
    ash "setprop log.tag.NitroWindCover '$old_prop'" >/dev/null 2>&1
  fi
}

# ---------------------------------------------------------------- shared setup

serial=""
runs=1
theme=dark
style=fade
stress=0
host_stress=0
port=""
out=""
verbose=1
build=0
ready_timeout=60
result_timeout=20

parse_options() {
  while [ $# -gt 0 ]; do
    case $1 in
      --serial) serial=$2; shift 2 ;;
      --runs) runs=$2; shift 2 ;;
      --theme) theme=$2; shift 2 ;;
      --style) style=$2; shift 2 ;;
      --stress) stress=$2; shift 2 ;;
      --host-stress) host_stress=$2; shift 2 ;;
      --port) port=$2; shift 2 ;;
      --out) out=$2; shift 2 ;;
      --no-verbose) verbose=0; shift ;;
      --build) build=1; shift ;;
      --ready-timeout) ready_timeout=$2; shift 2 ;;
      --result-timeout) result_timeout=$2; shift 2 ;;
      -h | --help) usage ;;
      *) die "unknown option $1 (see --help)" ;;
    esac
  done
  [ -n "$serial" ] || die "--serial is required (serials: adb devices)"
  case $theme in dark | light) ;; *) die "--theme must be dark or light" ;; esac
  if [ -z "$port" ]; then
    port=$(printf '%s' "${NITRO_DEV_SERVER_URL:-}" | sed -n 's/.*:\([0-9][0-9]*\).*/\1/p')
    port=${port:-8082}
  fi
  url=http://localhost:$port
}

setup() {
  "$repo/scripts/adb-check.sh" "$serial" || exit 1
  tmp=${TMPDIR:-/tmp}
  [ -n "$out" ] || out=$(mktemp -d "${tmp%/}/transition-loop.XXXXXX")
  mkdir -p "$out" || die "can't create $out"
  echo "logs: $out"
  trap cleanup EXIT
  trap 'exit 130' INT TERM HUP
  [ "$stress" -gt 0 ] && start_guest_stress "$stress"
  [ "$host_stress" -gt 0 ] && start_host_stress "$host_stress"
}

# start_reader <file>: full logcat (main, system, crash) into <file>, for at most 15 minutes.
start_reader() {
  a logcat -c >/dev/null 2>&1
  # perl directly, not the limit function: a backgrounded function is a subshell, so $! wouldn't be adb.
  perl -e 'alarm 900; exec @ARGV or exit 127' adb -s "$serial" logcat -v epoch -b main,system,crash >"$1" 2>&1 &
  reader_pid=$!
}

stop_reader() {
  [ -n "$reader_pid" ] && kill "$reader_pid" 2>/dev/null
  wait "$reader_pid" 2>/dev/null
  reader_pid=""
}

crashed() { grep -q "AndroidRuntime.*Process: $APP" "$1"; }

# wait_for <file> <ERE> <seconds>: 0 when a line matches, 1 on timeout, 2 when the app crashed.
wait_for() {
  deadline=$(($(now_ms) + $3 * 1000))
  while :; do
    grep -qE "$2" "$1" && return 0
    crashed "$1" && return 2
    [ "$(now_ms)" -ge "$deadline" ] && return 1
    sleep 0.25
  done
}

# ---------------------------------------------------------------- cold

cold_run() {
  i=$1
  log=$out/cold-$i.logcat
  [ "$stress" -gt 0 ] || settle
  a shell am force-stop "$APP" >/dev/null 2>&1
  if [ "$theme" = dark ]; then night=no; else night=yes; fi
  a shell cmd uimode night "$night" >/dev/null 2>&1
  start_reader "$log"
  started=$(now_ms)
  a shell am start -S -n "$ACTIVITY" --es NitroUIDevServerURL "$url" >/dev/null 2>&1

  wait_for "$log" '\[nwdiag\] ready' "$ready_timeout"
  case $? in
    1) result=NOT-READY ;;
    2) result=CRASH-BEFORE-READY ;;
    *) result="" ;;
  esac
  ready_ms=$(($(now_ms) - started))

  if [ -z "$result" ]; then
    a shell am broadcast -a "$ACTION" -p "$APP" --es nwDiagTheme "$theme" --es nwDiagStyle "$style" >/dev/null 2>&1
    wait_for "$log" 'NitroWindCover: finish style=|NitroWindCover: instant|NitroWindCover: timeout:' "$result_timeout"
    # #38 crashed about 0.5 s after a cancel, so linger before classifying.
    sleep 2
    if grep -q 'NitroWindCover: timeout:' "$log"; then
      result=TIMEOUT
    elif grep -q 'NitroWindCover: instant' "$log"; then
      result=INSTANT
    elif grep -q 'D NitroWindCover: finish style=' "$log"; then
      result=ANIMATED
    else
      result=NO-RESULT
    fi
    if crashed "$log" || [ -z "$(ash "pidof $APP")" ]; then result="$result+CRASH"; fi
  fi
  stop_reader

  # Step timings, when the verbose logs are on.
  extra=$(awk '
    /NitroWindCover: gen=[0-9]+ \+[0-9]+ms/ {
      m = $0; sub(/.*gen=[0-9]+ \+/, "", m); ms = m; sub(/ms .*/, "", ms); step = m; sub(/^[0-9]+ms /, "", step)
      if (step ~ /^capture resolved/) c = ms
      if (step ~ /^scheme arrived/) s = ms
      if (step ~ /^finish done/ || step ~ /^timeout/) e = ms
    }
    /D NitroWindCover: capture style=/ && match($0, /PixelCopy [0-9]+ ms/) { p = substr($0, RSTART + 10, RLENGTH - 13) }
    END {
      if (p != "") printf " pixelcopy=%sms", p
      if (c != "") printf " capture=+%sms", c
      if (s != "") printf " scheme=+%sms", s
      if (e != "") printf " end=+%sms", e
    }' "$log")
  case $result in
    NOT-READY | CRASH-BEFORE-READY) ready="none in ${ready_timeout}s" ;;
    *) ready="$((ready_ms / 1000)).$((ready_ms % 1000 / 100))s" ;;
  esac
  printf 'cold %s/%s %-10s ready=%s%s log=%s\n' "$i" "$runs" "$result" "$ready" "$extra" "$log"
  echo "$result" >>"$out/results"
}

cold() {
  parse_options "$@"
  setup
  lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1 || die "no dev server on port $port (see AGENTS.md, 'Running the app from a git worktree')"
  a reverse tcp:"$port" tcp:"$port" >/dev/null || die "adb reverse failed"
  if [ "$verbose" = 1 ]; then
    old_prop=$(ash "getprop log.tag.NitroWindCover")
    ash "setprop log.tag.NitroWindCover VERBOSE" >/dev/null && prop_set=1
  fi
  echo "cold: $runs runs on $serial, setTheme(\"$theme\", $style), guest stress $stress, host stress $host_stress"
  n=1
  while [ "$n" -le "$runs" ]; do
    cold_run "$n"
    n=$((n + 1))
  done
  a shell am force-stop "$APP" >/dev/null 2>&1
  totals="totals:"
  for r in ANIMATED INSTANT TIMEOUT NOT-READY NO-RESULT CRASH; do
    totals="$totals $r=$(grep -c "$r" "$out/results")"
  done
  echo "$totals"
}

# ---------------------------------------------------------------- harness

harness() {
  parse_options "$@"
  setup
  echo "harness: $runs runs of nitrowind-native on $serial, guest stress $stress, host stress $host_stress"
  n=1
  while [ "$n" -le "$runs" ]; do
    log=$out/harness-$n.logcat
    report=$out/harness-$n.txt
    skip=--skip-build
    [ "$build" = 1 ] && [ "$n" = 1 ] && skip=""
    start_reader "$log"
    NITRO_DEV_SERVER_URL=$url limit 900 bun --cwd "$app_dir" nitro-ui test --platform android --device "$serial" \
      $skip --test-timeout 30000 nitrowind-native >"$report" 2>&1
    status=$?
    sleep 1
    stop_reader
    tests=$(grep -E '^ *Tests ' "$report" | tail -1 | sed 's/^ *//')
    if [ "$status" = 0 ]; then verdict=PASS; else verdict="FAIL(exit $status)"; fi
    crashed "$log" && verdict="$verdict+CRASH"
    printf 'harness %s/%s %s [%s] animated=%s instant=%s timeout=%s cancelled=%s log=%s\n' "$n" "$runs" "$verdict" \
      "${tests:-no test summary, see $report}" \
      "$(grep -c 'D NitroWindCover: finish style=' "$log")" \
      "$(grep -E 'NitroWindCover: instant' "$log" | grep -vc 'cover cancelled from JS')" \
      "$(grep -c 'NitroWindCover: timeout:' "$log")" \
      "$(grep -c 'instant: cover cancelled from JS' "$log")" \
      "$log"
    echo "$verdict" >>"$out/results"
    n=$((n + 1))
  done
  echo "totals: PASS=$(grep -c '^PASS' "$out/results") FAIL=$(grep -c '^FAIL' "$out/results") CRASH=$(grep -c 'CRASH' "$out/results")"
}

# ---------------------------------------------------------------- main

[ $# -ge 1 ] || usage
command=$1
shift
case $command in
  cold) cold "$@" ;;
  harness) harness "$@" ;;
  timeline) [ $# = 1 ] || usage; timeline "$1" ;;
  -h | --help) usage ;;
  *) usage ;;
esac
