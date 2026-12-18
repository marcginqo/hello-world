package app.nextrace.data

import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

class HttpStatusException(val code: Int) : IOException("The server answered $code.")

object Http {
    /** Wikimedia asks every client to say who it is; it blocks generic user agents. */
    private const val USER_AGENT = "NextRace/1.3 (unofficial F1 widget app for Android)"

    /** The body of [url], or null when the server says it has nothing there (404). */
    fun text(url: String, accept: String = "application/json"): String? =
        bytes(url, accept)?.toString(Charsets.UTF_8)

    fun bytes(url: String, accept: String = "*/*"): ByteArray? {
        val c = URL(url).openConnection() as HttpURLConnection
        c.connectTimeout = 15_000
        c.readTimeout = 15_000
        c.setRequestProperty("Accept", accept)
        c.setRequestProperty("User-Agent", USER_AGENT)
        try {
            val code = c.responseCode
            if (code == 404) return null
            if (code !in 200..299) throw HttpStatusException(code)
            return c.inputStream.use { it.readBytes() }
        } finally {
            c.disconnect()
        }
    }
}
