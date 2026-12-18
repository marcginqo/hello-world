package app.nextrace.calendar

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

/**
 * Real responses saved from api.jolpi.ca on 18 Dec 2026: the full 2026 calendar,
 * and the 2027 calendar, which wasn't published there yet.
 */
class RealCalendarTest {
    private fun load(name: String) = CalendarParser.parse(javaClass.getResource(name)!!.readText())
    private val season2026 = load("/season-2026-real.json")

    @Test fun parsesTheWhole2026Season() {
        assertEquals(23, season2026.size)
        assertEquals("Australian Grand Prix", season2026.first().name)
        assertEquals("Abu Dhabi Grand Prix", season2026.last().name)
        assertTrue(season2026.all { r -> r.sessions.all { it.timeKnown } })
    }

    @Test fun findsTheSixSprintWeekends() {
        assertEquals(listOf(2, 4, 5, 9, 12, 17), season2026.filter { it.isSprintWeekend }.map { it.round })
        assertTrue(season2026.filter { it.isSprintWeekend }.all { it.sessions.size == 5 })
    }

    @Test fun midSeasonPicksTheRightRace() {
        // The day after the Australian Grand Prix, the next race is China.
        assertEquals("Chinese Grand Prix", Schedule.nextRace(season2026, Instant.parse("2026-03-09T00:00:00Z"))?.name)
    }

    @Test fun offSeasonWithout2027ShowsNothing() {
        val empty2027 = load("/season-2027-empty.json")
        assertTrue(empty2027.isEmpty())
        assertNull(Schedule.nextRace(season2026 + empty2027, Instant.parse("2026-12-18T12:00:00Z")))
    }
}
