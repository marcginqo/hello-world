package app.nextrace.f1

import org.json.JSONObject
import org.w3c.dom.Element
import java.net.URLDecoder
import java.time.LocalDate
import javax.xml.parsers.DocumentBuilderFactory

data class Driver(
    val id: String,
    val code: String,
    val givenName: String,
    val familyName: String,
    val number: String,
    /** The driver's English Wikipedia article, which is where the photo comes from. */
    val wikiUrl: String,
) {
    val name get() = "$givenName $familyName"
    /** Three-letter code, or the first letters of the family name for drivers without one. */
    val shortCode get() = code.ifEmpty { familyName.take(3).uppercase() }
}

data class Team(val id: String, val name: String)

data class ResultRow(
    val position: Int,
    /** "1".."20", or R (retired), D (disqualified), W (withdrawn), N (not classified). */
    val positionText: String,
    val driver: Driver,
    val team: Team,
    val points: Double,
    val grid: Int,
    /** The winner's race time, the gap for the others, "+2 laps", or DNF/DSQ. */
    val gap: String,
    val fastestLap: Boolean,
)

data class RaceResult(
    val season: Int,
    val round: Int,
    val raceName: String,
    val date: LocalDate,
    val rows: List<ResultRow>,
) {
    val podium get() = rows.filter { it.position in 1..3 }.sortedBy { it.position }
}

data class DriverStanding(val position: Int, val points: Double, val wins: Int, val driver: Driver, val team: Team)
data class TeamStanding(val position: Int, val points: Double, val wins: Int, val team: Team)

data class Standings(
    val season: Int,
    val round: Int,
    val drivers: List<DriverStanding>,
    val teams: List<TeamStanding>,
)

data class NewsItem(val title: String, val summary: String, val link: String)

/** Reads Jolpica (Ergast-format) results and standings. */
object F1Parser {
    /** The race in a `…/results.json` answer, or null when the season has no results yet. */
    fun results(json: String): RaceResult? {
        val table = JSONObject(json).optJSONObject("MRData")?.optJSONObject("RaceTable") ?: return null
        val races = table.optJSONArray("Races") ?: return null
        if (races.length() == 0) return null
        val race = races.getJSONObject(0)
        val list = race.getJSONArray("Results")
        val raw = (0 until list.length()).map { list.getJSONObject(it) }
        val winnerLaps = raw.firstOrNull { it.optString("position") == "1" }?.optString("laps")?.toIntOrNull()
        val rows = raw.map { r ->
            val text = r.optString("positionText")
            ResultRow(
                position = r.optString("position").toIntOrNull() ?: 99,
                positionText = text,
                driver = driver(r.getJSONObject("Driver")),
                team = team(r.getJSONObject("Constructor")),
                points = r.optString("points").toDoubleOrNull() ?: 0.0,
                grid = r.optString("grid").toIntOrNull() ?: 0,
                gap = gap(r, text, winnerLaps),
                fastestLap = r.optJSONObject("FastestLap")?.optString("rank") == "1",
            )
        }.sortedBy { it.position }
        return RaceResult(
            season = race.optString("season").toInt(),
            round = race.optString("round").toInt(),
            raceName = race.optString("raceName"),
            date = LocalDate.parse(race.optString("date")),
            rows = rows,
        )
    }

    private fun gap(r: JSONObject, positionText: String, winnerLaps: Int?): String {
        when (positionText) {
            "R" -> return "DNF"
            "D" -> return "DSQ"
            "W" -> return "DNS"
            "N" -> return "NC"
        }
        val laps = r.optString("laps").toIntOrNull()
        // A lapped car's "time" is its gap on the lap it finished, which reads like a normal gap.
        if (winnerLaps != null && laps != null && laps < winnerLaps) {
            val down = winnerLaps - laps
            return "+$down lap" + if (down > 1) "s" else ""
        }
        return r.optJSONObject("Time")?.optString("time")?.takeIf { it.isNotEmpty() } ?: r.optString("status")
    }

    /**
     * Standings from the driver and constructor answers. A driver who switched teams is shown with
     * the team they raced for in [latest], else the last team the standings list for them.
     */
    fun standings(driversJson: String, teamsJson: String, latest: RaceResult? = null): Standings? {
        val dList = standingsList(driversJson) ?: return null
        val tList = standingsList(teamsJson)
        val latestTeam = latest?.rows?.associate { it.driver.id to it.team }.orEmpty()
        val ds = dList.getJSONArray("DriverStandings")
        val drivers = (0 until ds.length()).map { i ->
            val o = ds.getJSONObject(i)
            val d = driver(o.getJSONObject("Driver"))
            val teams = o.optJSONArray("Constructors")
            val listed = teams?.takeIf { it.length() > 0 }?.let { team(it.getJSONObject(it.length() - 1)) }
            DriverStanding(
                position = o.optString("position").toIntOrNull() ?: (i + 1),
                points = o.optString("points").toDoubleOrNull() ?: 0.0,
                wins = o.optString("wins").toIntOrNull() ?: 0,
                driver = d,
                team = latestTeam[d.id] ?: listed ?: Team("", ""),
            )
        }
        val teams = tList?.optJSONArray("ConstructorStandings")?.let { ts ->
            (0 until ts.length()).map { i ->
                val o = ts.getJSONObject(i)
                TeamStanding(
                    position = o.optString("position").toIntOrNull() ?: (i + 1),
                    points = o.optString("points").toDoubleOrNull() ?: 0.0,
                    wins = o.optString("wins").toIntOrNull() ?: 0,
                    team = team(o.getJSONObject("Constructor")),
                )
            }
        }.orEmpty()
        return Standings(
            season = dList.optString("season").toInt(),
            round = dList.optString("round").toIntOrNull() ?: 0,
            drivers = drivers,
            teams = teams,
        )
    }

    private fun standingsList(json: String): JSONObject? {
        val lists = JSONObject(json).optJSONObject("MRData")?.optJSONObject("StandingsTable")
            ?.optJSONArray("StandingsLists") ?: return null
        return if (lists.length() == 0) null else lists.getJSONObject(0)
    }

    private fun driver(o: JSONObject) = Driver(
        id = o.optString("driverId"),
        code = o.optString("code"),
        givenName = o.optString("givenName"),
        familyName = o.optString("familyName"),
        number = o.optString("permanentNumber"),
        wikiUrl = o.optString("url"),
    )

    private fun team(o: JSONObject) = Team(o.optString("constructorId"), o.optString("name"))
}

/** Reads the formula1.com RSS feed. */
object NewsParser {
    fun parse(xml: String, limit: Int = 20): List<NewsItem> {
        val factory = DocumentBuilderFactory.newInstance().apply {
            // A feed has no business loading other files.
            setFeature("http://apache.org/xml/features/disallow-doctype-decl", true)
            isExpandEntityReferences = false
        }
        val doc = factory.newDocumentBuilder().parse(xml.byteInputStream())
        val items = doc.getElementsByTagName("item")
        return (0 until items.length).mapNotNull { i ->
            val e = items.item(i) as Element
            val title = e.child("title")
            val link = e.child("link")
            if (title.isEmpty() || !link.startsWith("https://")) null
            else NewsItem(title, e.child("description"), link)
        }.take(limit)
    }

    private fun Element.child(tag: String): String {
        val list = getElementsByTagName(tag)
        return if (list.length == 0) "" else list.item(0).textContent.trim().replace(Regex("\\s+"), " ")
    }
}

/** A driver photo found through Wikipedia, with where to read its author and licence. */
data class PhotoSource(val imageUrl: String, val fileName: String) {
    val filePage get() = "https://commons.wikimedia.org/wiki/File:" + fileName.replace(' ', '_')
}

object WikiPhotos {
    /** The article title in a Wikipedia link, e.g. "Oscar_Piastri". */
    fun articleTitle(wikiUrl: String): String? {
        val i = wikiUrl.indexOf("wikipedia.org/wiki/")
        if (i < 0) return null
        return wikiUrl.substring(i + "wikipedia.org/wiki/".length).substringBefore('#').takeIf { it.isNotEmpty() }
            ?.let { URLDecoder.decode(it, "UTF-8").replace(' ', '_') }
    }

    /**
     * The lead image of a page summary, only when it lives on Wikimedia Commons: Commons holds
     * freely licensed files. Images kept on English Wikipedia itself (team logos, for example)
     * are used there under fair use, which doesn't extend to an app, so they're skipped.
     */
    fun fromSummary(json: String): PhotoSource? {
        val thumb = JSONObject(json).optJSONObject("thumbnail") ?: return null
        val src = thumb.optString("source")
        if (!src.startsWith("https://") || "/wikipedia/commons/" !in src) return null
        // …/commons/thumb/e/e5/<file name>/330px-<file name>
        val path = src.substringBefore('?').substringAfter("/wikipedia/commons/")
        val parts = path.split('/')
        val encoded = if (parts.firstOrNull() == "thumb") parts.getOrNull(3) else parts.getOrNull(2)
        val name = encoded?.let { URLDecoder.decode(it, "UTF-8").replace('_', ' ') } ?: return null
        return PhotoSource(src, name)
    }
}
