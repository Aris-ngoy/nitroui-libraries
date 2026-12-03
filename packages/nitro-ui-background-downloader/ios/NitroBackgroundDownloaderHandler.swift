internal import Foundation

/// Public AppDelegate bridge for iOS background URLSession wakeups.
///
/// Forward `application(_:handleEventsForBackgroundURLSession:completionHandler:)` here
/// so background transfers that finish while the app is suspended or terminated can deliver
/// their events and notify iOS when processing is complete.
public final class NitroBackgroundDownloaderHandler {
  private init() {}

  public static func handleEventsForBackgroundURLSession(
    identifier: String,
    completionHandler: @escaping () -> Void
  ) {
    BackgroundDownloaderEngine.shared.registerBackgroundCompletionHandler(
      identifier: identifier,
      completionHandler: completionHandler
    )
  }
}
