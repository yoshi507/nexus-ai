package com.yoshi507.nexusai

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SitesTest {

    @Test
    fun defaultSitesMatchDesktopProviders() {
        // Exactly src/main/providers.ts in the desktop app.
        assertEquals(
            listOf(
                "chatgpt" to "https://chatgpt.com",
                "grok" to "https://grok.com",
                "gemini" to "https://gemini.google.com",
                "claude" to "https://claude.ai",
                "perplexity" to "https://www.perplexity.ai",
                "copilot" to "https://copilot.microsoft.com",
            ),
            DEFAULT_SITES.map { it.id to it.url },
        )
        assertEquals(
            listOf("ChatGPT", "Grok", "Google Gemini", "Claude", "Perplexity", "Microsoft Copilot"),
            DEFAULT_SITES.map { it.name },
        )
    }

    @Test
    fun siteUrlsMustBeHttpsWithoutCredentials() {
        assertTrue(isValidSiteUrl("https://example.com"))
        assertTrue(isValidSiteUrl("https://example.com/path?q=1"))
        assertFalse(isValidSiteUrl("http://example.com"))
        assertFalse(isValidSiteUrl("https://user:pass@example.com"))
        assertFalse(isValidSiteUrl("not a url"))
        assertFalse(isValidSiteUrl(""))
    }

    @Test
    fun normalizeAddsHttpsAndRejectsBadInput() {
        assertEquals("https://example.com", normalizeSiteUrl("example.com"))
        assertEquals("https://example.com/chat", normalizeSiteUrl(" https://EXAMPLE.com/chat "))
        assertNull(normalizeSiteUrl("http://example.com"))
        assertNull(normalizeSiteUrl(""))
        assertNull(normalizeSiteUrl("https://"))
    }

    @Test
    fun nameValidationMatchesDesktop() {
        assertNull(validateSiteName("Claude"))
        assertTrue(validateSiteName("") != null)
        assertTrue(validateSiteName("x".repeat(51)) != null)
    }

    @Test
    fun desktopUaResolution() {
        assertTrue(useDesktopUa("desktop", "mobile"))
        assertFalse(useDesktopUa("mobile", "desktop"))
        assertTrue(useDesktopUa("auto", "desktop"))
        assertFalse(useDesktopUa("auto", "mobile"))
    }

    @Test
    fun navigationRouting() {
        assertEquals(NavigationAction.LOAD, navigationAction("https://chatgpt.com"))
        assertEquals(NavigationAction.LOAD, navigationAction("http://example.com"))
        assertEquals(NavigationAction.EXTERNAL, navigationAction("mailto:a@b.c"))
        assertEquals(NavigationAction.EXTERNAL, navigationAction("tel:+441234"))
        assertEquals(NavigationAction.EXTERNAL, navigationAction("intent://scan#Intent;end"))
        assertEquals(NavigationAction.BLOCK, navigationAction("nonsense"))
    }

    @Test
    fun addressBarTargets() {
        assertEquals("https://example.com/x", addressBarTarget("https://example.com/x"))
        assertEquals("https://example.com", addressBarTarget("example.com"))
        assertTrue(addressBarTarget("hello world").startsWith("https://duckduckgo.com/?q="))
    }

    @Test
    fun downloadNames() {
        assertEquals("report.pdf", fallbackDownloadName("https://x.test/files/report.pdf", null))
        assertEquals("file.pdf", fallbackDownloadName("https://x.test/file", "application/pdf"))
        assertEquals("nexus-download", fallbackDownloadName("https://x.test/", null))
    }

    @Test
    fun hostAndOrigin() {
        assertEquals("claude.ai", hostOf("https://claude.ai/chat"))
        assertEquals("https://claude.ai", originOf("https://claude.ai/chat"))
    }
}
