/**
 * Test-only hooks into the native theme cover, for the package's own device tests.
 * Not part of the public API: names and values can change in any release.
 */
import { ThemeCover } from './specs/ThemeCover.nitro'

let themeCover: ThemeCover | undefined

/**
 * What the most recent native capture did, so a device test can tell an animated switch from one that
 * fell back to instant. `'none'` before the first capture, then `'captured'` or `'failed: <reason>'`.
 * Android also reports `'pending'`, `'captured on the recreated Activity'`, `'reused: <reason>'` and
 * `'superseded'`.
 */
export function lastCaptureOutcome(): string {
  themeCover ??= new ThemeCover()
  return themeCover.lastCaptureOutcome()
}
