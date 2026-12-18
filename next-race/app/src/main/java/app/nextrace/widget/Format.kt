package app.nextrace.widget

import app.nextrace.calendar.Race
import app.nextrace.calendar.Session
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

private val DAY_TIME = DateTimeFormatter.ofPattern("EEE HH:mm", Locale.ENGLISH)
private val DAY = DateTimeFormatter.ofPattern("EEE d MMM", Locale.ENGLISH)
private val DAY_MONTH = DateTimeFormatter.ofPattern("d MMM", Locale.ENGLISH)

/** "Sat 06:00" in the phone's time zone. */
fun formatSessionTime(start: Instant, zone: ZoneId = ZoneId.systemDefault()): String =
    DAY_TIME.format(start.atZone(zone))

/** "Sat 06:00", or "Sat 14 Mar · time TBC" when only the date is known. */
fun formatSession(s: Session, zone: ZoneId = ZoneId.systemDefault()): String =
    if (s.timeKnown) formatSessionTime(s.start, zone)
    else "${DAY.format(s.start.atZone(java.time.ZoneOffset.UTC))} · time TBC"

/** "12–14 Mar" or "30 Mar – 1 Apr": the weekend's dates in the phone's time zone. */
fun formatWeekend(race: Race, zone: ZoneId = ZoneId.systemDefault()): String {
    // A date without a time is a calendar day, not midnight UTC: don't shift it into the local zone.
    fun day(s: Session) = s.start.atZone(if (s.timeKnown) zone else java.time.ZoneOffset.UTC).toLocalDate()
    val first = day(race.sessions.first())
    val last = day(race.race)
    return when {
        first == last -> DAY_MONTH.format(last)
        first.month == last.month -> "${first.dayOfMonth}–${DAY_MONTH.format(last)}"
        else -> "${DAY_MONTH.format(first)} – ${DAY_MONTH.format(last)}"
    }
}

/** "Australian Grand Prix" → "Australian GP", for the smallest widget. */
fun shortName(name: String) = name.replace("Grand Prix", "GP")
