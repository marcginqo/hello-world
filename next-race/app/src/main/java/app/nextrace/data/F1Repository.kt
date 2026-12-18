package app.nextrace.data

import android.content.Context
import app.nextrace.f1.F1Parser
import app.nextrace.f1.NewsItem
import app.nextrace.f1.NewsParser
import app.nextrace.f1.RaceResult
import app.nextrace.f1.Standings
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.io.IOException
import java.time.Duration
import java.time.Instant
import java.time.ZoneOffset

/** The last race, the championship and the news, as saved on the phone. */
data class F1State(
    val results: RaceResult?,
    val standings: Standings?,
    val news: List<NewsItem>,
    val resultsUpdatedAt: Instant?,
    val newsUpdatedAt: Instant?,
    val error: String? = null,
)

/**
 * Results and standings come from the Jolpica F1 API (like the calendar), news from the
 * formula1.com RSS feed. Everything is saved, so the widgets work offline, and asked for at most
 * every 3 hours (results and standings) or every hour (news).
 */
object F1Repository {
    private const val BASE = "https://api.jolpi.ca/ergast/f1"
    const val NEWS_FEED = "https://www.formula1.com/en/latest/all.xml"
    private val RESULTS_MAX_AGE: Duration = Duration.ofHours(3)
    private val NEWS_MAX_AGE: Duration = Duration.ofHours(1)

    private fun file(context: Context, name: String) = File(context.filesDir, name)
    private fun results(c: Context) = file(c, "f1-last-results.json")
    private fun drivers(c: Context) = file(c, "f1-driver-standings.json")
    private fun teams(c: Context) = file(c, "f1-team-standings.json")
    private fun news(c: Context) = file(c, "f1-news.xml")

    fun cached(context: Context): F1State {
        val last = read(results(context)) { F1Parser.results(it) }
        val standings = if (drivers(context).exists() && teams(context).exists()) {
            runCatching { F1Parser.standings(drivers(context).readText(), teams(context).readText(), last) }.getOrNull()
        } else null
        val items = read(news(context)) { NewsParser.parse(it) }.orEmpty()
        return F1State(last, standings, items, modified(results(context)), modified(news(context)))
    }

    private fun <T> read(f: File, parse: (String) -> T?): T? =
        if (f.exists()) runCatching { parse(f.readText()) }.getOrNull() else null

    private fun modified(f: File) = if (f.exists()) Instant.ofEpochMilli(f.lastModified()) else null

    private fun stale(f: File, maxAge: Duration, now: Instant) =
        !f.exists() || Duration.between(Instant.ofEpochMilli(f.lastModified()), now) > maxAge

    /**
     * Downloads what is out of date (or everything with [force]) and then any missing driver photos.
     * Each part fails on its own: whatever loaded is kept and [F1State.error] says what didn't.
     */
    suspend fun refresh(context: Context, force: Boolean = false, now: Instant = Instant.now()): F1State =
        withContext(Dispatchers.IO) {
            val errors = mutableListOf<String>()
            if (force || stale(results(context), RESULTS_MAX_AGE, now)) {
                try {
                    refreshResults(context, now)
                } catch (e: Exception) {
                    errors += describe(e, "results")
                }
            }
            if (force || stale(news(context), NEWS_MAX_AGE, now)) {
                try {
                    val body = Http.text(NEWS_FEED, "application/rss+xml, application/xml, text/xml")
                        ?: throw IOException("The news feed has moved.")
                    if (NewsParser.parse(body).isEmpty()) throw IOException("The news feed was empty.")
                    save(news(context), body, now)
                } catch (e: Exception) {
                    errors += describe(e, "news")
                }
            }
            val state = cached(context)
            val drivers = (state.results?.rows?.map { it.driver }.orEmpty() +
                state.standings?.drivers?.map { it.driver }.orEmpty()).distinctBy { it.id }
            PhotoStore.fetchMissing(context, drivers, now)
            state.copy(error = errors.firstOrNull())
        }

    /**
     * The last race of this year, or of last year before the new season starts, and the standings
     * of that same season, so the two always match.
     */
    private fun refreshResults(context: Context, now: Instant) {
        val year = now.atZone(ZoneOffset.UTC).year
        var body: String? = null
        var last: RaceResult? = null
        for (season in listOf(year, year - 1)) {
            body = Http.text("$BASE/$season/last/results.json") ?: continue
            last = F1Parser.results(body)
            if (last != null) break
        }
        if (last == null || body == null) throw IOException("No race results found.")
        val d = Http.text("$BASE/${last.season}/driverStandings.json") ?: throw IOException("No standings found.")
        val t = Http.text("$BASE/${last.season}/constructorStandings.json") ?: throw IOException("No standings found.")
        F1Parser.standings(d, t, last) ?: throw IOException("No standings found.")
        save(results(context), body, now)
        save(drivers(context), d, now)
        save(teams(context), t, now)
    }

    private fun save(f: File, body: String, now: Instant) {
        val tmp = File(f.parentFile, f.name + ".tmp")
        tmp.writeText(body)
        tmp.renameTo(f)
        f.setLastModified(now.toEpochMilli())
    }

    private fun describe(e: Exception, what: String) = when (e) {
        is java.net.UnknownHostException, is java.net.ConnectException, is java.net.SocketTimeoutException ->
            "No connection. Showing the saved $what."
        is HttpStatusException ->
            if (e.code == 429) "The $what service is busy. Trying again later."
            else "Couldn't load the $what (the server answered ${e.code})."
        is IOException -> e.message ?: "Couldn't load the $what."
        else -> "Couldn't read the $what."
    }
}
