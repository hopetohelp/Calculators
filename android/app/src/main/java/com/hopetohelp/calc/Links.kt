package com.hopetohelp.calc

import java.net.URI

/** Which addresses the app may open, and which page it holds. Kept apart from Android so it can be tested. */
internal object Links {
    const val SITE_HOST = "calc.hopetohelp.net"
    const val APP_HOST = "appassets.androidplatform.net"
    const val APP_URL = "https://$APP_HOST/assets/index.html#calc"
    const val INSTALL_URL = "https://$SITE_HOST/install"
    const val CATALOG_URL = "https://$SITE_HOST/api/android/latest"
    private const val MAIL = "mailto:hopetohelp.il@gmail.com"

    /** The held page itself, with any section after #. */
    fun isAppPage(url: String): Boolean {
        val uri = parse(url) ?: return false
        return uri.scheme == "https" && uri.host == APP_HOST && uri.rawPath == "/assets/index.html" && uri.rawQuery == null
    }

    /** Opened outside the app, only after a tap: the site itself and its one contact address. */
    fun isExternalAllowed(url: String): Boolean {
        if (url == MAIL) return true
        val uri = parse(url) ?: return false
        return uri.scheme == "https" && uri.host == SITE_HOST && uri.port == -1 && uri.rawUserInfo == null
    }

    private fun parse(url: String): URI? = try { URI(url) } catch (_: Exception) { null }
}
