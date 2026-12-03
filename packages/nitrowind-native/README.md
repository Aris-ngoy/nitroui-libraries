# nitrowind-native

Optional native companion package for [`nitrowind`](https://nitrowind.mintlify.app/quick-start/jsx). Adds OS reduced-motion variants (`motion-reduce:` / `motion-safe:`) and animated theme transitions (`fade`, `circle`, `slide`, `blur`) to NitroUI apps.

## Install

Add `nitrowind-native` as a direct dependency of your NitroUI app (required for NitroUI autolinking), then run `nitro-ui prepare`:

```sh
bun add nitrowind-native
```

## Usage

Pass `nitroWindNative` to `configure` in your app's entry file before the first render:

```ts
import { registerApp } from 'nitro-ui-renderer'
import { configure } from 'nitrowind'
import { nitroWindNative } from 'nitrowind-native'
import { App } from './App'

configure({ native: nitroWindNative })
registerApp(App)
```

Keep `nitrowind` and `nitrowind-native` on the same version.

## Documentation

Full documentation lives on the Mintlify site ([`packages/nitrowind-native/docs`](./docs)):

- **Quick start:** [Attach `nitroWindNative`](https://nitrowind-native.mintlify.app/quick-start)
- **Learn:** [Why NitroWind Native](https://nitrowind-native.mintlify.app/learn/architecture)
- **Guides:** [Autolink and keep versions aligned](https://nitrowind-native.mintlify.app/guides/autolinking-and-versions)
- **Reference:** [Native API](https://nitrowind-native.mintlify.app/reference/native)
