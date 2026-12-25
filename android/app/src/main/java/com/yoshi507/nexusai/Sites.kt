package com.yoshi507.nexusai

import java.net.URI
import java.net.URLEncoder
import java.util.UUID

/** One website in the sidebar. Mirrors the desktop Provider type. */
data class Site(
    val id: String,
    val name: String,
    val url: String,
    /** "auto" (use the global default), "mobile" or "desktop". */
    val uaMode: String = "auto",
    /** Last page visited, restored on the next launch. */
    val lastUrl: String = "",
)

/**
 * The included websites, exactly as in the desktop app
 * (src/main/providers.ts). Keep the two lists in step.
 */
val DEFAULT_SITES: List<Site> = listOf(
    Site("chatgpt", "ChatGPT", "https://chatgpt.com"),
    Site("grok", "Grok", "https://grok.com"),
    Site("gemini", "Google Gemini", "https://gemini.google.com"),
    Site("claude", "Claude", "https://claude.ai"),
    Site("perplexity", "Perplexity", "https://www.perplexity.ai"),
    Site("copilot", "Microsoft Copilot", "https://copilot.microsoft.com"),
)

const val DESKTOP_USER_AGENT =
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) " +
        "Chrome/131.0.0.0 Safari/537.36"

/** Same rule as the desktop app: HTTPS only, no embedded credentials. */
fun isValidSiteUrl(value: String): Boolean {
    return try {
        val uri = URI(value.trim())
        uri.scheme == "https" && !uri.host.isNullOrBlank() && uri.userInfo == null
    } catch (e: Exception) {
        false
    }
}

/**
 * Normalises what the user typed in the add/edit dialog: adds https:// when
 * no scheme was given. Returns null when it still is not a valid HTTPS site.
 */
fun normalizeSiteUrl(input: String): String? {
    var value = input.trim()
    if (value.isEmpty()) return null
    if (!value.contains("://")) value = "https://$value"
    if (!isValidSiteUrl(value)) return null
    val uri = URI(value)
    val path = if (uri.path.isNullOrEmpty()) "" else uri.path
    val query = if (uri.query.isNullOrEmpty()) "" else "?${uri.query}"
    val port = if (uri.port > 0) ":${uri.port}" else ""
    return "https://${uri.host.lowercase()}$port$path$query"
}

fun validateSiteName(name: String): String? {
    val trimmed = name.trim()
    return if (trimmed.isEmpty() || trimmed.length > 50) {
        "Name must be between 1 and 50 characters."
    } else {
        null
    }
}

fun newSiteId(): String = UUID.randomUUID().toString()

fun hostOf(url: String): String = try {
    URI(url).host ?: url
} catch (e: Exception) {
    url
}

fun originOf(url: String): String = try {
    val uri = URI(url)
    "${uri.scheme}://${uri.host}"
} catch (e: Exception) {
    url
}

/** True when the site should use the desktop user agent. */
fun useDesktopUa(siteUaMode: String, globalUaMode: String): Boolean = when (siteUaMode) {
    "desktop" -> true
    "mobile" -> false
    else -> globalUaMode == "desktop"
}

/**
 * What to do with a navigation: load it in the WebView, hand it to another
 * app (mailto:, tel:, intent:, …), or block it.
 */
enum class NavigationAction { LOAD, EXTERNAL, BLOCK }

fun navigationAction(url: String): NavigationAction {
    val scheme = url.substringBefore(':', "").lowercase()
    return when (scheme) {
        "https", "http" -> NavigationAction.LOAD
        "about", "data", "blob", "javascript" -> NavigationAction.LOAD
        "mailto", "tel", "sms", "smsto", "geo", "market", "intent",
        "whatsapp", "tg", "spotify", "bitcoin" -> NavigationAction.EXTERNAL
        "" -> NavigationAction.BLOCK
        else -> NavigationAction.EXTERNAL
    }
}

/**
 * Address-bar input: a full URL loads as-is, a bare domain gets https://,
 * anything else becomes a web search (like the desktop address bar).
 */
fun addressBarTarget(input: String): String {
    val value = input.trim()
    if (value.isEmpty()) return value
    if (value.startsWith("https://") || value.startsWith("http://")) return value
    val looksLikeDomain = !value.contains(' ') && value.contains('.') &&
        value.substringAfterLast('.').length >= 2
    if (looksLikeDomain) return "https://$value"
    return "https://duckduckgo.com/?q=" + URLEncoder.encode(value, "UTF-8")
}

/** A safe file name for a download when the server gives none. */
fun fallbackDownloadName(url: String, mimeType: String?): String {
    val fromUrl = try {
        URI(url).path?.substringAfterLast('/')?.takeIf { it.isNotBlank() }
    } catch (e: Exception) {
        null
    }
    val base = (fromUrl ?: "nexus-download").replace(Regex("[\\\\/:*?\"<>|]"), "_")
    if (base.contains('.')) return base
    val ext = when (mimeType?.substringBefore(';')?.trim()) {
        "application/pdf" -> "pdf"
        "image/png" -> "png"
        "image/jpeg" -> "jpg"
        "text/plain" -> "txt"
        "application/zip" -> "zip"
        else -> null
    }
    return if (ext != null) "$base.$ext" else base
}

val ACCENTS: List<Pair<String, Long>> = listOf(
    "Indigo" to 0xFF5A48D8,
    "Violet" to 0xFF8B5CF6,
    "Blue" to 0xFF2563EB,
    "Teal" to 0xFF0D9488,
    "Pink" to 0xFFDB2777,
    "Orange" to 0xFFEA580C,
)
