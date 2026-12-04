import NitroBackgroundDownloaderLiveActivity
import SwiftUI
import WidgetKit

/// Widget Extension entry point. It draws the downloader's Live Activities with the package's
/// ready-made lock-screen and Dynamic Island views.
@main
struct NitroWindLiveActivityBundle: WidgetBundle {
  var body: some Widget {
    NitroTransferLiveActivityWidget()
  }
}
