# Blank tabs under "More" in the example app (#30)

## 2026-12-02, diagnosis subagent report
The Motion and Inspector tabs under "More" render blank on iPhone, and the cause is upstream, in `nitro-ui-navigation` 0.2.1. Both NitroWind and the example app were ruled out by a minimal repro: six plain `Text` tabs, no nitrowind.
- **Native side:** `HybridNavigationTabs.swift:93-95` handles only tab-bar taps. A screen opened from UIKit's More list is never reported to JS.
- **JS side:** tabs default to `lazy: true` (`createBottomTabNavigator.tsx:63`). A tab that JS never sees selected never renders.
- **iPad:** not affected. iPadOS shows all six tabs, so there is no More list. A narrow Split View window was not checked.
- **Workaround:** committed on `t3/diagnose-ios-more-tabs-blank` as cfa1b43, setting `lazy: false` on Motion and Inspector in `apps/NitroWindExample/src/App.tsx`. JS still believes the previous tab is focused. Not merged; waiting on the user.
- **No regression test:** the harness can't reach UIKit's More list. The agent's scripted agent-device loop catches it in about 33 s.
- **Upstream report:** a draft and repro were in `/tmp/issue30/` (temporary, not durable). It suggests that `margelo/nitro-ui` observe the More controller and turn off tab customisation, since "Edit" reordering might break the index mapping (unverified). Not filed; it would be an outward-facing post, so it's the user's call.

## Friction recorded the same day
- The user's `~/.agent-device/config.json` sets a default `udid` for a physical iPhone, and `--device <UDID>` matches device names, not UDIDs. The agent's first `open` went to the locked physical phone. Pass `--udid` on every agent-device command.
- An idle agent-device session from an already-merged worktree still held the simulator.
- `docs/wiki/` is untracked, so worktrees don't have it, and agents read it from the main checkout.
- `axe` doesn't work under Xcode 27.

## 2026-12-02, the user's answer
Merge the app workaround cfa1b43 into local `main` after #33, and comment the cause on #30. The upstream report was not chosen, so it was not filed.

## 2026-12-03
On 2026-12-03, with the user's approval, #30 was closed as worked-around in the example app (`c6c0acc` on `origin/main`).

Related: [Transition open questions](open-question-transitions.md), [Spec #15 progress](spec-15-progress.md).
