package com.yoshi507.nexusai

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject

/** Everything Nexus AI remembers between launches, in one preferences file. */
class Store(context: Context) {
    private val prefs: SharedPreferences =
        context.getSharedPreferences("nexus_ai", Context.MODE_PRIVATE)

    fun loadSites(): List<Site> {
        val raw = prefs.getString("sites", null) ?: return DEFAULT_SITES
        return try {
            val arr = JSONArray(raw)
            val sites = mutableListOf<Site>()
            for (i in 0 until arr.length()) {
                val o = arr.getJSONObject(i)
                val site = Site(
                    id = o.optString("id"),
                    name = o.optString("name"),
                    url = o.optString("url"),
                    uaMode = o.optString("uaMode", "auto"),
                    lastUrl = o.optString("lastUrl", ""),
                )
                if (site.id.isNotBlank() && site.name.isNotBlank() && isValidSiteUrl(site.url)) {
                    sites.add(site)
                }
            }
            if (sites.isEmpty()) DEFAULT_SITES else sites
        } catch (e: Exception) {
            DEFAULT_SITES
        }
    }

    fun saveSites(sites: List<Site>) {
        val arr = JSONArray()
        for (s in sites) {
            arr.put(
                JSONObject()
                    .put("id", s.id).put("name", s.name).put("url", s.url)
                    .put("uaMode", s.uaMode).put("lastUrl", s.lastUrl)
            )
        }
        prefs.edit().putString("sites", arr.toString()).apply()
    }

    var selectedSiteId: String
        get() = prefs.getString("selectedSiteId", DEFAULT_SITES[0].id) ?: DEFAULT_SITES[0].id
        set(value) = prefs.edit().putString("selectedSiteId", value).apply()

    /** "system", "light" or "dark" — same choices as the desktop app. */
    var theme: String
        get() = prefs.getString("theme", "system") ?: "system"
        set(value) = prefs.edit().putString("theme", value).apply()

    var accent: String
        get() = prefs.getString("accent", "Indigo") ?: "Indigo"
        set(value) = prefs.edit().putString("accent", value).apply()

    /** Global default website view: "mobile" or "desktop". */
    var globalUaMode: String
        get() = prefs.getString("globalUaMode", "mobile") ?: "mobile"
        set(value) = prefs.edit().putString("globalUaMode", value).apply()

    /** Origins the user said "always allow" to for camera/microphone. */
    fun rememberedMediaOrigins(): Set<String> =
        prefs.getStringSet("mediaOrigins", emptySet()) ?: emptySet()

    fun rememberMediaOrigin(origin: String) {
        prefs.edit()
            .putStringSet("mediaOrigins", rememberedMediaOrigins() + origin)
            .apply()
    }

    fun clearRememberedMediaOrigins() {
        prefs.edit().remove("mediaOrigins").apply()
    }
}
