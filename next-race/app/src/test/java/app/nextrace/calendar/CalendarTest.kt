package app.nextrace.calendar

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

/** Uses src/test/resources/season.json: a test calendar in Jolpica's format (made-up dates). */
class CalendarTest {
    private val races = CalendarParser.parse(javaClass.getResource("/season.json")!!.readText())
    private fun t(s: String) = Instant.parse(s)

    @Test fun parsesEveryRace() {
        assertEquals(listOf(1, 2, 3), races.map { it.round })
        assertEquals("Australian Grand Prix", races[0].name)
        assertEquals("Albert Park Grand Prix Circuit", races[0].circuit)
        assertEquals("Melbourne", races[0].locality)
        assertEquals("Australia", races[0].country)
    }

    @Test fun normalWeekendHasFiveSessionsInOrder() {
        assertEquals(
            listOf(SessionKind.PRACTICE_1, SessionKind.PRACTICE_2, SessionKind.PRACTICE_3, SessionKind.QUALIFYING, SessionKind.RACE),
            races[0].sessions.map { it.kind },
        )
        assertEquals(t("2027-03-14T04:00:00Z"), races[0].race.start)
        assertFalse(races[0].isSprintWeekend)
    }

    @Test fun sprintWeekendIsSortedByStartTime() {
        assertEquals(
            listOf(SessionKind.PRACTICE_1, SessionKind.SPRINT_QUALIFYING, SessionKind.SPRINT, SessionKind.QUALIFYING, SessionKind.RACE),
            races[1].sessions.map { it.kind },
        )
        assertTrue(races[1].isSprintWeekend)
    }

    @Test fun missingTimesAreMarkedUnknown() {
        val r = races[2]
        assertTrue(r.sessions.none { it.timeKnown })
        assertEquals(t("2027-04-04T00:00:00Z"), r.race.start)
    }

    @Test fun nextRaceIsTheFirstUnfinished() {
        assertEquals(1, Schedule.nextRace(races, t("2026-12-18T12:00:00Z"))?.round)
        // During the Australian race it is still the next race; two hours after the start it isn't.
        assertEquals(1, Schedule.nextRace(races, t("2027-03-14T05:00:00Z"))?.round)
        assertEquals(2, Schedule.nextRace(races, t("2027-03-14T06:01:00Z"))?.round)
        assertNull(Schedule.nextRace(races, t("2027-04-06T00:00:00Z")))
    }

    @Test fun currentOrNextSession() {
        val r = races[0]
        assertEquals(SessionKind.PRACTICE_1, Schedule.currentOrNextSession(r, t("2027-03-10T00:00:00Z"))?.kind)
        // Practice 1 runs 01:30–02:45, so at 02:00 it's live.
        val live = Schedule.currentOrNextSession(r, t("2027-03-12T02:00:00Z"))!!
        assertEquals(SessionKind.PRACTICE_1, live.kind)
        assertTrue(Schedule.isLive(live, t("2027-03-12T02:00:00Z")))
        assertEquals(SessionKind.PRACTICE_2, Schedule.currentOrNextSession(r, t("2027-03-12T03:00:00Z"))?.kind)
    }

    @Test fun remindersOnlyForChosenGroupsAndKnownTimes() {
        val now = t("2027-03-10T00:00:00Z")
        val all = Schedule.reminders(races, now, 15, ReminderGroup.entries.toSet())
        // Australia 5 + China 5; Japan has no times yet.
        assertEquals(10, all.size)
        assertEquals(t("2027-03-12T01:15:00Z"), all.first().at)

        val raceOnly = Schedule.reminders(races, now, 30, setOf(ReminderGroup.RACE))
        assertEquals(listOf(t("2027-03-14T03:30:00Z"), t("2027-03-21T06:30:00Z")), raceOnly.map { it.at })

        val sprint = Schedule.reminders(races, now, 15, setOf(ReminderGroup.SPRINT))
        assertEquals(listOf(SessionKind.SPRINT_QUALIFYING, SessionKind.SPRINT), sprint.map { it.session.kind })
    }

    @Test fun remindersSkipThePastAndTheFarFuture() {
        val now = t("2027-03-13T04:50:00Z") // Qualifying at 05:00, reminder at 04:45 has passed
        val r = Schedule.reminders(races, now, 15, setOf(ReminderGroup.QUALIFYING, ReminderGroup.RACE))
        assertEquals(SessionKind.RACE, r.first().session.kind)
        // Nothing beyond three weeks ahead
        assertTrue(Schedule.reminders(races, t("2026-12-18T00:00:00Z"), 15, ReminderGroup.entries.toSet()).isEmpty())
    }

    @Test fun reminderIdsAreStableAndUnique() {
        val all = Schedule.reminders(races, t("2027-03-10T00:00:00Z"), 15, ReminderGroup.entries.toSet())
        assertEquals(all.size, all.map { it.id }.toSet().size)
        val again = Schedule.reminders(races, t("2027-03-10T00:00:00Z"), 60, ReminderGroup.entries.toSet())
        assertEquals(all.map { it.id }, again.map { it.id })
    }

    @Test fun countdownText() {
        val now = t("2027-03-01T00:00:00Z")
        assertEquals("in 13 days", Schedule.countdown(now, t("2027-03-14T04:00:00Z")))
        assertEquals("in 1 day 4 h", Schedule.countdown(now, t("2027-03-02T04:00:00Z")))
        assertEquals("in 5 h 20 min", Schedule.countdown(now, t("2027-03-01T05:20:00Z")))
        assertEquals("in 12 min", Schedule.countdown(now, t("2027-03-01T00:12:00Z")))
        assertEquals("now", Schedule.countdown(now, now))
    }

    @Test fun emptySeasonParsesToNothing() {
        val json = """{"MRData":{"RaceTable":{"season":"2028","Races":[]}}}"""
        assertTrue(CalendarParser.parse(json).isEmpty())
    }
}
