# Zero-dependency atomic JSON persistence on Android

Task records, headers, transfer metadata, and completed part-upload results on Android are persisted via atomic temp-file writes to app-private JSON storage instead of Tencent MMKV. This keeps `nitro-ui-background-downloader` dependency-free under `nitro-ui-runtime` and avoids native C++ symbol/version collisions for host apps that already ship `react-native-mmkv`.

## Considered Options

- **Tencent MMKV** (used by upstream `react-native-background-downloader`). Fast key-value storage, but adds a native C++ dependency that conflicts with apps bundling another MMKV version and requires build/plugin workarounds (`mmkvVersion`, `skipMmkvDependency`).
- **SQLite / Room**. Requires schema migrations and additional AndroidX dependencies for a small map of active/recent transfer records.

## Consequences

Persistence stays simple, portable, and crash-safe (write to `.tmp`, then atomic rename) with zero extra Gradle artifacts. Records must remain bounded (pruning stopped/acknowledged terminal records) so JSON serialization stays sub-millisecond.
