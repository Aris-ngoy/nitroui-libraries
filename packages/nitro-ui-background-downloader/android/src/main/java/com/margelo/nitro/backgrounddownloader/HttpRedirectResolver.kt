package com.margelo.nitro.backgrounddownloader

import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

internal class RedirectLimitExceededException(
  val maxRedirects: Int,
  val statusCode: Int,
  message: String,
) : IOException(message)

internal class RedirectResolutionException(
  val statusCode: Int,
  message: String,
) : IOException(message)

/**
 * Resolves HTTP 3xx redirect chains explicitly with `instanceFollowRedirects = false` so per-task
 * `maxRedirects` caps, relative `Location` headers, and cross-origin header stripping are enforced
 * consistently across download execution harnesses.
 */
internal object HttpRedirectResolver {
  private const val DEFAULT_MAX_REDIRECTS = 20
  private val REDIRECT_STATUS_CODES = setOf(301, 302, 303, 307, 308)
  private val SENSITIVE_HEADERS = setOf("authorization", "proxy-authorization", "cookie")

  fun openConnection(
    url: String,
    headers: Map<String, String>,
    resumeOffset: Long,
    maxRedirects: Int?,
    connectTimeoutMs: Int,
    readTimeoutMs: Int,
    downloadId: String,
    checkCancelled: () -> Unit = {},
  ): HttpURLConnection {
    val effectiveMaxRedirects = maxRedirects ?: DEFAULT_MAX_REDIRECTS
    var currentUrl = URL(url)
    var currentHeaders: Map<String, String> = LinkedHashMap(headers)
    var redirectsFollowed = 0

    while (true) {
      checkCancelled()
      val connection =
        (currentUrl.openConnection() as HttpURLConnection).apply {
          requestMethod = "GET"
          instanceFollowRedirects = false
          connectTimeout = connectTimeoutMs
          readTimeout = readTimeoutMs
          doInput = true
          for ((key, value) in currentHeaders) {
            setRequestProperty(key, value)
          }
          if (resumeOffset > 0L) {
            setRequestProperty("Range", "bytes=$resumeOffset-")
          }
        }

      try {
        connection.connect()
        val statusCode = connection.responseCode
        if (statusCode !in REDIRECT_STATUS_CODES) {
          return connection
        }

        val location = connection.getHeaderField("Location")?.trim()
        connection.disconnect()

        if (location.isNullOrEmpty()) {
          throw RedirectResolutionException(
            statusCode = statusCode,
            message = "HTTP $statusCode redirect missing Location header for download $downloadId",
          )
        }

        redirectsFollowed += 1
        if (redirectsFollowed > effectiveMaxRedirects) {
          throw RedirectLimitExceededException(
            maxRedirects = effectiveMaxRedirects,
            statusCode = statusCode,
            message = "Exceeded maximum redirects ($effectiveMaxRedirects) for download $downloadId",
          )
        }

        val nextUrl =
          try {
            URL(currentUrl, location)
          } catch (e: Exception) {
            throw RedirectResolutionException(
              statusCode = statusCode,
              message = "Invalid redirect Location \"$location\" for download $downloadId: ${e.message}",
            )
          }

        val nextScheme = nextUrl.protocol.lowercase()
        if (nextScheme != "http" && nextScheme != "https") {
          throw RedirectResolutionException(
            statusCode = statusCode,
            message = "Unsupported redirect scheme \"$nextScheme\" for download $downloadId",
          )
        }

        if (!isSameOrigin(currentUrl, nextUrl)) {
          currentHeaders = currentHeaders.filterKeys { it.lowercase() !in SENSITIVE_HEADERS }
        }
        currentUrl = nextUrl
      } catch (t: Throwable) {
        connection.disconnect()
        throw t
      }
    }
  }

  private fun isSameOrigin(a: URL, b: URL): Boolean {
    val schemeA = a.protocol.lowercase()
    val schemeB = b.protocol.lowercase()
    if (schemeA != schemeB) return false
    if (!a.host.equals(b.host, ignoreCase = true)) return false
    val portA = if (a.port != -1) a.port else a.defaultPort
    val portB = if (b.port != -1) b.port else b.defaultPort
    return portA == portB
  }
}
