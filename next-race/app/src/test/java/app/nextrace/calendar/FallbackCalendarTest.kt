package app.nextrace.calendar

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.time.DayOfWeek
import java.time.Instant
import java.time.ZoneOffset

/** The built-in 2027 calendar (assets/fallback-2027.json) and how it gives way to the API. */
class FallbackCalendarTest {
    // Unit tests run from the app module's folder.
    private val fallback = CalendarParser.parse(File("src/main/assets/fallback-2027.json").readText())
    private val real2026 = CalendarParser.parse(javaClass.getResource("/season-2026-real.json")!!.readText())
    private val decemberNow = Instant.parse("2026-12-18T12:00:00Z")

    @Test fun has24RacesInOrder() {
        assertEquals((1..24).toList(), fallback.map { it.round })
        assertEquals("Bahrain Grand Prix", fallback.first().name)
        assertEquals("Abu Dhabi Grand Prix", fallback.last().name)
        assertTrue(fallback.all { it.season == 2027 && it.provisional })
    }

    @Test fun raceDaysAreSundaysExceptLasVegas() {
        fallback.forEach { r ->
            val day = r.race.start.atZone(ZoneOffset.UTC).dayOfWeek
            val expected = if (r.name == "Las Vegas Grand Prix") DayOfWeek.SATURDAY else DayOfWeek.SUNDAY
            assertEquals(r.name, expected, day)
        }
    }

    @Test fun onlyRaceDaysNoSessionTimes() {
        assertTrue(fallback.all { r -> r.sessions.size == 1 && !r.race.timeKnown })
    }

    @Test fun tenSprintWeekends() {
        assertEquals(
            listOf("Bahrain", "Australian", "Japanese", "Canadian", "Monaco", "British", "Italian", "São Paulo", "Qatar", "Abu Dhabi"),
            fallback.filter { it.isSprintWeekend }.map { it.name.removeSuffix(" Grand Prix") },
        )
    }

    @Test fun fallbackFillsTheGapInDecember() {
        val races = Schedule.merge(mapOf(2026 to real2026, 2027 to emptyList()), mapOf(2027 to fallback))
        val next = Schedule.nextRace(races, decemberNow)!!
        assertEquals("Bahrain Grand Prix", next.name)
        assertTrue(next.provisional)
        assertEquals("in 85 days", Schedule.dayCountdown(decemberNow, next.race.start))
    }

    @Test fun downloadedSeasonReplacesTheFallback() {
        val published = listOf(fallback.first().copy(provisional = false, name = "Bahrain Grand Prix (published)"))
        val races = Schedule.merge(mapOf(2027 to published), mapOf(2027 to fallback))
        assertEquals(1, races.size)
        assertFalse(races.single().provisional)
    }

    @Test fun noRemindersWithoutSessionTimes() {
        val races = Schedule.merge(mapOf(2027 to emptyList()), mapOf(2027 to fallback))
        assertTrue(Schedule.reminders(races, Instant.parse("2027-03-01T00:00:00Z"), 15, ReminderGroup.entries.toSet()).isEmpty())
    }

    @Test fun dayCountdownCloseToTheRace() {
        val race = fallback.first().race.start // 14 Mar 00:00 UTC
        assertEquals("Time TBC", Schedule.dayCountdown(Instant.parse("2027-03-12T12:00:00Z"), race))
        assertEquals("in 2 days", Schedule.dayCountdown(Instant.parse("2027-03-12T00:00:00Z"), race))
    }
}
