# nitro-ui-background-downloader

Background file downloads and uploads for NitroUI on iOS and Android. Transfers keep running while the app is in the background or the screen is locked, and reattach after a relaunch. Includes two-phase task creation, pause/resume, raw, multipart and S3-style part uploads, iOS data protection levels, Android notifications with grouping, progress throttling, and sanitized diagnostic logging.

<p align="center">
  <img src="https://raw.githubusercontent.com/Aris-ngoy/nitroui-libraries/main/packages/nitro-ui-background-downloader/docs/images/android-task-progress.png" alt="Download task with progress, pause and stop" width="200" />
  <img src="https://raw.githubusercontent.com/Aris-ngoy/nitroui-libraries/main/packages/nitro-ui-background-downloader/docs/images/ios-live-activity-downloading.png" alt="iOS Live Activity on the lock screen" width="200" />
  <img src="https://raw.githubusercontent.com/Aris-ngoy/nitroui-libraries/main/packages/nitro-ui-background-downloader/docs/images/android-live-update-lock-screen.png" alt="Android 16 Live Update on the lock screen" width="200" />
  <img src="https://raw.githubusercontent.com/Aris-ngoy/nitroui-libraries/main/packages/nitro-ui-background-downloader/docs/images/android-notification-shade.png" alt="Android transfer notification with a cancel action" width="200" />
</p>

## Install

Add `nitro-ui-background-downloader` as a direct dependency of your NitroUI app (required for NitroUI autolinking), then run `nitro-ui prepare`:

```sh
bun add nitro-ui-background-downloader
```

Then set up each platform:

- **Android:** declare the job service, the foreground service and their permissions in `AndroidManifest.xml`; see [Set up Android background transfers](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitro-ui-background-downloader/docs/guides/android-setup.mdx). No Gradle changes or extra native dependencies: task records are plain JSON files, not MMKV.
- **iOS:** forward `application(_:handleEventsForBackgroundURLSession:completionHandler:)` to `NitroBackgroundDownloaderHandler`; see [Handle iOS background wakeups](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitro-ui-background-downloader/docs/guides/ios-background-wakeups.mdx). iOS cancels all background transfers when the user force-quits the app from the App Switcher; transfers continue when iOS itself suspends or terminates it.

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

## Uploads

```ts
import {
  completeUploadHandler,
  createUploadTask,
  directories,
  getExistingUploadTasks,
} from 'nitro-ui-background-downloader'

createUploadTask({
  id: 'avatar-42',
  url: 'https://example.com/users/42/avatar',
  source: `${directories.documents}/avatar.jpg`,
  fieldName: 'avatar',
  mimeType: 'image/jpeg',
  parameters: { userId: '42' },
})
  .done((event) => {
    console.log('Uploaded:', event.responseCode, event.responseBody)
  })
  .start()

// Read uploads that finished while the app wasn't running
for (const task of await getExistingUploadTasks()) {
  if (task.state === 'DONE') {
    console.log(task.id, task.responseCode)
    completeUploadHandler(task.id)
  }
}
```

Pass `partUrls` instead of `url` to send the file in parts to presigned S3 `UploadPart` URLs.

## Documentation

Full documentation lives in [`packages/nitro-ui-background-downloader/docs`](https://github.com/Aris-ngoy/nitroui-libraries/tree/main/packages/nitro-ui-background-downloader/docs):

- **Quick start:** [Install and start downloading](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitro-ui-background-downloader/docs/quick-start.mdx)
- **Learn:** [How Background Downloader works](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitro-ui-background-downloader/docs/learn/architecture.mdx)
- **Guides:**
  - Set up: [Set up Android background transfers](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitro-ui-background-downloader/docs/guides/android-setup.mdx) · [Handle iOS background wakeups](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitro-ui-background-downloader/docs/guides/ios-background-wakeups.mdx)
  - Downloads: [Save downloads on a locked iPhone](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitro-ui-background-downloader/docs/guides/ios-data-protection.mdx) · [Show Android download notifications](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitro-ui-background-downloader/docs/guides/android-notifications.mdx) · [Show iOS download progress on the lock screen](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitro-ui-background-downloader/docs/guides/ios-live-activities.mdx) · [Show Android download progress on the lock screen](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitro-ui-background-downloader/docs/guides/android-live-updates.mdx)
  - Uploads: [Upload files in the background](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitro-ui-background-downloader/docs/guides/background-uploads.mdx) · [Upload a large file to S3 in parts](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitro-ui-background-downloader/docs/guides/s3-part-uploads.mdx)
- **Reference:** [Functions](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitro-ui-background-downloader/docs/reference/api.mdx) · [Types](https://github.com/Aris-ngoy/nitroui-libraries/blob/main/packages/nitro-ui-background-downloader/docs/reference/types.mdx)
