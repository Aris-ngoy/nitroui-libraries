package com.margelo.nitro.backgrounddownloader

/** Texts for one transfer kind. `progress` supports `{progress}` (whole percent). */
internal data class TransferNotificationTexts(
  /** Title used when a transfer has no per-task title; `null` falls back to the file name. */
  val title: String?,
  val starting: String,
  val progress: String,
  val paused: String,
  val finished: String,
  val cancel: String,
) {
  companion object {
    val DOWNLOAD_DEFAULTS =
      TransferNotificationTexts(
        title = null,
        starting = "Starting download…",
        progress = "Downloading… {progress}%",
        paused = "Download paused",
        finished = "Download complete",
        cancel = "Cancel",
      )

    /** Upload texts are not configurable yet; uploads (#68) can add them to the spec. */
    val UPLOAD_DEFAULTS =
      TransferNotificationTexts(
        title = null,
        starting = "Starting upload…",
        progress = "Uploading… {progress}%",
        paused = "Upload paused",
        finished = "Upload complete",
        cancel = "Cancel",
      )
  }
}

/**
 * A group summary text resolved by JS ahead of time. Native never calls back into JS (a JS callback
 * invoked synchronously from a background thread aborts the app), so pluralization callbacks arrive
 * as [values] pre-computed for counts `0 until values.size`.
 */
internal data class TransferGroupText(
  val template: String?,
  val values: List<String>,
) {
  fun format(count: Int): String {
    val safeCount = count.coerceAtLeast(0)
    if (values.isNotEmpty()) {
      if (safeCount < values.size) return values[safeCount]
      // Above the pre-computed range, plural rules depend only on count % 10 and count % 100, so
      // reuse the string for 100 + (count % 100) with that number swapped for the real count.
      if (values.size >= 200) {
        val representative = 100 + (safeCount % 100)
        return values[representative].replace(representative.toString(), safeCount.toString())
      }
      return values.last()
    }
    return TransferNotificationConfig.formatTemplate(template ?: "", count = safeCount)
  }

  companion object {
    fun from(native: NativeNotificationGroupText?, defaultTemplate: String): TransferGroupText {
      val values = native?.values?.toList().orEmpty()
      return TransferGroupText(template = native?.template ?: defaultTemplate, values = values)
    }
  }
}

internal enum class TransferGroupingMode {
  INDIVIDUAL,
  SUMMARY_ONLY,
}

/** Immutable notification settings read by [TransferNotificationProvider]. */
internal data class TransferNotificationConfig(
  val showNotificationsEnabled: Boolean = false,
  val showCancelAction: Boolean = false,
  val showCompletionNotification: Boolean = false,
  val downloadTexts: TransferNotificationTexts = TransferNotificationTexts.DOWNLOAD_DEFAULTS,
  val uploadTexts: TransferNotificationTexts = TransferNotificationTexts.UPLOAD_DEFAULTS,
  val groupingEnabled: Boolean = false,
  val groupingMode: TransferGroupingMode = TransferGroupingMode.INDIVIDUAL,
  val groupTitle: TransferGroupText = TransferGroupText(DEFAULT_GROUP_TITLE, emptyList()),
  val groupText: TransferGroupText = TransferGroupText(DEFAULT_GROUP_TEXT, emptyList()),
) {
  val isSummaryOnly: Boolean
    get() = groupingEnabled && groupingMode == TransferGroupingMode.SUMMARY_ONLY

  fun textsFor(kind: TransferKind): TransferNotificationTexts =
    when (kind) {
      TransferKind.DOWNLOAD -> downloadTexts
      TransferKind.UPLOAD -> uploadTexts
    }

  /** Returns a copy with every field present in [config] applied; absent fields keep their value. */
  fun merging(config: NativeDownloaderConfig): TransferNotificationConfig {
    var next = this
    config.showNotificationsEnabled?.let { next = next.copy(showNotificationsEnabled = it) }
    config.showCancelAction?.let { next = next.copy(showCancelAction = it) }
    config.showCompletionNotification?.let { next = next.copy(showCompletionNotification = it) }
    config.notificationTexts?.let { texts ->
      val defaults = TransferNotificationTexts.DOWNLOAD_DEFAULTS
      next =
        next.copy(
          downloadTexts =
            TransferNotificationTexts(
              title = texts.downloadTitle?.takeIf { it.isNotBlank() },
              starting = texts.downloadStarting ?: defaults.starting,
              progress = texts.downloadProgress ?: defaults.progress,
              paused = texts.downloadPaused ?: defaults.paused,
              finished = texts.downloadFinished ?: defaults.finished,
              cancel = texts.downloadCancel ?: defaults.cancel,
            )
        )
    }
    config.notificationsGrouping?.let { grouping ->
      next =
        next.copy(
          groupingEnabled = grouping.enabled,
          groupingMode =
            when (grouping.mode) {
              NotificationGroupingMode.SUMMARYONLY -> TransferGroupingMode.SUMMARY_ONLY
              else -> TransferGroupingMode.INDIVIDUAL
            },
          groupTitle = TransferGroupText.from(grouping.texts?.groupTitle, DEFAULT_GROUP_TITLE),
          groupText = TransferGroupText.from(grouping.texts?.groupText, DEFAULT_GROUP_TEXT),
        )
    }
    return next
  }

  companion object {
    const val DEFAULT_GROUP_TITLE = "Transfers"
    const val DEFAULT_GROUP_TEXT = "{count} in progress"

    /** Same placeholder rules as `formatNotificationTemplate` in `src/notifications.ts`. */
    fun formatTemplate(template: String, progress: Int? = null, count: Int? = null): String {
      var result = template
      if (progress != null) result = result.replace("{progress}", progress.toString())
      if (count != null) result = result.replace("{count}", count.toString())
      return result
    }

    /**
     * Progress text when the total size is unknown: drops the `{progress}` placeholder and a `%`
     * right after it, so `"Downloading… {progress}%"` reads `"Downloading…"`.
     */
    fun stripProgress(template: String): String =
      template.replace(Regex("""\s*\{progress\}\s*%?"""), "").trim().ifEmpty { template.replace("{progress}", "").trim() }
  }
}
