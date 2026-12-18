package app.nextrace.calendar

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.time.DayOfWeek
import java.time.Instant
import java.time.ZoneId
import java.time.ZoneOffset

/**
 * The built-in 2027 calendar (assets/fallback-2027.json, session times from formula1.com)
 * and how it gives way to the API.
 */
class FallbackCalendarTest {
    // Unit tests run from the app module's folder.
    private val fallback = CalendarParser.parse(File("src/main/assets/fallback-2027.json").readText())
    private val real2026 = CalendarParser.parse(javaClass.getResource("/season-2026-real.json")!!.readText())
    private val decemberNow = Instant.parse("2026-12-18T12:00:00Z")
    private fun t(s: String) = Instant.parse(s)

    @Test fun has24RacesInOrder() {
        assertEquals((1..24).toList(), fallback.map { it.round })
        assertEquals("Bahrain Grand Prix", fallback.first().name)
        assertEquals("Abu Dhabi Grand Prix", fallback.last().name)
        assertTrue(fallback.all { it.season == 2027 && !it.provisional })
    }

    @Test fun everySessionHasATime() {
        assertEquals(120, fallback.sumOf { it.sessions.size })
        assertTrue(fallback.all { r -> r.sessions.all { it.timeKnown } })
    }

    @Test fun weekendFormats() {
        val sprint = listOf(SessionKind.PRACTICE_1, SessionKind.SPRINT_QUALIFYING, SessionKind.SPRINT, SessionKind.QUALIFYING, SessionKind.RACE)
        val normal = listOf(SessionKind.PRACTICE_1, SessionKind.PRACTICE_2, SessionKind.PRACTICE_3, SessionKind.QUALIFYING, SessionKind.RACE)
        fallback.forEach { r -> assertEquals(r.name, if (r.isSprintWeekend) sprint else normal, r.sessions.map { it.kind }) }
    }

    @Test fun tenSprintWeekends() {
        assertEquals(
            listOf("Bahrain", "Australian", "Japanese", "Canadian", "Monaco", "British", "Italian", "São Paulo", "Qatar", "Abu Dhabi"),
            fallback.filter { it.isSprintWeekend }.map { it.name.removeSuffix(" Grand Prix") },
        )
    }

    @Test fun spotCheckOfficialTimes() {
        val bahrain = fallback.first()
        assertEquals(t("2027-03-12T11:30:00Z"), bahrain.sessions.first().start)
        assertEquals(t("2027-03-14T15:00:00Z"), bahrain.race.start)
        assertEquals(t("2027-04-02T01:30:00Z"), fallback[2].sessions.first().start) // Australia FP1
        assertEquals(t("2027-12-12T13:00:00Z"), fallback.last().race.start)          // Abu Dhabi race
    }

    @Test fun raceDaysAreSundaysAndLasVegasIsSaturdayNightLocally() {
        fallback.filter { it.name != "Las Vegas Grand Prix" }.forEach { r ->
            assertEquals(r.name, DayOfWeek.SUNDAY, r.race.start.atZone(ZoneOffset.UTC).dayOfWeek)
        }
        val vegas = fallback.single { it.name == "Las Vegas Grand Prix" }.race.start.atZone(ZoneId.of("America/Los_Angeles"))
        assertEquals(DayOfWeek.SATURDAY, vegas.dayOfWeek)
        assertEquals(20, vegas.hour)
    }

    @Test fun fallbackFillsTheGapInDecember() {
        val races = Schedule.merge(mapOf(2026 to real2026, 2027 to emptyList()), mapOf(2027 to fallback))
        val next = Schedule.nextRace(races, decemberNow)!!
        assertEquals("Bahrain Grand Prix", next.name)
        val session = Schedule.currentOrNextSession(next, decemberNow)!!
        assertEquals(SessionKind.PRACTICE_1, session.kind)
        assertEquals("in 83 days", Schedule.countdown(decemberNow, session.start))
    }

    @Test fun remindersWorkFromTheFallback() {
        val races = Schedule.merge(mapOf(2027 to emptyList()), mapOf(2027 to fallback))
        val r = Schedule.reminders(races, t("2027-03-01T00:00:00Z"), 15, ReminderGroup.entries.toSet())
        // Bahrain and Saudi Arabia fall within the three weeks ahead: five sessions each.
        assertEquals(10, r.size)
        assertEquals(t("2027-03-12T11:15:00Z"), r.first().at)
    }

    @Test fun downloadedSeasonReplacesTheFallback() {
        val published = listOf(fallback.first().copy(name = "Bahrain Grand Prix (from the API)"))
        val races = Schedule.merge(mapOf(2027 to published), mapOf(2027 to fallback))
        assertEquals(listOf("Bahrain Grand Prix (from the API)"), races.map { it.name })
    }

    @Test fun dayCountdownForDateOnlySessions() {
        val day = t("2027-03-14T00:00:00Z")
        assertEquals("in 2 days", Schedule.dayCountdown(t("2027-03-12T00:00:00Z"), day))
        assertEquals("Time TBC", Schedule.dayCountdown(t("2027-03-12T12:00:00Z"), day))
        assertFalse(Schedule.dayCountdown(t("2026-12-18T00:00:00Z"), day) == "Time TBC")
    }
}
