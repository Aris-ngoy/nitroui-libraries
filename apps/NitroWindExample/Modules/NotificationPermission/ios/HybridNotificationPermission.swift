internal import NitroModules

// The example app posts no notifications on iOS: downloads use Live Activities, which need no permission.
final class HybridNotificationPermission: HybridNotificationPermissionSpec {
  static func status() throws -> NotificationPermissionStatus {
    .notrequired
  }

  static func request() throws -> any Promise<NotificationPermissionStatus> {
    resolved(.notrequired)
  }

  static func openSettings() throws -> any Promise<NotificationPermissionStatus> {
    resolved(.notrequired)
  }

  private static func resolved(_ status: NotificationPermissionStatus) -> any Promise<NotificationPermissionStatus> {
    let promise: any Promise<NotificationPermissionStatus> = .pending()
    promise.resolve(result: status)
    return promise
  }
}
