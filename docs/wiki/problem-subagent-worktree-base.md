# Subagent worktrees start from origin/main

## 2026-12-02
The #22 implementer subagent reported that its Agent-tool worktree started on 46fd84a. That was `origin/main` at the time, not local `main` (6be73f5), which was 12 unpushed ticket merges ahead (see [Integration branch](decision-integration-branch.md)). The subagent's brief said to confirm the base and reset if needed, so it reset onto local `main`. Without that line it would have built on stale code.

The same report found two more problems:
- A fresh worktree has no `node_modules`, so `tsc` and the example app silently resolved `nitrowind` to the main checkout's code. To run the device harness, the subagent ran `bun install --frozen-lockfile` and `bun run build` inside the worktree.
- The worktree guard refused compound shell commands that used heredocs, so files were written with Write/Edit instead.

Ways to remove the cause, offered to the user on 2026-12-02:
- push local `main`;
- keep the "confirm base and reset" line in every brief;
- add a worktree setup step (install + build).

Related: [Spec #15 progress](spec-15-progress.md).

## 2026-12-02, at the #22 merge
The example app (`apps/NitroWindExample`) type-checks against `packages/nitrowind/dist`, not the package source. Right after the #22 merge, its `tsc` failed with "no exported member 'ScopedVariables'" until someone ran `bun run build` in `packages/nitrowind`. Any brief that typechecks the example needs to build the package first.

## 2026-12-02, at the #28 merge
The turbo `typecheck` and `test` runs came back as all cache hits. The merger had to re-run them with `--force` to be sure they actually ran.

## 2026-12-02, logs session resumed with "continue"
The `NitroWindCover` logs brief said "you are in your own git worktree". A follow-up session sent "continue" and started in the main checkout instead. It found the earlier session's uncommitted work in the locked worktree `agent-a4387e7a7f370eb07` and carried on there. A dev server from the earlier session was still running on port 8093 for that worktree. Briefs should name the worktree path whenever they say "your worktree".

## 2026-12-02, from the #33 report
- `bun --cwd apps/NitroWindExample run android --build-only` printed only Bun's usage text. `bun --cwd apps/NitroWindExample nitro-ui android|ios --build-only` worked. Briefs written before then gave the first form.
- In a fresh worktree the Android build failed until `ANDROID_HOME` was set, because the worktree has no `local.properties`.
- `nitro-ui module` reordered the app's `package.json` and added a redundant `workspaces` key. The agent reverted all but the new dependency.

## 2026-12-02, from the #31 diagnosis and the env-fix merges
- Two more agents hit the missing `ANDROID_HOME` / `local.properties`. One set `ANDROID_HOME=$HOME/Library/Android/sdk` on every command.
- Two agents (the env fixes and its merger) hit `Cannot find module '#nitro/TouchProbe'` until they ran `nitro-ui prepare`.
- A background dev server was killed at the 30-minute background-task limit.
- `adb shell` on emulator-5560 hung until `adb reconnect`.
- Harness tests time out after 5 s unless `it` gets a third, timeout argument.

## 2026-12-02, #37 fix (branch `t3/fresh-worktree-setup-gaps`, a1ddf94)
- **Correction.** Bun does run the app's `postinstall` on a first install. It skips it when `bun install` reports "no changes", which is how a worktree installed before TouchProbe, or one whose generated output is gone, hits the error.
- **Typecheck.** The fix is an app `nitro-prepare` script that turbo `typecheck` depends on (uncached, about 0.3 s). Proven on a fresh clone and on the stale case: 5/5 tasks passed.
- **Android SDK.** `android/settings.gradle.kts` writes a gitignored `local.properties` when no `ANDROID_HOME`/`ANDROID_SDK_ROOT` is set, using the first default SDK location that exists. A fresh-worktree debug build succeeded in 8 min 30 s.
- **Recipe command.** `bun run android --build-only` works from the app directory. Only the root `bun --cwd … run` form prints usage. The recipe now gives working commands and the harness timeout options (a third `it` argument, or `--test-timeout`, which also covers `beforeAll`/`afterAll`).
- A merger subagent was started the same day.
- Merged into local `main` on 2026-12-02 as 3a07058. Typecheck passed 5/5, with `nitro-prepare` running by itself; 185 tests passed; `check:codegen` reported no drift; no `local.properties` appeared.

## 2026-12-02, correction from the #28 retro
The "build the package first" note above applies only when `tsc` runs inside `apps/NitroWindExample`. Root `bun run typecheck` (turbo, `dependsOn: ["^build"]`) builds `nitrowind` before typechecking. Briefs should say "typecheck from the repo root". In the #28 session, `bun install` in a fresh worktree took 1.6 s. See [Retro #28](retro-2026-12-02-ticket-28.md).

## 2026-12-03, from Spec #52 worktrees (`4b04acd..4be7ff2`)
- **Stale `bun.lock`**: `4b04acd` added `apps/docs/package.json` without updating `bun.lock`, so `bun install --frozen-lockfile` failed in every Spec #52 worktree (and will fail in CI until refreshed). Subagents also hit sandbox `EPERM` on `~/.bun/install/cache/` during `bun install`.
- **Sandboxed `git`**: macOS `/usr/bin/git` triggers an `xcode-select` sandbox error; `/opt/homebrew/bin/git` (or `PATH="/opt/homebrew/bin:$PATH"`) works inside the sandbox for git commands, `.githooks/pre-commit`, and `scripts/check-codegen.sh`. `git merge` into the main checkout still needed unsandboxed access for `.git/ORIG_HEAD.lock`. See [Retro: Spec #52](retro-2026-12-03-spec-52.md).
