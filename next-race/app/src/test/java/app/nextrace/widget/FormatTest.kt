package app.nextrace.widget

import app.nextrace.calendar.CalendarParser
import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.Duration
import java.time.Instant
import java.time.ZoneId

class FormatTest {
    private val races = CalendarParser.parse(javaClass.getResource("/season.json")!!.readText())
    private val amsterdam = ZoneId.of("Europe/Amsterdam")

    @Test fun sessionTimeInLocalZone() =
        // 05:00 UTC in March is 06:00 in Amsterdam (CET, before summer time)
        assertEquals("Sat 06:00", formatSessionTime(Instant.parse("2027-03-13T05:00:00Z"), amsterdam))

    @Test fun unknownTimeShowsTbc() =
        assertEquals("Sun 4 Apr · time TBC", formatSession(races[2].race, amsterdam))

    @Test fun weekendDates() {
        // Australia: FP1 Fri 12 Mar 02:30 local, race Sun 14 Mar 05:00 local
        assertEquals("12–14 Mar", formatWeekend(races[0], amsterdam))
    }

    @Test fun weekendAcrossMonths() {
        val later = races[0].copy(sessions = races[0].sessions.map { it.copy(start = it.start.plus(Duration.ofDays(19))) })
        assertEquals("31 Mar – 2 Apr", formatWeekend(later, amsterdam))
    }

    @Test fun dateOnlyWeekendKeepsItsDayInAnyZone() {
        // Japan has dates but no times; in New York, midnight UTC would otherwise become the day before.
        assertEquals("2–4 Apr", formatWeekend(races[2], ZoneId.of("America/New_York")))
        assertEquals("2–4 Apr", formatWeekend(races[2], amsterdam))
    }

    @Test fun shortNames() = assertEquals("Australian GP", shortName("Australian Grand Prix"))
}
