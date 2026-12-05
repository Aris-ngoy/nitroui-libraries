import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/NotificationPermission'

/**
 * Whether the app may post notifications.
 * - `granted`: it may.
 * - `undetermined`: Android 13+, never asked yet. `request()` shows the system prompt.
 * - `denied`: refused, or notifications are off for the app. On Android 13+, `request()` shows the prompt again
 *   until the user has refused it twice; after that only the app's notification settings can turn it on.
 * - `notRequired`: Android 12 and below, which grant it at install, and iOS, where the example app posts no
 *   notifications.
 */
export type NotificationPermissionStatus = 'granted' | 'undetermined' | 'denied' | 'notRequired'

/**
 * The runtime `POST_NOTIFICATIONS` permission that Android 13 (API 33) and later require for download
 * notifications. NitroUI has no runtime-permission API, so the example app asks through this module.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridNotificationPermission' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridNotificationPermission' } })
export declare class NotificationPermission extends HybridObject {
  /** The current status. Cheap enough to call on every render of a settings screen. */
  static status(): NotificationPermissionStatus

  /**
   * Shows the system prompt on Android 13+ unless the permission is granted, then resolves with the new status.
   * Below Android 13 and on iOS it shows nothing and resolves with `notRequired`.
   */
  static request(): Promise<NotificationPermissionStatus>

  /**
   * Opens the system screen with the app's notification settings, then resolves with the status once the user
   * comes back to the app. Resolves at once on iOS.
   */
  static openSettings(): Promise<NotificationPermissionStatus>
}
