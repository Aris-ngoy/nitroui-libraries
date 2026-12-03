# Open questions: theme transitions (#28)

## 2026-12-02, from the #28 implementer report (commit 3923b46)
- **Blur differs per platform.** On iOS it blurs, then clears onto the new frame. On Android it blurs the old frame while fading it out. Should the two match?
- **Options passed to every style.** `origin` and `direction` are passed to native for every style, even the styles that ignore them. Is that the API we want?
- **Possible #27 bug.** The first Android transition after a cold launch (fade, light to dark) hit the 1000 ms safety timeout during Activity recreation, so the switch happened instantly. Later switches animated. On slow devices the 1000 ms limit may be too tight.
- **Unverified.** Android slide/blur smoothness needs a real device or an emulator with a hardware GPU.
- **Earlier bug.** On iPhone, the Motion and Inspector tabs under "More" in the example app render blank. This was there before #28.

Related: [Spec #15 progress](spec-15-progress.md), [ScopedTheme inside ScopedVariables](open-question-scope-precedence.md).

## 2026-12-02, from the `NitroWindCover` logs (commit 56eda5d)
- **Android back-to-back captures fail.** On the API 37 emulator, 5 of the 9 `nitrowind-native` harness transitions switched instantly: fade, circle, blur and both interrupt cases. The native log said `capture failed (Activity gone after PixelCopy)`. Each one started while the Activity was still recreating after the previous `transition: false` switch. The harness still passed, because it only checks end states. Is this the same cause as #31, a new bug, or only something the harness triggers? It hasn't been filed. On 2026-12-02 the user approved a diagnosis subagent covering this and #31 together.
- **Cold launch.** In that run, the first transition after the cold launch (`am start -S`) animated (455 ms) and did not hit the timeout, so #31 did not reproduce.
- **Reading JS lines on iOS.** JS console lines are logged at Info level, so `log stream` needs `--level info` to show them. The documented command was fixed before the commit.

## 2026-12-02, diagnosis subagent report (#31 and back-to-back captures)
The subagent worked on emulator-5560 (API 36), with a prototype fix f140ae3 on `t3/diagnose-android-theme-transitions`, based on bcd9788, before #33. The two problems have different causes and share only a trigger: an Activity recreation that's in progress or slow.
- **#31.** The safety timeout is armed once, before capture. Its single 1000 ms budget has to cover capture, the full JS re-render (JS runs on the Android main thread), the Activity recreation and one frame. 27 plain cold launches all animated. Under 20 busy loops, 2 of 4 cold launches timed out. Prototype fix in `transition.ts`: re-arm the timer when capture resolves and again when the scheme arrives. A truly stuck switch can then freeze the screen for about 2 s plus the duration instead of about 1 s. Recommendation: keep 1000 ms, but apply it per step. Two unit tests were added.
- **Back-to-back captures.** An instant `setTheme` queues an Activity relaunch, and an animated `setTheme` right after it captures the old Activity, which is destroyed mid-PixelCopy. `AndroidHost` attaches the new Activity only after its first layout, so the host has no Activity when the copy finishes. Mostly a harness artefact; double-tapping an animated toggle is not affected. Real users can hit it only in a narrow window: right after an instant switch made in code, or during a rotation or a system appearance change. Prototype fix in `ThemeCoverController.kt`: remember the newest Activity from `onActivityCreated` as a WeakReference, and fall back to it when the copy finishes. About 20 lines to redo on top of #33's refactor. After the fix, 3 harness runs had 0 instants.
- **Not fixed.** The `transition: false` harness test is racy: a cancel while a capture is in flight leaves the cover up for about 25 ms and can kill the next test's capture. A capture during the gap between the two Activities still fails; it was never observed.
- **Not verified.** No real device, no API 37, no SwiftShader. A busy loop stood in for a slow device.
- **Missing test seam.** The harness checks only end states, so it can't go red on the back-to-back failure. A native "last capture outcome" exposed to tests would make a real regression test.
- **Temporary material.** Loop scripts and instrumented copies were left in `/tmp/nw-diag/`.

## 2026-12-02, #31 and #36 fix report (branch `t3/fix-transition-timeout-capture-relaunch`)
Commits 0f54906 (#31) and c7d3a43 (#36), plus merge b06c3f9 bringing in main dc17969.
- **#31.** The timeout re-arms per step: when capture resolves, and again when the scheme arrives. 3 unit tests. Under 20 busy loops on API 36, main's code timed out 5 of 6 times and the fix 0 of 6. Under 36 loops the fix still timed out 3 of 6, with the scheme step taking 1.2-2.1 s, which this design treats as stuck. The API 37 emulator was running on the same host at the time.
- **#36.** `latestActivity`/`liveActivity()` fallback. A new native `lastCaptureOutcome()` is reachable only from the `nitrowind-native/testing` entry point. The harness test forces the race with a 300 ms busy-wait. It was red 3 of 3 on each emulator with the fix reverted, green with it.
- **Racy test.** The cause was a late `cancelCover` after an in-flight capture reported back. nitrowind now cancels right away while a capture is pending. 2 unit tests, both red before the fix.
- **Counts.** 190 tests; iOS harness 10/10; API 36 and API 37 harness 12/12 in 6 runs in a row each, with 0 instants and 0 timeouts.
- **Unexplained crash, seen once.** A `NullPointerException` in `FrameLayout.layoutChildren` from `DecorView.onLayout`, about 0.5 s after a safety-timeout cancel, during the first harness run while an iOS build was loading the host. It didn't recur in about 19 later Android runs, and it's unknown whether it was there before these changes.
- On 2026-12-02 the user chose to merge and push anyway, and to file the crash. It was filed as [#38](https://github.com/Aris-ngoy/nitroui-libraries/issues/38) (`needs-triage`), with reproducing it folded into the transition-diagnostics follow-up. The branch was merged into local `main` as 241371f: typecheck 5/5, 190 tests, no codegen drift. #31 and #36 stayed open, waiting for the user.
- Later on 2026-12-02 the user said to close them. Both were closed as completed, each with a comment naming its fix commit.

## 2026-12-02, filed
The Android cold-launch timeout was filed as [#31](https://github.com/Aris-ngoy/nitroui-libraries/issues/31) and the blank More tabs as [#30](https://github.com/Aris-ngoy/nitroui-libraries/issues/30), both labelled `needs-triage`. The user approved filing them.

## 2026-12-02, transition-diagnostics and #38 report (branch `t3/transition-diagnostics-38-repro`)
Commits 5ad0875 (verbose step logs), 1896058 (`transition-loop.sh`), merge dd4dc7a of `main` eea599d. Typecheck passed, 191 tests, no codegen drift. The user stopped the session before its last check, then had it close #38, push the branch and delete the other worktrees. The branch is on `origin` but not merged into `main`.
- **#38 reproduced once.** It crashed in 1 of 5 harness runs on API 37 under 30 guest and 4 host busy loops, and in 0 of 12 cold launches.
- **Cause.** During an Activity recreation the JS runtime is detached and timer callbacks queue up. The new Activity's first layout (`doOnLayout { setActive(true) }`) flushes them inside DecorView's layout pass. The nitrowind safety timer fires there, `cancelCover` calls `decor.removeView(cover)` mid-layout, and `FrameLayout.layoutChildren` hits a null child.
- **Before #31/#36.** 78cf61b had 0 crashes in 6 runs under the same load, because those late captures failed and no cover sat on the new Activity. The #36 fallback (c7d3a43) makes the crash reachable; the mechanism is older.
- **Not fixed.** #38 was closed as completed at the user's request, with the cause in a comment. Suggested fixes, not applied: post the cover removal until after layout, or have the runtime flush queued callbacks after layout.
- **Loose ends.** The slide tap harness test is flaky under load, probably an existing flake, not compared against `main` on emulator-5560. emulator-5560 is nearly out of storage and has `main`'s build. The `antigravity` drafts of #22 and #28 were saved as patches under the user's home directory before their worktrees were deleted.
- **User decisions, 2026-12-03.** Leave the #38 crash unfixed for now; the cause stays in the #38 comment and here. Merge the diagnostics branch: merged into local `main` as d492116, with typecheck 5/5, 191 tests, no codegen drift and a clean tree. Not pushed. The Gradle cache measurement was dropped.
- **User decisions, 2026-12-03 (blur parity & unused options):**
  - **Blur parity:** Keep the current platform-native behavior on iOS and Android and document the difference. Filed as [#40](https://github.com/Aris-ngoy/nitroui-libraries/issues/40), documented in `packages/nitrowind/docs/theme-transitions.md` (`a6f5f5c`), and merged into local `main` as `4117208`.
  - **Unused options (`origin`/`direction`):** Keep passing them as-is (no API change).
  - Remaining unverified item: Android slide/blur smoothness on a real device or hardware-GPU emulator.
