#if canImport(ActivityKit) && canImport(WidgetKit) && os(iOS)
public import ActivityKit
public import SwiftUI
public import WidgetKit

/// Ready-made Live Activity widget for background downloads and uploads.
///
/// Add it to your Widget Extension's `WidgetBundle`:
///
/// ```swift
/// import NitroBackgroundDownloaderLiveActivity
/// import SwiftUI
/// import WidgetKit
///
/// @main
/// struct TransfersWidgetBundle: WidgetBundle {
///   var body: some Widget {
///     NitroTransferLiveActivityWidget()
///   }
/// }
/// ```
///
/// To draw your own design, write an `ActivityConfiguration(for: NitroTransferActivityAttributes.self)`
/// instead, and reuse `NitroTransferLockScreenView` or the attribute fields as you like.
@available(iOS 16.1, *)
public struct NitroTransferLiveActivityWidget: Widget {
  public init() {}

  public var body: some WidgetConfiguration {
    ActivityConfiguration(for: NitroTransferActivityAttributes.self) { context in
      NitroTransferLockScreenView(attributes: context.attributes, state: context.state)
        .activityBackgroundTint(nil)
        .activitySystemActionForegroundColor(.accentColor)
    } dynamicIsland: { context in
      DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          NitroTransferPhaseIcon(kind: context.attributes.kind, phase: context.state.phase)
            .font(.title2)
        }
        DynamicIslandExpandedRegion(.trailing) {
          Text(context.state.statusText)
            .font(.caption)
            .foregroundStyle(.secondary)
        }
        DynamicIslandExpandedRegion(.center) {
          Text(context.attributes.title)
            .font(.headline)
            .lineLimit(1)
        }
        DynamicIslandExpandedRegion(.bottom) {
          VStack(alignment: .leading, spacing: 4) {
            NitroTransferProgressBar(state: context.state)
            Text(context.state.progressText)
              .font(.caption)
              .foregroundStyle(.secondary)
              .monospacedDigit()
          }
        }
      } compactLeading: {
        NitroTransferPhaseIcon(kind: context.attributes.kind, phase: context.state.phase)
      } compactTrailing: {
        NitroTransferPercentText(state: context.state)
      } minimal: {
        NitroTransferPhaseIcon(kind: context.attributes.kind, phase: context.state.phase)
      }
    }
  }
}

/// Lock-screen and banner layout: title, file name, status, progress bar and progress text.
@available(iOS 16.1, *)
public struct NitroTransferLockScreenView: View {
  public let attributes: NitroTransferActivityAttributes
  public let state: NitroTransferActivityState

  public init(attributes: NitroTransferActivityAttributes, state: NitroTransferActivityState) {
    self.attributes = attributes
    self.state = state
  }

  public var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      HStack(alignment: .top, spacing: 10) {
        NitroTransferPhaseIcon(kind: attributes.kind, phase: state.phase)
          .font(.title2)
        VStack(alignment: .leading, spacing: 2) {
          Text(attributes.title)
            .font(.headline)
            .lineLimit(1)
          if attributes.fileName != attributes.title {
            Text(attributes.fileName)
              .font(.caption)
              .foregroundStyle(.secondary)
              .lineLimit(1)
          }
        }
        Spacer(minLength: 8)
        Text(state.statusText)
          .font(.subheadline.weight(.semibold))
          .foregroundStyle(NitroTransferPhaseIcon.tint(for: state.phase))
      }
      NitroTransferProgressBar(state: state)
      HStack {
        Text(state.progressText)
          .font(.caption)
          .foregroundStyle(.secondary)
          .monospacedDigit()
        Spacer()
        NitroTransferPercentText(state: state)
          .font(.caption)
          .foregroundStyle(.secondary)
      }
    }
    .padding(16)
  }
}

/// Determinate progress bar for a transfer. An unknown total shows an empty bar.
@available(iOS 16.1, *)
public struct NitroTransferProgressBar: View {
  public let state: NitroTransferActivityState

  public init(state: NitroTransferActivityState) {
    self.state = state
  }

  public var body: some View {
    ProgressView(value: state.fraction ?? 0)
      .progressViewStyle(.linear)
      .tint(NitroTransferPhaseIcon.tint(for: state.phase))
  }
}

/// Percentage text, or the status when the total is unknown.
@available(iOS 16.1, *)
public struct NitroTransferPercentText: View {
  public let state: NitroTransferActivityState

  public init(state: NitroTransferActivityState) {
    self.state = state
  }

  public var body: some View {
    if let fraction = state.fraction {
      Text("\(Int((fraction * 100).rounded(.down)))%")
        .monospacedDigit()
    } else {
      Text(state.statusText)
    }
  }
}

/// SF Symbol for a transfer's kind and phase.
@available(iOS 16.1, *)
public struct NitroTransferPhaseIcon: View {
  public let kind: NitroTransferKind
  public let phase: NitroTransferPhase

  public init(kind: NitroTransferKind, phase: NitroTransferPhase) {
    self.kind = kind
    self.phase = phase
  }

  public var body: some View {
    Image(systemName: Self.symbolName(kind: kind, phase: phase))
      .foregroundStyle(Self.tint(for: phase))
  }

  public static func symbolName(kind: NitroTransferKind, phase: NitroTransferPhase) -> String {
    switch phase {
    case .pending:
      return "clock"
    case .active:
      return kind == .download ? "arrow.down.circle.fill" : "arrow.up.circle.fill"
    case .paused:
      return "pause.circle.fill"
    case .completed:
      return "checkmark.circle.fill"
    case .failed:
      return "exclamationmark.triangle.fill"
    case .stopped:
      return "xmark.circle.fill"
    }
  }

  public static func tint(for phase: NitroTransferPhase) -> Color {
    switch phase {
    case .pending, .stopped:
      return .secondary
    case .active:
      return .blue
    case .paused:
      return .orange
    case .completed:
      return .green
    case .failed:
      return .red
    }
  }
}
#endif
