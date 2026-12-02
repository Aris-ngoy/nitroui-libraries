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

## 2026-12-02, filed
The Android cold-launch timeout was filed as [#31](https://github.com/Aris-ngoy/nitroui-libraries/issues/31) and the blank More tabs as [#30](https://github.com/Aris-ngoy/nitroui-libraries/issues/30), both labelled `needs-triage`. The user approved filing them.
