# Wiki index

A dated record of decisions, recurring problems and progress, kept by the chief-of-staff agent. A page records what was true on its date. It does not describe the code as it stands today. Sources (issues, commits, reports) are cited, never copied.

## Decisions
- [Wiki location](decision-wiki-location.md): where this wiki lives and why.
- [Integration branch](decision-integration-branch.md): ticket branches are merged into local `main`; standing merge/push/close approval for Spec #63 from 2026-12-04.

## Progress
- [Spec #15 progress](spec-15-progress.md): which tickets of the NitroWind themes/variables/transitions spec are done, and which are in flight, including the review fix pass (#32 to #34) and the #30/#31 diagnoses.
- [Spec #44 progress](spec-44-progress.md): NitroWind ergonomics & styling gaps (#45–#48) — resolver conflict clearing & `cn()`, NitroUI function components & `withNitroWind()`, CSS math & `vw`/`vh` & variable namespaces, and docs.
- [Spec #52 progress](spec-52-progress.md): NitroWind CSS parser, theming, custom classes, `nitrowind/plugin`, docs & example app (#53–#56 + review fixes `4be7ff2`).
- [Spec #63 progress](spec-63-progress.md): `nitro-ui-background-downloader` parity spec (#64–#71) — baseline committed at `d7b9f96`, 8 sub-issues published with native blocking edges; Waves 1–2 (`#64`–`#66`) merged at `a795d8a` on 2026-12-03 and pushed at `1ecc7cf` on 2026-12-04; lock-screen notification findings, `#72` (iOS Live Activity) and `#73` (disk-full bug) filed, fixed and merged at `253b535` on 2026-12-04.

## Open questions
- [Transition open questions](open-question-transitions.md): Android slide/blur smoothness on a real device or hardware-GPU emulator is still unverified (blur parity #40 and unused options were resolved on 2026-12-03).

## Resolved questions
- [ScopedTheme inside ScopedVariables](open-question-scope-precedence.md): resolved on 2026-12-03 (#39) to match CSS cascade (inner theme wins over outer variables).
- [Transition blur parity (#40) and unused options](open-question-transitions.md): resolved on 2026-12-03 (keep platform-native blur and document the difference; keep passing `origin`/`direction` as-is).

## Recurring problems
- [Subagent worktree base](problem-subagent-worktree-base.md): Agent-tool worktrees start from `origin/main` and have no `node_modules`.
- [Blank More tabs (#30)](problem-example-more-tabs.md): upstream nitro-ui-navigation bug, app workaround cfa1b43, agent-device `--udid` friction.
- [Parallel agent tools](problem-parallel-agent-tools.md): other agent tools (Antigravity) work on the same tickets in their own worktrees.

## Retros
- [Retro: #28 implementer](retro-2026-12-02-ticket-28.md): device checks took 60% of the time; ranked fixes to the environment.
- [Retro: #31 diagnosis](retro-2026-12-02-diagnosis-31.md): hand-written loops gave false INSTANTs; candidates are a transition-loop script, verbose dev logs and pre-commit hook patterns.
- [Retro: Spec #52](retro-2026-12-03-spec-52.md): stale `bun.lock` from `4b04acd`, sandboxed `/usr/bin/git` in hooks/scripts, mechanical glossary linter & `check:docs` hook candidates.
