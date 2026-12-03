# Theme transitions

`setTheme` can animate a theme change. NitroWind covers the screen with a native snapshot of the old frame, switches the theme underneath it, and animates the snapshot away once the new frame has drawn. Android shows no flash, although switching the color scheme recreates the Activity.

See it in the example app's **Motion** tab: [`MotionScreen.tsx`](../../../apps/NitroWindExample/src/screens/MotionScreen.tsx).

> **Native only:** everything on this page needs [`nitrowind-native`](../../nitrowind-native/README.md); without it, every theme change is instant and NitroWind warns once in development. See [Native package](../README.md#native-package).

## Quick example

```tsx
import { TapGestureRecognizer, Text, View } from 'nitro-ui-renderer'
import { setTheme } from 'nitrowind'

const tap = new TapGestureRecognizer()
// onTap passes the tapped view, so the new theme grows out of the button.
tap.onTap = (_recognizer, view) => {
  void setTheme('dark', { transition: 'circle', origin: view })
}

export function DarkThemeButton() {
  return (
    <View gestureRecognizers={[tap]} className="rounded-xl bg-indigo-600 px-4 py-3">
      <Text className="font-semibold text-white">Dark theme</Text>
    </View>
  )
}
```

## Options

`setTheme(preference, options?)` takes:

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `transition` | `'fade' \| 'circle' \| 'slide' \| 'blur' \| false` | `configure`'s `transition.style` (`false`) | The style. `false` switches instantly. |
| `duration` | `number` (ms) | `configure`'s `transition.duration` (`400`) | How long the snapshot takes to animate away. |
| `origin` | `{ x, y }` or a NitroUI `View` | center of the screen | Where `'circle'` starts. A point is in root-view points. For a `View`, NitroWind uses the center of its `getFrameInWindow()`, measured when you call `setTheme`. A view that can't be measured falls back to the center. |
| `direction` | `'left' \| 'right'` | `'left'` | Which way `'slide'` moves the old frame off the screen. |

`origin` is ignored by every style except `'circle'`, and `direction` by every style except `'slide'`.

### Styles

| Style | iOS | Android |
| --- | --- | --- |
| `'fade'` | The old frame fades out. | The old frame fades out. |
| `'circle'` | A circle grows from `origin` and reveals the new theme. | Same. |
| `'slide'` | The old frame slides off towards `direction`. | Same. |
| `'blur'` | The old frame blurs, then the blur clears onto the new theme. | The old frame blurs as it fades out (API 31 and later). Before API 31 there's no `RenderEffect`, so `'blur'` fades. |

> **Platform-native `'blur'`:** `'blur'` is intentionally platform-native rather than visually identical on iOS and Android. On iOS, it blurs the snapshot during the first half of `duration` and then clears the blur onto the new frame; on Android (API 31+), it blurs the old frame as it fades out over `duration`, falling back to `'fade'` on older Android versions.

## Defaults in `configure`

Set a default style and duration once, so you don't repeat them at every call:

```ts
import { configure, setTheme } from 'nitrowind'
import { nitroWindNative } from 'nitrowind-native'

configure({
  native: nitroWindNative,
  transition: { style: 'fade', duration: 300 },
})

async function tour() {
  await setTheme('premium')                         // fades for 300 ms
  await setTheme('ocean', { transition: 'slide' })  // slides for 300 ms
  await setTheme('dark', { transition: false })     // instant
}
```

The default style is `false`, so without a `transition` in `configure`, only calls that ask for a transition animate.

## The promise

`setTheme` returns a `Promise<void>` that resolves when the transition has ended and the cover is gone. Await it to sequence work after the animation. The store, and so every class, switches to the new theme before the animation starts: `getTheme()` returns the new theme as soon as the snapshot is on screen.

## Interruptions

- **A second `setTheme` mid-transition wins.** NitroWind snapshots the screen again, including the cover that is still animating, so the switch stays smooth. The first promise resolves; it never rejects.
- **`transition: false` removes a running cover immediately** and switches instantly. The interrupted promise resolves.
- **A stuck cover is removed after about a second.** If the new frame never reports that it has drawn, NitroWind removes the cover, keeps the new theme and resolves the promise, so the app can never freeze behind a snapshot.
- **Touches are blocked while the cover is up**, so a user can't tap the stale snapshot.
- **The status bar keeps its old style until the animation is halfway**, so its icons don't jump ahead of the screen.

## What never animates

Only explicit `setTheme` calls animate. These are always instant:

- every theme change while the user has turned on **Reduce Motion** (iOS) or removed animations (Android), whatever the call asked for;
- every theme change when `nitrowind-native` isn't configured;
- `<ScopedTheme>` changes;
- OS appearance changes under the `'system'` preference;
- `updateCSSVariables`;
- `initialTheme` in `configure`.

## Debugging transitions

In debug builds the native cover logs one line per step under `NitroWindCover`: the capture (style, duration, and `origin` or `direction` when given), the finish with its elapsed time, any fallback (such as `'blur'` fading before API 31), and every instant switch with its reason. Release builds log nothing.

```sh
# iOS simulator
xcrun simctl spawn booted log stream --predicate 'category == "NitroWindCover"'

# Android
adb logcat -s NitroWindCover
```

A transition that animated logs `capture` and then `finish … elapsed=…`. A cover that NitroWind removed early logs `instant: cover cancelled from JS`.

The reason it was removed early comes from JavaScript, as does the reason a transition never started, such as Reduce Motion, a missing `nitrowind-native` or the safety timeout. In development these lines go to the JavaScript console with the prefix `[nitrowind] NitroWindCover:`. To read the native and JavaScript lines together:

```sh
# iOS simulator
xcrun simctl spawn booted log stream --level info --predicate 'category == "NitroWindCover" OR (category == "JavaScript" AND eventMessage CONTAINS "NitroWindCover")'

# Android
adb logcat -s NitroWindCover NitroUI
```

JavaScript console lines are logged at the info level, so the iOS command needs `--level info`. With more than one simulator booted, replace `booted` with the simulator's UDID. With more than one Android device connected, add `-s <serial>` after `adb`.

### Verbose step logs

For a transition that is slow, times out or switches instantly, turn on the step logs. They are off by default and never run in release builds.

- **JavaScript:** set `globalThis.__NITROWIND_VERBOSE_TRANSITIONS__ = true` in a development build. It is read on every `setTheme`, so you can set it at runtime, for example from the debugger console. Each animated `setTheme` then logs `gen=N +Ms <step>` lines under the same prefix: `start`, `capture resolved`, `store updated`, `commit`, `scheme arrived`, `frame ready`, `finishCover called`, `finish done` and `timeout`. It is a global rather than a `configure` option so it can be switched on without changing the app's setup.
- **Android:** `adb shell setprop log.tag.NitroWindCover VERBOSE` adds lines at verbose level, with no rebuild: Activity lifecycle with `isChangingConfigurations`, each capture request with the Activity's identity and state, each PixelCopy result with the host Activity at that moment, and each cover added or removed (with a stack trace when one is removed mid-layout). `setprop log.tag.NitroWindCover ''` turns them off.
- **iOS:** debug builds log the scene and window state at each capture, and each cover window shown or hidden, at debug level under the same category. Add `--level debug` to the `log stream` command.

In the example app, the Android property also turns on the JavaScript step logs at launch. Its [`scripts/transition-loop.sh`](../../../apps/NitroWindExample/scripts/transition-loop.sh) runs cold launches or the native harness in a loop, optionally under CPU load, and prints a per-generation timeline of a saved logcat. See the script's header for usage.
