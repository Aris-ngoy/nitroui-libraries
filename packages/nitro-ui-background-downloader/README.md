# nitro-ui-background-downloader

Background file downloader for NitroUI with two-phase task creation, pause/resume, progress throttling, custom headers, cellular controls, sanitized diagnostic logging, and relaunch reattachment on iOS and Android.

## Install

Add `nitro-ui-background-downloader` as a direct dependency of your NitroUI app (required for NitroUI autolinking), then run `nitro-ui prepare`:

```sh
bun add nitro-ui-background-downloader
```

## Usage

```ts
import {
  createDownloadTask,
  directories,
  getExistingDownloadTasks,
  setConfig,
} from 'nitro-ui-background-downloader'

setConfig({
  progressInterval: 250,
  progressMinBytes: 65536,
  maxParallelDownloads: 3,
})

const task = createDownloadTask({
  id: 'clip-1',
  url: 'https://example.com/clip.mp4',
  destination: `${directories.documents}/clip.mp4`,
  headers: { Authorization: 'Bearer token' },
  metadata: { title: 'Clip 1' },
})
  .begin((event) => {
    console.log('Started:', event.statusCode, event.expectedBytes)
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
  .start()

await task.pause()
await task.resume()

// Reattach after app relaunch
const existing = await getExistingDownloadTasks()
console.log('Reattached downloads:', existing.length)
```

## Documentation

Full documentation lives in [`packages/nitro-ui-background-downloader/docs`](https://github.com/Aris-ngoy/nitroui-libraries/tree/main/packages/nitro-ui-background-downloader/docs):

- **Quick start:** [Install and start downloading](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitro-ui-background-downloader/docs/quick-start.mdx)
- **Learn:** [How Background Downloader works](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitro-ui-background-downloader/docs/learn/architecture.mdx)
- **Guides:** [Handle iOS background wakeups](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitro-ui-background-downloader/docs/guides/ios-background-wakeups.mdx)
- **Reference:** [Functions](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitro-ui-background-downloader/docs/reference/api.mdx) · [Types](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitro-ui-background-downloader/docs/reference/types.mdx)
