package app.nextrace.f1

import app.nextrace.widget.formatPoints
import app.nextrace.widget.shortRaceName
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate

/** Parsing real answers saved on 18 December 2026 (Jolpica, formula1.com RSS, Wikipedia). */
class F1DataTest {
    private fun res(name: String) = javaClass.getResource("/$name")!!.readText()
    private val last = F1Parser.results(res("results-2026-last.json"))!!
    private val standings = F1Parser.standings(res("driver-standings-2026.json"), res("constructor-standings-2026.json"), last)!!

    @Test fun lastRace() {
        assertEquals(2026, last.season)
        assertEquals(23, last.round)
        assertEquals("Abu Dhabi Grand Prix", last.raceName)
        assertEquals(LocalDate.of(2026, 12, 6), last.date)
        assertEquals(22, last.rows.size)
        assertEquals((1..22).toList(), last.rows.map { it.position })
    }

    @Test fun podium() {
        assertEquals(listOf("VER", "PIA", "ANT"), last.podium.map { it.driver.shortCode })
        assertEquals(listOf("red_bull", "mclaren", "mercedes"), last.podium.map { it.team.id })
        assertEquals(listOf("1:27:36.635", "+1.672", "+2.315"), last.podium.map { it.gap })
        assertEquals("Max Verstappen", last.podium[0].driver.name)
        assertEquals(25.0, last.podium[0].points, 0.0)
    }

    @Test fun lappedAndRetiredCars() {
        val lapped = last.rows.filter { it.gap.contains("lap") }
        assertTrue(lapped.isNotEmpty())
        // A lapped car's raw time ("+25.512") would read like a gap to the winner, so it's replaced.
        assertTrue(lapped.none { it.gap.startsWith("+2") && it.gap.contains(".") })
        assertTrue(lapped.all { Regex("\\+\\d+ laps?").matches(it.gap) })
        assertTrue(last.rows.filter { it.positionText == "R" }.all { it.gap == "DNF" })
        assertEquals(1, last.rows.count { it.fastestLap })
        assertTrue(last.rows.single { it.fastestLap }.driver.code == "VER")
    }

    @Test fun driverStandings() {
        assertEquals(2026, standings.season)
        assertEquals(23, standings.round)
        assertEquals(25, standings.drivers.size)
        val first = standings.drivers.first()
        assertEquals("Andrea Kimi Antonelli", first.driver.name)
        assertEquals(442.0, first.points, 0.0)
        assertEquals("mercedes", first.team.id)
        assertEquals((1..25).toList(), standings.drivers.map { it.position })
    }

    @Test fun driverWhoChangedTeamsShowsTheTeamOfTheLastRace() {
        val lawson = standings.drivers.single { it.driver.code == "LAW" }
        val inLastRace = last.rows.single { it.driver.code == "LAW" }.team.id
        assertEquals(inLastRace, lawson.team.id)
    }

    @Test fun teamStandings() {
        assertEquals(11, standings.teams.size)
        assertEquals(listOf("mercedes", "ferrari", "red_bull", "mclaren"), standings.teams.take(4).map { it.team.id })
        assertEquals(736.0, standings.teams.first().points, 0.0)
        assertTrue(standings.teams.all { Teams.look(it.team).color != 0xFF8A8A99 }) // every 2026 team has a colour
    }

    @Test fun emptySeasons() {
        assertNull(F1Parser.results("""{"MRData":{"RaceTable":{"season":"2027","Races":[]}}}"""))
        assertNull(F1Parser.standings(
            """{"MRData":{"StandingsTable":{"season":"2027","round":null,"StandingsLists":[]}}}""",
            """{"MRData":{"StandingsTable":{"season":"2027","round":null,"StandingsLists":[]}}}""",
        ))
    }

    @Test fun news() {
        val items = NewsParser.parse(res("news.xml"))
        assertEquals(10, items.size)
        assertEquals("Eddie Irvine on Ferrari, Leclerc vs Hamilton and Antonelli", items.first().title)
        assertTrue(items.all { it.link.startsWith("https://www.formula1.com/") })
        assertTrue(items.first().summary.startsWith("Eddie Irvine is an F1 cult hero"))
        assertEquals(3, NewsParser.parse(res("news.xml"), limit = 3).size)
    }

    @Test fun newsFeedMayNotLoadOtherFiles() {
        val evil = """<?xml version="1.0"?><!DOCTYPE r [<!ENTITY x SYSTEM "file:///etc/passwd">]>
            <rss><channel><item><title>&x;</title><link>https://a.b/</link></item></channel></rss>"""
        assertTrue(runCatching { NewsParser.parse(evil) }.isFailure)
    }

    @Test fun articleTitles() {
        assertEquals("Max_Verstappen", WikiPhotos.articleTitle("http://en.wikipedia.org/wiki/Max_Verstappen"))
        assertEquals("Sergio_Pérez", WikiPhotos.articleTitle("https://en.wikipedia.org/wiki/Sergio_P%C3%A9rez"))
        assertNull(WikiPhotos.articleTitle("https://example.com/x"))
    }

    @Test fun driverPhotoFromCommons() {
        val p = WikiPhotos.fromSummary(res("wiki-summary-driver.json"))!!
        assertTrue(p.imageUrl.contains("/wikipedia/commons/thumb/"))
        assertEquals("2026 Chinese GP - Oscar Piastri (cropped) (cropped).jpg", p.fileName)
        assertEquals("https://commons.wikimedia.org/wiki/File:2026_Chinese_GP_-_Oscar_Piastri_(cropped)_(cropped).jpg", p.filePage)
    }

    @Test fun teamLogosAreNotUsed() {
        // The team page's image is a logo kept on English Wikipedia under fair use, not a free file.
        assertNull(WikiPhotos.fromSummary(res("wiki-summary-team.json")))
        assertNull(WikiPhotos.fromSummary("""{"title":"No image"}"""))
    }

    @Test fun formatting() {
        assertEquals("442", formatPoints(442.0))
        assertEquals("12.5", formatPoints(12.5))
        assertEquals("Abu Dhabi GP", shortRaceName("Abu Dhabi Grand Prix"))
    }
}
