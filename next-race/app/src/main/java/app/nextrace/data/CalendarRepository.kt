package app.nextrace.data

import android.content.Context
import app.nextrace.calendar.CalendarParser
import app.nextrace.calendar.Race
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.time.Duration
import java.time.Instant
import java.time.ZoneOffset

/** What the app knows about the calendar, and how fresh it is. */
data class CalendarState(
    val races: List<Race>,
    val updatedAt: Instant?,
    val error: String? = null,
)

/**
 * Fetches this season's and next season's calendars from the free Jolpica F1 API
 * (api.jolpi.ca, the successor of Ergast) and keeps a copy on the phone,
 * so the widget works offline and the API is asked rarely.
 */
object CalendarRepository {
    private const val BASE = "https://api.jolpi.ca/ergast/f1"
    private val MAX_AGE: Duration = Duration.ofHours(12)

    private fun cacheFile(context: Context, season: Int) = File(context.filesDir, "calendar-$season.json")

    private fun seasons(now: Instant): List<Int> {
        val year = now.atZone(ZoneOffset.UTC).year
        return listOf(year, year + 1)
    }

    /** The saved calendar, without touching the network. */
    fun cached(context: Context, now: Instant = Instant.now()): CalendarState {
        var updated: Instant? = null
        val races = seasons(now).flatMap { season ->
            val f = cacheFile(context, season)
            if (!f.exists()) return@flatMap emptyList()
            updated = listOfNotNull(updated, Instant.ofEpochMilli(f.lastModified())).minOrNull()
            runCatching { CalendarParser.parse(f.readText()) }.getOrDefault(emptyList())
        }
        return CalendarState(races, updated)
    }

    /**
     * Downloads both seasons when the saved copy is older than 12 hours (or always with [force]).
     * On failure the saved copy stays in use and [CalendarState.error] says what went wrong.
     */
    suspend fun refresh(context: Context, force: Boolean = false, now: Instant = Instant.now()): CalendarState =
        withContext(Dispatchers.IO) {
            val stale = seasons(now).any { season ->
                val f = cacheFile(context, season)
                !f.exists() || Duration.between(Instant.ofEpochMilli(f.lastModified()), now) > MAX_AGE
            }
            if (!stale && !force) return@withContext cached(context, now)
            try {
                for (season in seasons(now)) {
                    val body = download("$BASE/$season/races.json?limit=100")
                    CalendarParser.parse(body) // only save what parses
                    val f = cacheFile(context, season)
                    f.writeText(body)
                    f.setLastModified(now.toEpochMilli())
                }
                cached(context, now)
            } catch (e: Exception) {
                cached(context, now).copy(error = describe(e))
            }
        }

    private fun download(url: String): String {
        val c = URL(url).openConnection() as HttpURLConnection
        c.connectTimeout = 15_000
        c.readTimeout = 15_000
        c.setRequestProperty("Accept", "application/json")
        try {
            if (c.responseCode == 429) throw IOException("The calendar service is busy. Trying again later.")
            if (c.responseCode !in 200..299) throw IOException("The calendar service answered ${c.responseCode}.")
            return c.inputStream.bufferedReader().use { it.readText() }
        } finally {
            c.disconnect()
        }
    }

    private fun describe(e: Exception) = when (e) {
        is java.net.UnknownHostException, is java.net.ConnectException, is java.net.SocketTimeoutException ->
            "No connection. Showing the saved calendar."
        is IOException -> e.message ?: "Couldn't load the calendar."
        else -> "Couldn't read the calendar."
    }
}
