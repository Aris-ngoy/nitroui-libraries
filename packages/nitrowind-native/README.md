# nitrowind-native

Optional native companion package for [`nitrowind`](../nitrowind/docs/quick-start/jsx.mdx). Adds OS reduced-motion variants (`motion-reduce:` / `motion-safe:`) and animated theme transitions (`fade`, `circle`, `slide`, `blur`) to NitroUI apps.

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

Full documentation lives in [`packages/nitrowind-native/docs`](./docs):

- **Quick start:** [Attach `nitroWindNative`](./docs/quick-start.mdx)
- **Learn:** [Why NitroWind Native](./docs/learn/architecture.mdx)
- **Guides:** [Autolink and keep versions aligned](./docs/guides/autolinking-and-versions.mdx)
- **Reference:** [Native API](./docs/reference/native.mdx)
