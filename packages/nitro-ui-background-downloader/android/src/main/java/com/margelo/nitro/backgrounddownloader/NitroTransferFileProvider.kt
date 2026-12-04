package com.margelo.nitro.backgrounddownloader

import android.content.Context
import android.net.Uri
import androidx.core.content.FileProvider
import java.io.File

/**
 * Library-owned [FileProvider] that lets the tap-to-open completion notification share a finished
 * download with a viewer app.
 *
 * `nitro-ui-runtime` does not merge module manifests (ADR 0002), so host apps declare it:
 *
 * ```xml
 * <provider
 *   android:name="com.margelo.nitro.backgrounddownloader.NitroTransferFileProvider"
 *   android:authorities="${applicationId}.nitro.backgrounddownloader.fileprovider"
 *   android:exported="false"
 *   android:grantUriPermissions="true">
 *   <meta-data
 *     android:name="android.support.FILE_PROVIDER_PATHS"
 *     android:resource="@xml/nitro_bg_transfer_file_paths" />
 * </provider>
 * ```
 *
 * `@xml/nitro_bg_transfer_file_paths` ships with this package and is added to the app's resources
 * by `android/nitro-ui.gradle`. It shares the app's files, cache, and external app-specific
 * directories, the roots that `getDirectories()` returns.
 */
class NitroTransferFileProvider : FileProvider() {
  companion object {
    private const val AUTHORITY_SUFFIX = ".nitro.backgrounddownloader.fileprovider"

    fun authority(context: Context): String = context.packageName + AUTHORITY_SUFFIX

    /** Throws [IllegalArgumentException] when the provider is not declared or [file] is outside its roots. */
    internal fun uriForFile(context: Context, file: File): Uri =
      FileProvider.getUriForFile(context, authority(context), file)
  }
}
