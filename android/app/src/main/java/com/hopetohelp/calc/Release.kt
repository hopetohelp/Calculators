package com.hopetohelp.calc

import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import javax.net.ssl.HttpsURLConnection
import org.json.JSONException
import org.json.JSONObject

/** The newest Android version that calc.hopetohelp.net offers. */
internal data class Release(val versionCode: Int, val versionName: String, val minSdk: Int) {
    companion object {
        private const val MAX_BYTES = 4096
        private val versionPattern = Regex("[0-9]+\\.[0-9]+\\.[0-9]+")

        fun parse(text: String): Release? = try {
            val json = JSONObject(text)
            Release(json.getInt("versionCode"), json.getString("versionName"), json.getInt("minSdk"))
                .takeIf { it.versionCode > 0 && versionPattern.matches(it.versionName) && it.minSdk > 0 }
        } catch (_: JSONException) { null }

        fun latest(): Release? {
            val connection = try {
                URL(Links.CATALOG_URL).openConnection() as HttpsURLConnection
            } catch (_: IOException) { return null }
            try {
                connection.connectTimeout = 5000
                connection.readTimeout = 5000
                connection.instanceFollowRedirects = false
                connection.useCaches = false
                connection.setRequestProperty("Accept", "application/json")
                if (connection.responseCode != HttpURLConnection.HTTP_OK) return null
                val body = connection.inputStream.use { input ->
                    val out = ByteArrayOutputStream()
                    val buffer = ByteArray(1024)
                    while (true) {
                        val n = input.read(buffer)
                        if (n == -1) break
                        if (out.size() + n > MAX_BYTES) return null
                        out.write(buffer, 0, n)
                    }
                    out.toString("UTF-8")
                }
                return parse(body)
            } catch (_: IOException) {
                return null
            } finally {
                connection.disconnect()
            }
        }
    }
}
