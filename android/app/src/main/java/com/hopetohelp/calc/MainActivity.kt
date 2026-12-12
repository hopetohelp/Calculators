package com.hopetohelp.calc

import android.annotation.SuppressLint
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.ViewGroup
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.net.toUri
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.lifecycle.lifecycleScope
import androidx.webkit.WebViewAssetLoader
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Holds the site's page (calculator and market data) and checks calc.hopetohelp.net for a newer version. */
class MainActivity : ComponentActivity() {
    private lateinit var page: WebView

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        val assets = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()
        page = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.setSupportMultipleWindows(false)
            if (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0) WebView.setWebContentsDebuggingEnabled(true)

            webViewClient = object : WebViewClient() {
                // Only the packaged page is served. Everything else (the site's online services) gets 404,
                // and the page falls back to what works on the device.
                override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                    assets.shouldInterceptRequest(request.url)
                        ?: WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", emptyMap(), ByteArray(0).inputStream())

                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    val url = request.url.toString()
                    if (Links.isAppPage(url)) return false
                    if (request.isForMainFrame && request.hasGesture()) openOutside(request.url)
                    return true
                }
            }
        }
        setContentView(page)
        ViewCompat.setOnApplyWindowInsetsListener(page) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val keyboard = insets.getInsets(WindowInsetsCompat.Type.ime())
            view.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, keyboard.bottom))
            WindowInsetsCompat.CONSUMED
        }
        if (savedInstanceState == null || page.restoreState(savedInstanceState) == null) page.loadUrl(Links.APP_URL)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (page.canGoBack()) page.goBack() else finish()
            }
        })
        if (savedInstanceState == null) checkForUpdate()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        page.saveState(outState)
        super.onSaveInstanceState(outState)
    }

    override fun onDestroy() {
        (page.parent as? ViewGroup)?.removeView(page)
        page.destroy()
        super.onDestroy()
    }

    private fun openOutside(uri: Uri): Boolean {
        if (!Links.isExternalAllowed(uri.toString())) return false
        return try {
            startActivity(Intent(Intent.ACTION_VIEW, uri)); true
        } catch (_: ActivityNotFoundException) { false }
    }

    /** At most once a day: if the site offers a newer version that runs here, offer the download page. */
    private fun checkForUpdate() {
        val prefs = getSharedPreferences("updates", Context.MODE_PRIVATE)
        val now = System.currentTimeMillis()
        if (now - prefs.getLong("checked", 0) < 24 * 60 * 60 * 1000L) return
        lifecycleScope.launch {
            val release = withContext(Dispatchers.IO) { Release.latest() } ?: return@launch
            prefs.edit().putLong("checked", now).apply()
            if (isFinishing || isDestroyed) return@launch
            if (release.versionCode <= BuildConfig.VERSION_CODE || release.minSdk > Build.VERSION.SDK_INT) return@launch
            AlertDialog.Builder(this@MainActivity)
                .setTitle(R.string.update_title)
                .setMessage(getString(R.string.update_text, release.versionName, BuildConfig.VERSION_NAME))
                .setPositiveButton(R.string.update_open) { _, _ -> openOutside(Links.INSTALL_URL.toUri()) }
                .setNegativeButton(R.string.update_later, null)
                .show()
        }
    }
}
