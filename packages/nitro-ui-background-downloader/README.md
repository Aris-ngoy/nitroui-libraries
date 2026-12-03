# nitro-ui-background-downloader

Background file downloader for NitroUI with pause, resume, progress callbacks, custom headers, cellular controls, and relaunch reattachment on iOS and Android.

## Install

Add `nitro-ui-background-downloader` as a direct dependency of your NitroUI app (required for NitroUI autolinking), then run `nitro-ui prepare`:

```sh
bun add nitro-ui-background-downloader
```

## Usage

```ts
import {
  checkForExistingDownloads,
  configureBackgroundDownloader,
  download,
  getDirectories,
} from 'nitro-ui-background-downloader'

configureBackgroundDownloader({ progressIntervalMs: 250 })

const { documents } = getDirectories()

const task = download({
  id: 'clip-1',
  url: 'https://example.com/clip.mp4',
  destination: `${documents}/clip.mp4`,
  headers: { Authorization: 'Bearer token' },
})
  .progress((event) => {
    console.log(`${Math.round(event.percent * 100)}%`)
  })
  .done((event) => {
    console.log('Downloaded to', event.location)
  })
  .error((event) => {
    console.error('Download failed:', event.error)
  })

await task.pause()
await task.resume()

// Reattach after app relaunch
const existing = await checkForExistingDownloads()
console.log('Restored downloads:', existing.length)
```

## Documentation

Full documentation lives in [`packages/nitro-ui-background-downloader/docs`](https://github.com/Aris-ngoy/nitroui-libraries/tree/main/packages/nitro-ui-background-downloader/docs):

- **Quick start:** [Install and start downloading](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitro-ui-background-downloader/docs/quick-start.mdx)
- **Learn:** [How Background Downloader works](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitro-ui-background-downloader/docs/learn/architecture.mdx)
- **Guides:** [Handle iOS background wakeups](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitro-ui-background-downloader/docs/guides/ios-background-wakeups.mdx)
- **Reference:** [Functions](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitro-ui-background-downloader/docs/reference/api.mdx) · [Types](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitro-ui-background-downloader/docs/reference/types.mdx)
