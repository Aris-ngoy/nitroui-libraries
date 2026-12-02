# Retro: #28 implementer session (2026-12-02)

Source: a retro subagent's report on the #28 implementer transcript. Its scratch parses were in the chief-of-staff session scratchpad (`calls.txt`, `detail.py`), which is not durable.

## Findings
- **Time split.** The session made 268 calls in 26 minutes. Device visual checks took about 64% of the calls and 60% of the time. Writing the code took about 6 minutes.
- **Capturing transitions.** A transition lasts about 300 ms, which is shorter than one tool round trip. The agent wrote 5 one-off capture scripts. 5 of its 9 `simctl recordVideo` captures returned 1 to 3 frames, and it had to slow transitions to 2.5 s. The one approach that worked was a harness test running alongside a screenshot burst.
- **Instant transitions.** No runtime log said what a transition did. About 3.5 minutes and about 30 calls went into chasing transitions that ran instantly, using temporary instrumentation that then had to be stripped out. The report's "after a hot reload" explanation is not supported by the call order, so the cause is unknown.
- **Running from a worktree.** It was undocumented. Port 8081 was taken, and the `NitroUIDevServerURL` launch arguments only appear in `node_modules/nitro-ui-cli`.
- **Blank "More" tabs.** On iPhone, the Motion and Inspector tabs under "More" render blank. This bug was there before #28 (see [Transition open questions](open-question-transitions.md)). It cost 13 calls.
- **No guardrails.** As of `78709c6` the repo has no CI, no pre-commit hook and no lint, and the implementer never ran code-review. Temporary edits were reverted by hand.
- **No codegen script.** `packages/nitrowind-native` had none. Finding nitrogen took 4 calls, and the generated files can drift without anyone noticing.
- **Worktree guard refusals.** The guard refused 5 commands, all chained `cd … && git …` or heredocs. #22 hit the same thing.
- **Emulator GPU.** The Pixel_4a emulator rendered with SwiftShader (`hw.gpu.mode=auto`), so Android smoothness couldn't be judged.
- **Correction.** See [Subagent worktree base](problem-subagent-worktree-base.md). Root `bun run typecheck` uses turbo `dependsOn: ["^build"]`, so typechecking from the repo root builds dependencies first. The "dist" problem only shows up when `tsc` runs inside the app.

## Chief-of-staff decisions, 2026-12-02
- **Applied right away to future briefs (no setup change needed):**
  - "your cwd is the worktree; run git alone, no `cd`; use Edit/Write for multi-line edits";
  - run `bun install` first;
  - typecheck from the repo root.
- **Offered to the user, not yet accepted:**
  - file `needs-triage` issues for the blank More tabs and the Android cold-launch timeout;
  - add dev-only `NitroWindCover` logs in nitrowind-native;
  - add a pre-commit hook, a `codegen` script with a drift check, and a "run from a worktree" recipe;
  - add a `capture-transition.sh` script;
  - switch the emulator to a host GPU (user's machine);
  - push `main`.

Related: [Spec #15 progress](spec-15-progress.md).

## 2026-12-02, the user's answer
The user approved all three offered fixes. Two were sent to subagents the same day:
- filing the two `needs-triage` issues;
- the dev-only `NitroWindCover` logs.

The third, the guardrails (pre-commit hook, `codegen` script with a drift check, a recipe for running the example app from a worktree), was held until #29 merges into local `main`. The capture script, the emulator GPU change and pushing `main` were not part of this approval.
- Issues filed on 2026-12-02: #30 (blank More tabs) and #31 (Android cold-launch timeout).
