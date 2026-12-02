# nitrowind-native

Optional native companion package for [`nitrowind`](../nitrowind/README.md).

`nitrowind` works without this package. Install `nitrowind-native` when your NitroUI app needs native OS signals or native overlays that NitroUI does not expose directly.

## What it adds

| Feature | With `nitrowind-native` | Without `nitrowind-native` |
|---|---|---|
| `motion-reduce:` / `motion-safe:` | Follows the OS "Reduce Motion" setting (`UIAccessibility.isReduceMotionEnabled` on iOS, `ANIMATOR_DURATION_SCALE == 0` on Android) and updates live when toggled | Reads as "no preference": `motion-reduce:` never matches and `motion-safe:` always matches |
| Animated theme transitions ([docs](../nitrowind/docs/theme-transitions.md)) | Native screen-snapshot cover transitions (`fade`, `circle`, `slide`, `blur`; `blur` fades before Android API 31) | Theme changes happen immediately |

## Installation

Add `nitrowind-native` as a **direct dependency** of your NitroUI app (NitroUI's CLI only autolinks direct dependencies with a `nitro.json`):

```sh
bun add nitrowind-native
```

Then run `nitro-ui prepare` (or `bun install` if your app runs `nitro-ui prepare` in `postinstall`). No manual iOS or Android native setup is required.

## Usage

Pass `nitroWindNative` explicitly to `configure` in your app's entry file, before the first render:

```ts
import { configure } from 'nitrowind'
import { nitroWindNative } from 'nitrowind-native'
import { registerApp } from 'nitro-ui-renderer'
import { App } from './App'

configure({ native: nitroWindNative })
registerApp(App)
```

`nitrowind` never imports `nitrowind-native` itself, so nothing depends on import side effects.

## Matching versions

`nitrowind` and `nitrowind-native` are released together and **must be on the same version**. In development builds, `configure({ native })` logs a warning if the versions differ.

`nitrowind-native` also pins `nitro-ui-renderer` to an exact peer dependency version (`0.2.1`) because its native code uses `nitro-ui-renderer`'s host APIs directly.
