package com.yoshi507.nexusai

import android.Manifest
import android.app.Activity
import android.app.Application
import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.Uri
import android.net.http.SslError
import android.os.Bundle
import android.os.Environment
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.JsPromptResult
import android.webkit.JsResult
import android.webkit.PermissionRequest
import android.webkit.SslErrorHandler
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.ArrowForward
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Menu
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.OpenInBrowser
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DrawerValue
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalDrawerSheet
import androidx.compose.material3.ModalNavigationDrawer
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.material3.rememberDrawerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.content.ContextCompat
import kotlinx.coroutines.launch

class NexusApp : Application() {
    override fun onCreate() {
        super.onCreate()
        // Persistent cookies: sign-ins survive closing the app, like the
        // desktop app's persistent sessions.
        CookieManager.getInstance().setAcceptCookie(true)
    }
}

private sealed interface AppDialog {
    data object AddSite : AppDialog
    data class EditSite(val site: Site) : AppDialog
    data class RemoveSite(val site: Site) : AppDialog
    data object Address : AppDialog
    data class Js(val kind: String, val url: String, val message: String, val defaultValue: String) : AppDialog
    data class Ssl(val url: String, val problem: String) : AppDialog
    data class Media(val origin: String, val wantsCamera: Boolean, val wantsMic: Boolean) : AppDialog
    data class Clear(val kind: String) : AppDialog
}

class MainActivity : ComponentActivity() {

    private lateinit var store: Store
    private val webViews = mutableMapOf<String, WebView>()

    // Compose-observed state.
    private val sites = mutableStateListOf<Site>()
    private var selectedId by mutableStateOf("")
    private var theme by mutableStateOf("system")
    private var accent by mutableStateOf("Indigo")
    private var globalUaMode by mutableStateOf("mobile")
    private var showSettings by mutableStateOf(false)
    private var dialog by mutableStateOf<AppDialog?>(null)
    private var popupWebView by mutableStateOf<WebView?>(null)

    // Current page state (selected site only).
    private var pageTitle by mutableStateOf("")
    private var pageUrl by mutableStateOf("")
    private var loadProgress by mutableStateOf(0)
    private var loading by mutableStateOf(false)
    private var canGoBack by mutableStateOf(false)
    private var canGoForward by mutableStateOf(false)
    private var loadError by mutableStateOf<String?>(null)

    // Pending web callbacks.
    private var fileChooserCallback: ValueCallback<Array<Uri>>? = null
    private var jsResult: JsResult? = null
    private var sslHandler: SslErrorHandler? = null
    private var mediaRequest: PermissionRequest? = null
    private var mediaResources: Array<String> = emptyArray()

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callback = fileChooserCallback
        fileChooserCallback = null
        if (callback != null) {
            val uris = if (result.resultCode == Activity.RESULT_OK) {
                WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data)
            } else {
                null
            }
            callback.onReceiveValue(uris)
        }
    }

    private val mediaPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { grants ->
        val request = mediaRequest
        mediaRequest = null
        if (request != null) {
            if (grants.values.all { it }) {
                request.grant(mediaResources)
            } else {
                request.deny()
                toast("Camera/microphone permission denied, so the site cannot use it.")
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store = Store(this)
        sites.addAll(store.loadSites())
        selectedId = store.selectedSiteId.takeIf { id -> sites.any { it.id == id } }
            ?: sites.first().id
        theme = store.theme
        accent = store.accent
        globalUaMode = store.globalUaMode
        setContent { NexusTheme { App() } }
    }

    override fun onPause() {
        super.onPause()
        CookieManager.getInstance().flush()
        webViews.values.forEach { it.onPause() }
    }

    override fun onResume() {
        super.onResume()
        webViews.values.forEach { it.onResume() }
    }

    override fun onDestroy() {
        CookieManager.getInstance().flush()
        webViews.values.forEach { it.destroy() }
        webViews.clear()
        super.onDestroy()
    }

    private fun toast(message: String) =
        Toast.makeText(this, message, Toast.LENGTH_LONG).show()

    private fun selectedSite(): Site = sites.firstOrNull { it.id == selectedId } ?: sites.first()

    private fun persistSites() = store.saveSites(sites.toList())

    private fun updateSite(site: Site) {
        val index = sites.indexOfFirst { it.id == site.id }
        if (index >= 0) {
            sites[index] = site
            persistSites()
        }
    }

    private fun mobileUserAgent(): String =
        WebSettings.getDefaultUserAgent(this).replace("; wv", "")

    private fun applyUserAgent(webView: WebView, site: Site) {
        webView.settings.userAgentString =
            if (useDesktopUa(site.uaMode, globalUaMode)) DESKTOP_USER_AGENT else mobileUserAgent()
    }

    private fun webViewFor(site: Site): WebView {
        webViews[site.id]?.let { return it }
        val webView = WebView(this)
        configureWebView(webView, site.id)
        applyUserAgent(webView, site)
        webViews[site.id] = webView
        val start = site.lastUrl.takeIf { it.startsWith("https://") } ?: site.url
        webView.loadUrl(start)
        return webView
    }

    private fun configureWebView(webView: WebView, siteId: String) {
        with(webView.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            cacheMode = WebSettings.LOAD_DEFAULT
            loadsImagesAutomatically = true
            mediaPlaybackRequiresUserGesture = false
            setSupportMultipleWindows(true)
            javaScriptCanOpenWindowsAutomatically = true
            builtInZoomControls = true
            displayZoomControls = false
            useWideViewPort = true
            loadWithOverviewMode = true
            allowFileAccess = false
            allowContentAccess = true
        }
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true)
        webView.webViewClient = NexusWebViewClient(siteId)
        webView.webChromeClient = NexusChromeClient(siteId)
        webView.setDownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            startDownload(url, userAgent, contentDisposition, mimeType)
        }
    }

    private inner class NexusWebViewClient(private val siteId: String) : WebViewClient() {
        override fun shouldOverrideUrlLoading(
            view: WebView,
            request: WebResourceRequest,
        ): Boolean {
            val url = request.url.toString()
            return when (navigationAction(url)) {
                NavigationAction.LOAD -> false
                NavigationAction.EXTERNAL -> {
                    openExternal(url)
                    true
                }
                NavigationAction.BLOCK -> true
            }
        }

        override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
            if (siteId == selectedId) {
                loading = true
                loadError = null
                pageUrl = url
                refreshNavState(view)
            }
        }

        override fun onPageFinished(view: WebView, url: String) {
            CookieManager.getInstance().flush()
            // Remember where each site was, so it reopens there.
            sites.firstOrNull { it.id == siteId }?.let { site ->
                if (url.startsWith("https://") && site.lastUrl != url) {
                    updateSite(site.copy(lastUrl = url))
                }
            }
            if (siteId == selectedId) {
                loading = false
                pageUrl = url
                view.title?.let { pageTitle = it }
                refreshNavState(view)
            }
        }

        override fun onReceivedError(
            view: WebView,
            request: WebResourceRequest,
            error: WebResourceError,
        ) {
            if (request.isForMainFrame && siteId == selectedId) {
                loading = false
                loadError = "Could not load ${request.url.host ?: "the page"}: " +
                    "${error.description} (error ${error.errorCode}). " +
                    "Check your connection, then retry."
            }
        }

        override fun onReceivedSslError(
            view: WebView,
            handler: SslErrorHandler,
            error: SslError,
        ) {
            // Never silently bypass a bad certificate: ask, honestly.
            val problem = when (error.primaryError) {
                SslError.SSL_EXPIRED -> "its certificate has expired"
                SslError.SSL_NOTYETVALID -> "its certificate is not valid yet"
                SslError.SSL_IDMISMATCH -> "its certificate is for a different site"
                SslError.SSL_UNTRUSTED -> "its certificate is not trusted"
                SslError.SSL_DATE_INVALID -> "its certificate date is invalid"
                else -> "there is a problem with its certificate"
            }
            sslHandler?.cancel()
            sslHandler = handler
            dialog = AppDialog.Ssl(error.url ?: view.url ?: "", problem)
        }
    }

    private inner class NexusChromeClient(private val siteId: String) : WebChromeClient() {
        override fun onProgressChanged(view: WebView, newProgress: Int) {
            if (siteId == selectedId) {
                loadProgress = newProgress
                loading = newProgress < 100
                refreshNavState(view)
            }
        }

        override fun onReceivedTitle(view: WebView, title: String?) {
            if (siteId == selectedId && !title.isNullOrBlank()) pageTitle = title
        }

        override fun onShowFileChooser(
            webView: WebView,
            filePathCallback: ValueCallback<Array<Uri>>,
            fileChooserParams: FileChooserParams,
        ): Boolean {
            fileChooserCallback?.onReceiveValue(null)
            fileChooserCallback = filePathCallback
            return try {
                fileChooserLauncher.launch(fileChooserParams.createIntent())
                true
            } catch (e: ActivityNotFoundException) {
                fileChooserCallback = null
                toast("No file picker app found on this device.")
                false
            }
        }

        override fun onPermissionRequest(request: PermissionRequest) {
            val wanted = request.resources.filter {
                it == PermissionRequest.RESOURCE_VIDEO_CAPTURE ||
                    it == PermissionRequest.RESOURCE_AUDIO_CAPTURE
            }.toTypedArray()
            if (wanted.isEmpty()) {
                request.deny()
                return
            }
            val origin = originOf(request.origin?.toString() ?: "")
            mediaRequest?.deny()
            mediaRequest = request
            mediaResources = wanted
            if (origin in store.rememberedMediaOrigins()) {
                grantMediaWithRuntimePermissions()
            } else {
                dialog = AppDialog.Media(
                    origin = origin,
                    wantsCamera = PermissionRequest.RESOURCE_VIDEO_CAPTURE in wanted,
                    wantsMic = PermissionRequest.RESOURCE_AUDIO_CAPTURE in wanted,
                )
            }
        }

        override fun onPermissionRequestCanceled(request: PermissionRequest) {
            if (mediaRequest === request) mediaRequest = null
        }

        override fun onJsAlert(
            view: WebView, url: String, message: String, result: JsResult,
        ): Boolean {
            jsResult?.cancel()
            jsResult = result
            dialog = AppDialog.Js("alert", url, message, "")
            return true
        }

        override fun onJsConfirm(
            view: WebView, url: String, message: String, result: JsResult,
        ): Boolean {
            jsResult?.cancel()
            jsResult = result
            dialog = AppDialog.Js("confirm", url, message, "")
            return true
        }

        override fun onJsPrompt(
            view: WebView, url: String, message: String,
            defaultValue: String?, result: JsPromptResult,
        ): Boolean {
            jsResult?.cancel()
            jsResult = result
            dialog = AppDialog.Js("prompt", url, message, defaultValue ?: "")
            return true
        }

        override fun onCreateWindow(
            view: WebView, isDialog: Boolean, isUserGesture: Boolean, resultMsg: android.os.Message,
        ): Boolean {
            // Sign-in popups (OAuth etc.) open in a sheet over the site,
            // sharing the same cookies, instead of being lost.
            val popup = WebView(this@MainActivity)
            configureWebView(popup, siteId)
            sites.firstOrNull { it.id == siteId }?.let { applyUserAgent(popup, it) }
            popup.webChromeClient = object : WebChromeClient() {
                override fun onCloseWindow(window: WebView) {
                    closePopup()
                }

                override fun onPermissionRequest(request: PermissionRequest) {
                    NexusChromeClient(siteId).onPermissionRequest(request)
                }

                override fun onShowFileChooser(
                    webView: WebView,
                    filePathCallback: ValueCallback<Array<Uri>>,
                    fileChooserParams: FileChooserParams,
                ): Boolean = NexusChromeClient(siteId)
                    .onShowFileChooser(webView, filePathCallback, fileChooserParams)
            }
            popupWebView = popup
            val transport = resultMsg.obj as WebView.WebViewTransport
            transport.webView = popup
            resultMsg.sendToTarget()
            return true
        }
    }

    private fun closePopup() {
        popupWebView?.let { popup ->
            (popup.parent as? ViewGroup)?.removeView(popup)
            popup.destroy()
        }
        popupWebView = null
        CookieManager.getInstance().flush()
        webViews[selectedId]?.reload()
    }

    private fun refreshNavState(view: WebView) {
        canGoBack = view.canGoBack()
        canGoForward = view.canGoForward()
        view.url?.let { pageUrl = it }
    }

    private fun grantMediaWithRuntimePermissions() {
        val needed = mutableListOf<String>()
        if (PermissionRequest.RESOURCE_VIDEO_CAPTURE in mediaResources) {
            needed.add(Manifest.permission.CAMERA)
        }
        if (PermissionRequest.RESOURCE_AUDIO_CAPTURE in mediaResources) {
            needed.add(Manifest.permission.RECORD_AUDIO)
        }
        val missing = needed.filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isEmpty()) {
            mediaRequest?.grant(mediaResources)
            mediaRequest = null
        } else {
            mediaPermissionLauncher.launch(missing.toTypedArray())
        }
    }

    private fun openExternal(url: String) {
        try {
            val intent = if (url.startsWith("intent://")) {
                Intent.parseUri(url, Intent.URI_INTENT_SCHEME).apply {
                    addCategory(Intent.CATEGORY_BROWSABLE)
                    component = null
                    selector = null
                }
            } else {
                Intent(Intent.ACTION_VIEW, Uri.parse(url))
            }
            startActivity(intent)
        } catch (e: Exception) {
            // intent:// links often carry a web fallback.
            val fallback = try {
                Intent.parseUri(url, Intent.URI_INTENT_SCHEME)
                    .getStringExtra("browser_fallback_url")
            } catch (e2: Exception) {
                null
            }
            if (fallback != null) {
                webViews[selectedId]?.loadUrl(fallback)
            } else {
                toast("No app on this device can open that link.")
            }
        }
    }

    private fun openInBrowser(url: String) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
        } catch (e: ActivityNotFoundException) {
            toast("No browser app found on this device.")
        }
    }

    private fun startDownload(
        url: String,
        userAgent: String?,
        contentDisposition: String?,
        mimeType: String?,
    ) {
        if (url.startsWith("blob:") || url.startsWith("data:")) {
            toast(
                "This download is generated inside the page and Android cannot " +
                    "save it from here. Use “Open in browser” and download it there."
            )
            return
        }
        try {
            val fileName = URLUtil.guessFileName(url, contentDisposition, mimeType)
                .takeIf { it.isNotBlank() } ?: fallbackDownloadName(url, mimeType)
            val request = DownloadManager.Request(Uri.parse(url))
                .setTitle(fileName)
                .setDescription("Downloading from ${hostOf(url)}")
                .setNotificationVisibility(
                    DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED
                )
                .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName)
                .setAllowedOverMetered(true)
                .setAllowedOverRoaming(true)
            CookieManager.getInstance().getCookie(url)?.let {
                request.addRequestHeader("Cookie", it)
            }
            if (!userAgent.isNullOrBlank()) request.addRequestHeader("User-Agent", userAgent)
            val manager = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
            manager.enqueue(request)
            toast("Downloading $fileName — see notifications / Downloads.")
        } catch (e: Exception) {
            toast("Could not start the download: ${e.message}")
        }
    }

    private fun selectSite(site: Site) {
        selectedId = site.id
        store.selectedSiteId = site.id
        loadError = null
        val webView = webViewFor(site)
        pageTitle = webView.title ?: site.name
        pageUrl = webView.url ?: site.lastUrl.ifBlank { site.url }
        refreshNavState(webView)
    }

    private fun removeSite(site: Site) {
        webViews.remove(site.id)?.let { webView ->
            (webView.parent as? ViewGroup)?.removeView(webView)
            webView.destroy()
        }
        sites.removeAll { it.id == site.id }
        if (sites.isEmpty()) sites.addAll(DEFAULT_SITES)
        persistSites()
        if (selectedId == site.id) selectSite(sites.first())
        toast("Removed ${site.name}. Its cookies stay until you clear cookies in Settings.")
    }

    private fun clearCookies() {
        CookieManager.getInstance().removeAllCookies {
            CookieManager.getInstance().flush()
            toast("Cookies cleared. Websites will ask you to sign in again.")
        }
    }

    private fun clearCache() {
        webViews.values.forEach { it.clearCache(true) }
        toast("Cache cleared.")
    }

    private fun clearAllBrowsingData() {
        clearCache()
        WebStorage.getInstance().deleteAllData()
        sites.toList().forEach { updateSite(it.copy(lastUrl = "")) }
        CookieManager.getInstance().removeAllCookies {
            CookieManager.getInstance().flush()
            toast("Cookies, cache and site data cleared.")
            webViews[selectedId]?.loadUrl(selectedSite().url)
        }
    }

    // ------------------------------------------------------------------ UI

    @Composable
    private fun NexusTheme(content: @Composable () -> Unit) {
        val dark = when (theme) {
            "dark" -> true
            "light" -> false
            else -> isSystemInDarkTheme()
        }
        val accentColor = Color(
            ACCENTS.firstOrNull { it.first == accent }?.second ?: ACCENTS[0].second
        )
        val scheme = if (dark) {
            darkColorScheme(
                primary = accentColor,
                background = Color(0xFF14121F),
                surface = Color(0xFF1D1A2E),
                surfaceVariant = Color(0xFF292540),
            )
        } else {
            lightColorScheme(
                primary = accentColor,
                background = Color(0xFFF6F5FB),
                surface = Color.White,
                surfaceVariant = Color(0xFFE9E6F7),
            )
        }
        MaterialTheme(colorScheme = scheme, content = content)
    }

    @OptIn(ExperimentalMaterial3Api::class)
    @Composable
    private fun App() {
        val drawerState = rememberDrawerState(DrawerValue.Closed)
        val scope = rememberCoroutineScope()
        val site = selectedSite()

        BackHandler(enabled = popupWebView != null) { closePopup() }
        BackHandler(enabled = popupWebView == null && showSettings) { showSettings = false }
        BackHandler(enabled = popupWebView == null && !showSettings && drawerState.isOpen) {
            scope.launch { drawerState.close() }
        }
        BackHandler(
            enabled = popupWebView == null && !showSettings && drawerState.isClosed && canGoBack
        ) {
            webViews[selectedId]?.goBack()
        }

        if (showSettings) {
            SettingsScreen(onBack = { showSettings = false })
        } else {
            ModalNavigationDrawer(
                drawerState = drawerState,
                drawerContent = {
                    ModalDrawerSheet {
                        DrawerContent(
                            onPick = { picked ->
                                selectSite(picked)
                                scope.launch { drawerState.close() }
                            },
                            onAdd = {
                                scope.launch { drawerState.close() }
                                dialog = AppDialog.AddSite
                            },
                            onSettings = {
                                scope.launch { drawerState.close() }
                                showSettings = true
                            },
                        )
                    }
                },
            ) {
                Scaffold(
                    topBar = {
                        Column {
                            TopAppBar(
                                title = {
                                    Column(
                                        Modifier
                                            .fillMaxWidth()
                                            .clickable { dialog = AppDialog.Address }
                                            .padding(vertical = 2.dp)
                                    ) {
                                        Text(
                                            pageTitle.ifBlank { site.name },
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                            fontSize = 16.sp,
                                            fontWeight = FontWeight.SemiBold,
                                        )
                                        Text(
                                            hostOf(pageUrl.ifBlank { site.url }),
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                            fontSize = 12.sp,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                    }
                                },
                                navigationIcon = {
                                    IconButton(onClick = { scope.launch { drawerState.open() } }) {
                                        Icon(Icons.Filled.Menu, contentDescription = "Websites")
                                    }
                                },
                                actions = {
                                    IconButton(
                                        onClick = { webViews[selectedId]?.goBack() },
                                        enabled = canGoBack,
                                    ) {
                                        Icon(
                                            Icons.AutoMirrored.Filled.ArrowBack,
                                            contentDescription = "Back",
                                        )
                                    }
                                    IconButton(
                                        onClick = { webViews[selectedId]?.goForward() },
                                        enabled = canGoForward,
                                    ) {
                                        Icon(
                                            Icons.AutoMirrored.Filled.ArrowForward,
                                            contentDescription = "Forward",
                                        )
                                    }
                                    IconButton(onClick = {
                                        val webView = webViews[selectedId]
                                        if (loading) webView?.stopLoading() else webView?.reload()
                                    }) {
                                        Icon(
                                            if (loading) Icons.Filled.Close else Icons.Filled.Refresh,
                                            contentDescription = if (loading) "Stop" else "Reload",
                                        )
                                    }
                                    PageMenu(site)
                                },
                            )
                            if (loading) {
                                LinearProgressIndicator(
                                    progress = { (loadProgress.coerceIn(0, 100)) / 100f },
                                    modifier = Modifier.fillMaxWidth(),
                                )
                            }
                        }
                    },
                ) { padding ->
                    Column(Modifier.padding(padding).fillMaxSize()) {
                        loadError?.let { error ->
                            Surface(color = MaterialTheme.colorScheme.errorContainer) {
                                Column(Modifier.fillMaxWidth().padding(12.dp)) {
                                    Text(error, fontSize = 14.sp)
                                    Row {
                                        TextButton(onClick = {
                                            loadError = null
                                            webViews[selectedId]?.reload()
                                        }) { Text("Retry") }
                                        TextButton(onClick = {
                                            openInBrowser(pageUrl.ifBlank { site.url })
                                        }) { Text("Open in browser") }
                                        TextButton(onClick = { loadError = null }) {
                                            Text("Dismiss")
                                        }
                                    }
                                }
                            }
                        }
                        Box(Modifier.fillMaxSize()) {
                            AndroidView(
                                factory = { context -> FrameLayout(context) },
                                update = { container ->
                                    val webView = webViewFor(selectedSite())
                                    if (webView.parent !== container) {
                                        (webView.parent as? ViewGroup)?.removeView(webView)
                                        container.removeAllViews()
                                        container.addView(
                                            webView,
                                            FrameLayout.LayoutParams(
                                                ViewGroup.LayoutParams.MATCH_PARENT,
                                                ViewGroup.LayoutParams.MATCH_PARENT,
                                            ),
                                        )
                                    }
                                },
                                modifier = Modifier.fillMaxSize(),
                            )
                            if (loading && loadProgress in 1..15) {
                                CircularProgressIndicator(
                                    Modifier.align(Alignment.Center).size(36.dp)
                                )
                            }
                        }
                    }
                }
            }
        }

        popupWebView?.let { popup ->
            Dialog(
                onDismissRequest = { closePopup() },
                properties = DialogProperties(usePlatformDefaultWidth = false),
            ) {
                Surface(Modifier.fillMaxSize()) {
                    Column(Modifier.fillMaxSize()) {
                        Row(
                            Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                "Sign-in window",
                                fontWeight = FontWeight.SemiBold,
                                modifier = Modifier.weight(1f),
                            )
                            IconButton(onClick = { closePopup() }) {
                                Icon(Icons.Filled.Close, contentDescription = "Close window")
                            }
                        }
                        AndroidView(
                            factory = { popup },
                            modifier = Modifier.fillMaxSize(),
                        )
                    }
                }
            }
        }

        Dialogs()
    }

    @Composable
    private fun PageMenu(site: Site) {
        var open by remember { mutableStateOf(false) }
        Box {
            IconButton(onClick = { open = true }) {
                Icon(Icons.Filled.MoreVert, contentDescription = "More")
            }
            DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
                DropdownMenuItem(
                    text = { Text("Open in browser") },
                    leadingIcon = { Icon(Icons.Filled.OpenInBrowser, null) },
                    onClick = {
                        open = false
                        openInBrowser(pageUrl.ifBlank { site.url })
                    },
                )
                HorizontalDivider()
                Text(
                    "Website view",
                    fontSize = 12.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp),
                )
                for ((mode, label) in listOf(
                    "auto" to "Auto (global default)",
                    "mobile" to "Mobile site",
                    "desktop" to "Desktop site",
                )) {
                    DropdownMenuItem(
                        text = { Text(label) },
                        leadingIcon = {
                            if (site.uaMode == mode) Icon(Icons.Filled.Check, null)
                            else Spacer(Modifier.size(24.dp))
                        },
                        onClick = {
                            open = false
                            val updated = site.copy(uaMode = mode)
                            updateSite(updated)
                            webViews[site.id]?.let { webView ->
                                applyUserAgent(webView, updated)
                                webView.reload()
                            }
                        },
                    )
                }
                HorizontalDivider()
                DropdownMenuItem(
                    text = { Text("Add website") },
                    leadingIcon = { Icon(Icons.Filled.Add, null) },
                    onClick = { open = false; dialog = AppDialog.AddSite },
                )
                DropdownMenuItem(
                    text = { Text("Edit website") },
                    leadingIcon = { Icon(Icons.Filled.Edit, null) },
                    onClick = { open = false; dialog = AppDialog.EditSite(site) },
                )
                DropdownMenuItem(
                    text = { Text("Settings") },
                    leadingIcon = { Icon(Icons.Filled.Settings, null) },
                    onClick = { open = false; showSettings = true },
                )
            }
        }
    }

    @Composable
    private fun DrawerContent(
        onPick: (Site) -> Unit,
        onAdd: () -> Unit,
        onSettings: () -> Unit,
    ) {
        Column(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(horizontal = 20.dp, vertical = 18.dp)) {
                Text("Nexus AI", fontSize = 24.sp, fontWeight = FontWeight.Bold)
                Text(
                    "Your AI websites in one app · v${BuildConfig.VERSION_NAME}",
                    fontSize = 13.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            HorizontalDivider()
            LazyColumn(Modifier.weight(1f, fill = false)) {
                items(sites.toList(), key = { it.id }) { site ->
                    SiteRow(
                        site = site,
                        selected = site.id == selectedId,
                        onClick = { onPick(site) },
                    )
                }
            }
            HorizontalDivider()
            Row(
                Modifier.fillMaxWidth().clickable { onAdd() }
                    .padding(horizontal = 20.dp, vertical = 16.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(Icons.Filled.Add, contentDescription = null)
                Spacer(Modifier.width(16.dp))
                Text("Add website", fontSize = 16.sp)
            }
            Row(
                Modifier.fillMaxWidth().clickable { onSettings() }
                    .padding(horizontal = 20.dp, vertical = 16.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(Icons.Filled.Settings, contentDescription = null)
                Spacer(Modifier.width(16.dp))
                Text("Settings", fontSize = 16.sp)
            }
            Spacer(Modifier.height(12.dp))
        }
    }

    @Composable
    private fun SiteRow(site: Site, selected: Boolean, onClick: () -> Unit) {
        var menuOpen by remember { mutableStateOf(false) }
        val avatarColors = listOf(
            0xFF5A48D8, 0xFF0D9488, 0xFF2563EB, 0xFFDB2777,
            0xFFEA580C, 0xFF0891B2, 0xFF65A30D, 0xFF9333EA,
        )
        val avatarColor = Color(
            avatarColors[(site.id.hashCode() and Int.MAX_VALUE) % avatarColors.size]
        )
        Row(
            Modifier.fillMaxWidth()
                .background(
                    if (selected) MaterialTheme.colorScheme.surfaceVariant else Color.Transparent
                )
                .clickable { onClick() }
                .padding(horizontal = 16.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                Modifier.size(42.dp).clip(CircleShape).background(avatarColor),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    site.name.trim().take(1).uppercase(),
                    color = Color.White,
                    fontWeight = FontWeight.Bold,
                    fontSize = 18.sp,
                )
            }
            Spacer(Modifier.width(14.dp))
            Column(Modifier.weight(1f)) {
                Text(
                    site.name,
                    fontSize = 16.sp,
                    fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    hostOf(site.url),
                    fontSize = 12.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Box {
                IconButton(onClick = { menuOpen = true }) {
                    Icon(Icons.Filled.MoreVert, contentDescription = "Options for ${site.name}")
                }
                DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                    DropdownMenuItem(
                        text = { Text("Edit") },
                        leadingIcon = { Icon(Icons.Filled.Edit, null) },
                        onClick = { menuOpen = false; dialog = AppDialog.EditSite(site) },
                    )
                    DropdownMenuItem(
                        text = { Text("Open in browser") },
                        leadingIcon = { Icon(Icons.Filled.OpenInBrowser, null) },
                        onClick = { menuOpen = false; openInBrowser(site.url) },
                    )
                    DropdownMenuItem(
                        text = {
                            Text(
                                if (useDesktopUa(site.uaMode, globalUaMode)) {
                                    "Use mobile site"
                                } else {
                                    "Use desktop site"
                                }
                            )
                        },
                        onClick = {
                            menuOpen = false
                            val updated = site.copy(
                                uaMode = if (useDesktopUa(site.uaMode, globalUaMode)) {
                                    "mobile"
                                } else {
                                    "desktop"
                                }
                            )
                            updateSite(updated)
                            webViews[site.id]?.let { webView ->
                                applyUserAgent(webView, updated)
                                webView.reload()
                            }
                        },
                    )
                    DropdownMenuItem(
                        text = { Text("Remove") },
                        leadingIcon = { Icon(Icons.Filled.Delete, null) },
                        onClick = { menuOpen = false; dialog = AppDialog.RemoveSite(site) },
                    )
                }
            }
        }
    }

    @OptIn(ExperimentalMaterial3Api::class)
    @Composable
    private fun SettingsScreen(onBack: () -> Unit) {
        Scaffold(
            topBar = {
                TopAppBar(
                    title = { Text("Settings") },
                    navigationIcon = {
                        IconButton(onClick = onBack) {
                            Icon(
                                Icons.AutoMirrored.Filled.ArrowBack,
                                contentDescription = "Back",
                            )
                        }
                    },
                )
            },
        ) { padding ->
            LazyColumn(Modifier.padding(padding).fillMaxSize()) {
                item { SettingsHeader("Appearance") }
                item {
                    ChoiceRow(
                        label = "Theme",
                        options = listOf("system" to "System", "light" to "Light", "dark" to "Dark"),
                        current = theme,
                    ) { value ->
                        theme = value
                        store.theme = value
                    }
                }
                item {
                    Column(Modifier.padding(horizontal = 20.dp, vertical = 8.dp)) {
                        Text("Accent colour", fontSize = 16.sp)
                        Spacer(Modifier.height(10.dp))
                        Row {
                            for ((name, argb) in ACCENTS) {
                                Box(
                                    Modifier.size(44.dp).clip(CircleShape)
                                        .background(Color(argb))
                                        .clickable {
                                            accent = name
                                            store.accent = name
                                        },
                                    contentAlignment = Alignment.Center,
                                ) {
                                    if (accent == name) {
                                        Icon(
                                            Icons.Filled.Check,
                                            contentDescription = name,
                                            tint = Color.White,
                                        )
                                    }
                                }
                                Spacer(Modifier.width(12.dp))
                            }
                        }
                        Text(
                            accent,
                            fontSize = 13.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(top = 6.dp),
                        )
                    }
                }
                item { SettingsHeader("Websites") }
                item {
                    ChoiceRow(
                        label = "Default website view",
                        options = listOf("mobile" to "Mobile site", "desktop" to "Desktop site"),
                        current = globalUaMode,
                    ) { value ->
                        globalUaMode = value
                        store.globalUaMode = value
                        // Re-apply to sites using the global default.
                        for (site in sites) {
                            if (site.uaMode == "auto") {
                                webViews[site.id]?.let { applyUserAgent(it, site) }
                            }
                        }
                        webViews[selectedId]?.reload()
                    }
                    Text(
                        "Each website can override this from its options menu in the sidebar.",
                        fontSize = 13.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(horizontal = 20.dp),
                    )
                }
                items(sites.toList(), key = { "settings-" + it.id }) { site ->
                    SiteRow(site = site, selected = site.id == selectedId) {
                        selectSite(site)
                        onBack()
                    }
                }
                item {
                    Row(
                        Modifier.fillMaxWidth()
                            .clickable { dialog = AppDialog.AddSite }
                            .padding(horizontal = 20.dp, vertical = 16.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(Icons.Filled.Add, contentDescription = null)
                        Spacer(Modifier.width(16.dp))
                        Text("Add website", fontSize = 16.sp)
                    }
                }
                item { SettingsHeader("Privacy") }
                item {
                    SettingsAction(
                        "Clear cookies",
                        "Signs you out of every website. Sign-ins are stored as " +
                            "cookies, so this is the sign-out-everywhere button.",
                    ) { dialog = AppDialog.Clear("cookies") }
                }
                item {
                    SettingsAction(
                        "Clear cache",
                        "Deletes cached page files. Sign-ins stay.",
                    ) { dialog = AppDialog.Clear("cache") }
                }
                item {
                    SettingsAction(
                        "Clear all browsing data",
                        "Cookies, cache and website storage, and forgets each " +
                            "site's last page.",
                    ) { dialog = AppDialog.Clear("all") }
                }
                item {
                    val remembered = store.rememberedMediaOrigins()
                    SettingsAction(
                        "Camera & microphone permissions",
                        if (remembered.isEmpty()) {
                            "No website has standing camera/microphone permission. " +
                                "Sites ask each time."
                        } else {
                            "Always allowed for: ${remembered.joinToString(", ")}. " +
                                "Tap to forget these."
                        },
                    ) {
                        store.clearRememberedMediaOrigins()
                        toast("Remembered camera/microphone permissions forgotten.")
                    }
                }
                item { SettingsHeader("About") }
                item {
                    Column(Modifier.padding(horizontal = 20.dp, vertical = 8.dp)) {
                        Text(
                            "Nexus AI ${BuildConfig.VERSION_NAME} for Android",
                            fontSize = 16.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                        Spacer(Modifier.height(6.dp))
                        Text(
                            "Your AI websites in one app, with their normal websites " +
                                "and accounts. No API keys, no AI backend, no tracking, " +
                                "no ads. Sign in directly on each website; Nexus AI " +
                                "never sees or stores your passwords.\n\n" +
                                "Honest limit: some providers (Google in particular) " +
                                "sometimes block sign-in inside embedded web views. " +
                                "If a sign-in will not complete here, use “Open in " +
                                "browser” from the options menu for that site — everything " +
                                "else still works in the app.",
                            fontSize = 14.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        Spacer(Modifier.height(10.dp))
                        TextButton(onClick = {
                            openInBrowser("https://github.com/yoshi507/nexus-ai")
                        }) { Text("Project on GitHub") }
                    }
                    Spacer(Modifier.height(32.dp))
                }
            }
        }
    }

    @Composable
    private fun SettingsHeader(text: String) {
        Text(
            text,
            fontSize = 13.sp,
            fontWeight = FontWeight.Bold,
            color = MaterialTheme.colorScheme.primary,
            modifier = Modifier.padding(start = 20.dp, top = 22.dp, bottom = 6.dp),
        )
    }

    @Composable
    private fun ChoiceRow(
        label: String,
        options: List<Pair<String, String>>,
        current: String,
        onPick: (String) -> Unit,
    ) {
        Column(Modifier.padding(horizontal = 20.dp, vertical = 8.dp)) {
            Text(label, fontSize = 16.sp)
            Spacer(Modifier.height(8.dp))
            Row {
                for ((value, text) in options) {
                    val selected = current == value
                    Surface(
                        shape = CircleShape,
                        color = if (selected) {
                            MaterialTheme.colorScheme.primary
                        } else {
                            MaterialTheme.colorScheme.surfaceVariant
                        },
                        modifier = Modifier.clickable { onPick(value) },
                    ) {
                        Text(
                            text,
                            fontSize = 14.sp,
                            color = if (selected) {
                                MaterialTheme.colorScheme.onPrimary
                            } else {
                                MaterialTheme.colorScheme.onSurfaceVariant
                            },
                            modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp),
                        )
                    }
                    Spacer(Modifier.width(10.dp))
                }
            }
        }
    }

    @Composable
    private fun SettingsAction(title: String, subtitle: String, onClick: () -> Unit) {
        Column(
            Modifier.fillMaxWidth().clickable { onClick() }
                .padding(horizontal = 20.dp, vertical = 12.dp)
        ) {
            Text(title, fontSize = 16.sp)
            Text(
                subtitle,
                fontSize = 13.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }

    @Composable
    private fun Dialogs() {
        when (val current = dialog) {
            null -> Unit
            AppDialog.AddSite -> SiteEditorDialog(
                title = "Add website",
                initialName = "",
                initialUrl = "",
                onDismiss = { dialog = null },
            ) { name, url ->
                val site = Site(newSiteId(), name, url)
                sites.add(site)
                persistSites()
                dialog = null
                showSettings = false
                selectSite(site)
            }
            is AppDialog.EditSite -> SiteEditorDialog(
                title = "Edit website",
                initialName = current.site.name,
                initialUrl = current.site.url,
                onDismiss = { dialog = null },
            ) { name, url ->
                val urlChanged = url != current.site.url
                val updated = current.site.copy(
                    name = name,
                    url = url,
                    lastUrl = if (urlChanged) "" else current.site.lastUrl,
                )
                updateSite(updated)
                dialog = null
                if (urlChanged) webViews[updated.id]?.loadUrl(url)
                if (updated.id == selectedId) pageTitle = name
            }
            is AppDialog.RemoveSite -> AlertDialog(
                onDismissRequest = { dialog = null },
                title = { Text("Remove ${current.site.name}?") },
                text = {
                    Text(
                        "The website leaves your sidebar. Android shares one " +
                            "cookie store across the app, so its sign-in cookies " +
                            "stay until you clear cookies in Settings."
                    )
                },
                confirmButton = {
                    Button(onClick = {
                        dialog = null
                        removeSite(current.site)
                    }) { Text("Remove") }
                },
                dismissButton = {
                    TextButton(onClick = { dialog = null }) { Text("Cancel") }
                },
            )
            AppDialog.Address -> AddressDialog()
            is AppDialog.Js -> JsDialog(current)
            is AppDialog.Ssl -> AlertDialog(
                onDismissRequest = {
                    sslHandler?.cancel()
                    sslHandler = null
                    dialog = null
                },
                title = { Text("Certificate problem") },
                text = {
                    Text(
                        "${hostOf(current.url)} could not be verified: " +
                            "${current.problem}. Someone could be impersonating " +
                            "the site. Nexus AI will not load it unless you say so."
                    )
                },
                confirmButton = {
                    Button(onClick = {
                        sslHandler?.proceed()
                        sslHandler = null
                        dialog = null
                    }) { Text("Continue anyway") }
                },
                dismissButton = {
                    TextButton(onClick = {
                        sslHandler?.cancel()
                        sslHandler = null
                        dialog = null
                    }) { Text("Go back (safe)") }
                },
            )
            is AppDialog.Media -> {
                val what = when {
                    current.wantsCamera && current.wantsMic -> "camera and microphone"
                    current.wantsCamera -> "camera"
                    else -> "microphone"
                }
                AlertDialog(
                    onDismissRequest = {
                        mediaRequest?.deny()
                        mediaRequest = null
                        dialog = null
                    },
                    title = { Text("Allow $what?") },
                    text = {
                        Text(
                            "${hostOf(current.origin)} wants to use your $what " +
                                "(for example for voice chat). Android will also " +
                                "ask for the app permission."
                        )
                    },
                    confirmButton = {
                        Button(onClick = {
                            dialog = null
                            grantMediaWithRuntimePermissions()
                        }) { Text("Allow once") }
                    },
                    dismissButton = {
                        Row {
                            TextButton(onClick = {
                                store.rememberMediaOrigin(current.origin)
                                dialog = null
                                grantMediaWithRuntimePermissions()
                            }) { Text("Always for this site") }
                            TextButton(onClick = {
                                mediaRequest?.deny()
                                mediaRequest = null
                                dialog = null
                            }) { Text("Deny") }
                        }
                    },
                )
            }
            is AppDialog.Clear -> {
                val (title, body) = when (current.kind) {
                    "cookies" -> "Clear cookies?" to
                        "Every website will sign you out."
                    "cache" -> "Clear cache?" to
                        "Cached page files are deleted. Sign-ins stay."
                    else -> "Clear all browsing data?" to
                        "Cookies, cache and website storage are deleted and " +
                        "every website signs you out."
                }
                AlertDialog(
                    onDismissRequest = { dialog = null },
                    title = { Text(title) },
                    text = { Text(body) },
                    confirmButton = {
                        Button(onClick = {
                            dialog = null
                            when (current.kind) {
                                "cookies" -> clearCookies()
                                "cache" -> clearCache()
                                else -> clearAllBrowsingData()
                            }
                        }) { Text("Clear") }
                    },
                    dismissButton = {
                        TextButton(onClick = { dialog = null }) { Text("Cancel") }
                    },
                )
            }
        }
    }

    @Composable
    private fun SiteEditorDialog(
        title: String,
        initialName: String,
        initialUrl: String,
        onDismiss: () -> Unit,
        onSave: (name: String, url: String) -> Unit,
    ) {
        var name by remember { mutableStateOf(initialName) }
        var url by remember { mutableStateOf(initialUrl) }
        var error by remember { mutableStateOf<String?>(null) }
        AlertDialog(
            onDismissRequest = onDismiss,
            title = { Text(title) },
            text = {
                Column {
                    OutlinedTextField(
                        value = name,
                        onValueChange = { name = it },
                        label = { Text("Name") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Spacer(Modifier.height(12.dp))
                    OutlinedTextField(
                        value = url,
                        onValueChange = { url = it },
                        label = { Text("Website address (https://…)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    error?.let {
                        Spacer(Modifier.height(8.dp))
                        Text(it, color = MaterialTheme.colorScheme.error, fontSize = 13.sp)
                    }
                }
            },
            confirmButton = {
                Button(onClick = {
                    val nameError = validateSiteName(name)
                    val normalized = normalizeSiteUrl(url)
                    when {
                        nameError != null -> error = nameError
                        normalized == null -> error =
                            "Enter a valid HTTPS website address, like https://example.com"
                        else -> onSave(name.trim(), normalized)
                    }
                }) { Text("Save") }
            },
            dismissButton = {
                TextButton(onClick = onDismiss) { Text("Cancel") }
            },
        )
    }

    @Composable
    private fun AddressDialog() {
        var text by remember { mutableStateOf(pageUrl.ifBlank { selectedSite().url }) }
        AlertDialog(
            onDismissRequest = { dialog = null },
            title = { Text("Address") },
            text = {
                Column {
                    OutlinedTextField(
                        value = text,
                        onValueChange = { text = it },
                        label = { Text("URL or search") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Spacer(Modifier.height(8.dp))
                    TextButton(onClick = {
                        dialog = null
                        openInBrowser(pageUrl.ifBlank { selectedSite().url })
                    }) {
                        Icon(Icons.Filled.OpenInBrowser, contentDescription = null)
                        Spacer(Modifier.width(8.dp))
                        Text("Open current page in browser")
                    }
                }
            },
            confirmButton = {
                Button(onClick = {
                    val target = addressBarTarget(text)
                    dialog = null
                    if (target.isNotBlank()) {
                        loadError = null
                        webViews[selectedId]?.loadUrl(target)
                    }
                }) { Text("Go") }
            },
            dismissButton = {
                TextButton(onClick = { dialog = null }) { Text("Cancel") }
            },
        )
    }

    @Composable
    private fun JsDialog(current: AppDialog.Js) {
        var text by remember { mutableStateOf(current.defaultValue) }
        AlertDialog(
            onDismissRequest = {
                jsResult?.cancel()
                jsResult = null
                dialog = null
            },
            title = { Text(hostOf(current.url)) },
            text = {
                Column {
                    Text(current.message)
                    if (current.kind == "prompt") {
                        Spacer(Modifier.height(12.dp))
                        OutlinedTextField(
                            value = text,
                            onValueChange = { text = it },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                }
            },
            confirmButton = {
                Button(onClick = {
                    val result = jsResult
                    jsResult = null
                    dialog = null
                    if (current.kind == "prompt") {
                        (result as? JsPromptResult)?.confirm(text)
                    } else {
                        result?.confirm()
                    }
                }) { Text("OK") }
            },
            dismissButton = {
                if (current.kind != "alert") {
                    TextButton(onClick = {
                        jsResult?.cancel()
                        jsResult = null
                        dialog = null
                    }) { Text("Cancel") }
                }
            },
        )
    }
}
