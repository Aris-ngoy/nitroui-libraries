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

## 2026-12-02, filed
The Android cold-launch timeout was filed as [#31](https://github.com/Aris-ngoy/nitroui-libraries/issues/31) and the blank More tabs as [#30](https://github.com/Aris-ngoy/nitroui-libraries/issues/30), both labelled `needs-triage`. The user approved filing them.
