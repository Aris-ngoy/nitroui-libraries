# Retro: #31 diagnosis session (2026-12-02)

Source: a read-only retro subagent's report on transcript `~/.claude/projects/-Users-aristote-ngoy--t3-worktrees-NitroUI-t3-f6f3f8e8-325904b48ca69be0/a81ce7ea-ba9d-4cb3-8cdc-ea383ab5c766.jsonl` (branch `t3/diagnose-android-theme-transitions`, f140ae3). Its scratch parsers were in `/tmp/retro31/`, which is not durable.

## Findings
- **Size.** The session ran 46 min 35 s, made 163 tool calls and returned about 213K characters of tool output. 11 cold-loop calls took 1,080 s (39% of the wall time) for 48 cold launches.
- **Hand-written loops gave false results.** `/tmp/nw-diag/cold-loop.sh` used fixed sleeps and fixed tap coordinates, and counted "no finish line" as INSTANT. 6 of 48 launches were false INSTANTs, because the app wasn't ready under leftover load. They cost 5 calls and about 4 min.
- **Temporary instrumentation was the real signal.** The per-step `gen=… +Nms` timings (JS) and the Activity lifecycle and PixelCopy host lines (Kotlin) confirmed both causes. Adding them took 15 edits, 1 failed compile and 3 rebuilds; removing them took 5 calls.
- **The seam test couldn't go red.** 28 calls and 5 harness runs all passed while 8 captures ran on destroyed Activities.
- **The hook misses the debug marker.** `.githooks/pre-commit` blocks its own two temp markers and `tmp*.harness.tsx` files (see the hook for the exact strings), but not the `[DEBUG-xxxx]` marker the `diagnosing-bugs` skill tells agents to use. On 2026-12-02 the hook also rejected this page for quoting those markers: it scans docs as well as code.
- **`adb shell` hang.** It cost 12 calls and 3 min 23 s; `adb reconnect` fixed it. macOS has no `timeout`, so the agent used `perl -e 'alarm N; exec @ARGV'` in 20 calls.
- **Log noise.** nitro-ui-renderer logs `Layout … took` on every layout pass with no dev gate (`NitroRendererHostConfig.ts:316-319`). That was 31-53% of the captured lines, and 18 calls had to filter it out.
- **Dev server killed at the 30-minute background limit.** A loop running at that moment would have recorded false INSTANTs silently.
- **A flag the agent never found.** `nitro-ui test --test-timeout <ms>` already exists (default 5,000 ms). The agent edited each `it` call instead, at a cost of 8 calls.
- **Cold Android build.** It took 7 min 47 s, with no Gradle build cache configured. The CMake share wasn't measured.

## Ranked candidates (as reported)
1. A `transition-loop.sh` script (cold, harness and stress modes, with a ready gate and an intent-extra trigger instead of taps): about 2 h.
2. Per-step timings as permanent dev-only verbose logs (`Log.isLoggable` on Android, a dev flag in JS): about 1 h.
3. A native last-capture-outcome seam with a red harness test: already in the #31/#36 brief.
4. `\[DEBUG-[0-9a-z]+\]` added to the pre-commit hook's patterns: about 5 min.
5. `scripts/adb-check.sh`, plus a timeout idiom: about 15 min.
6. A `timeline` formatter that drops the Layout noise: about 20 lines.
7. Start the dev server with the 2 h background timeout: 1 line in the recipe.
8. `--test-timeout 30000` in the recipe's harness command: 1 flag.
9. Gradle build cache: measure first.

## Chief-of-staff decision, 2026-12-02
- Candidate 3 was already in the #31/#36 brief. Its acceptance was added to [#36](https://github.com/Aris-ngoy/nitroui-libraries/issues/36) as a comment, because #36 had no acceptance section.
- The user approved three follow-ups, queued so none overlaps a running ticket's files:
  - **Setup follow-up, after #37 merges:** candidates 4, 5, 7 and 8. The hook should also stop scanning docs.
  - **Transition diagnostics, after #31/#36 merges:** candidates 1, 2 and 6.
  - **Gradle cache measurement (candidate 9):** after the running device agents finish, so the timing isn't skewed by their builds.
- The upstream request to gate nitro-ui-renderer's Layout log was not offered, because it would be an outward-facing post.

See also the dated entries in [Spec #15 progress](spec-15-progress.md).

Related: [Retro #28](retro-2026-12-02-ticket-28.md), [Subagent worktree base](problem-subagent-worktree-base.md), [Transition open questions](open-question-transitions.md).
