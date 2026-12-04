# Keep iOS Live Activities outside the transfer engine, in their own SwiftPM product

iOS Live Activity logic lives in `TransferLiveActivityController`, not in `BackgroundDownloaderEngine`. The engine calls it from a few hooks: `register` when a transfer starts, `progress` and `stateChanged` from its event emitters, `reattach` after `getExistingDownloadTasks`, and `setUpdateInterval` from `setConfig`. The hooks name a transfer kind (`download` or `upload`) and a transfer-agnostic phase, so uploads can call the same controller. The `ActivityAttributes` type and the SwiftUI views ship as a second SwiftPM product, `NitroBackgroundDownloaderLiveActivity`, with no Nitro or C++ dependency.

## Considered Options

- **Start and update activities inline in the engine.** Fewer files, but every lifecycle path in the engine (start, queue drain, pause, resume, stop, redirect failure, HTTP failure, background completion) would grow ActivityKit code, and upload work edits the same file.
- **Drive activities from JS events.** It would not work: when iOS wakes the app for a finished background transfer, JS may not be loaded, and the activity must still end.
- **Ask hosts to copy the attributes type into their Widget Extension.** That is a common ActivityKit pattern, but two copies drift. Linking a Widget Extension against the whole Nitro module would pull C++ and Hermes into an extension.

## Consequences

The emitters are the only choke points, so every path that changes a transfer's state also settles its activity, including background wakeups. The controller keeps its own store (`live-activities.json`), separate from `tasks.json`, so a relaunch keeps a transfer's opt-in without changing the persisted task record. ActivityKit calls run on the controller's own queue and never throw into the engine. When Live Activities are unavailable, the option does nothing.
