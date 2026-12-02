# Parallel agent tools

## 2026-12-02
Before the chief-of-staff session started, the Antigravity agent tool had created worktrees for #22 and #28, under `~/.t3/userdata/providers/antigravity/.../worktrees/`, on branches `ticket/22-scoped-variables` and `ticket/28-circle-slide-blur-transitions`. Neither branch had commits. Both had uncommitted diffs: #22 touched 9 files (+432 lines) and #28 touched 17 files (+386 lines). The last edit was at 20:07 CET. At 20:19 the Antigravity process was still alive but idle.

The user decided to build on that work. The chief-of-staff saved each diff as a patch in its session scratchpad and gave the patches to new implementer subagents. The Antigravity worktrees were left alone.

The branch names `ticket/22-*` and `ticket/28-*` were already taken by those worktrees, so new work had to use other branch names.

Open question: should one tool own a ticket at a time, for example claimed through an issue label or assignee?

Related: [Spec #15 progress](spec-15-progress.md).
