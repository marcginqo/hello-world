package app.nextrace.calendar

import org.json.JSONObject
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneOffset

/** The kinds of session in a race weekend, in the order they usually run. */
enum class SessionKind(val label: String, val short: String, val group: ReminderGroup) {
    PRACTICE_1("Practice 1", "FP1", ReminderGroup.PRACTICE),
    PRACTICE_2("Practice 2", "FP2", ReminderGroup.PRACTICE),
    PRACTICE_3("Practice 3", "FP3", ReminderGroup.PRACTICE),
    SPRINT_QUALIFYING("Sprint Qualifying", "SQ", ReminderGroup.SPRINT),
    SPRINT("Sprint", "Sprint", ReminderGroup.SPRINT),
    QUALIFYING("Qualifying", "Quali", ReminderGroup.QUALIFYING),
    RACE("Race", "Race", ReminderGroup.RACE),
}

/** Reminders are switched on and off per group. */
enum class ReminderGroup(val label: String) {
    PRACTICE("Practice"),
    SPRINT("Sprint and Sprint Qualifying"),
    QUALIFYING("Qualifying"),
    RACE("Race"),
}

/**
 * One session. [timeKnown] is false when only the date is published yet:
 * [start] is then midnight UTC of that day and no reminder is set.
 */
data class Session(val kind: SessionKind, val start: Instant, val timeKnown: Boolean) {
    /** A rough end time, used to decide when a session is over. Unknown times last the whole day. */
    val end: Instant
        get() = when {
            !timeKnown -> start.plus(Duration.ofDays(1))
            kind == SessionKind.RACE -> start.plus(RACE_LENGTH)
            else -> start.plus(SESSION_LENGTH)
        }

    companion object {
        val SESSION_LENGTH: Duration = Duration.ofMinutes(75)
        val RACE_LENGTH: Duration = Duration.ofHours(2)
    }
}

data class Race(
    val season: Int,
    val round: Int,
    val name: String,
    val circuit: String,
    val locality: String,
    val country: String,
    val sessions: List<Session>,
    /** From the built-in fallback calendar: race day only, session times not announced yet. */
    val provisional: Boolean = false,
    /** Announced as a sprint weekend before the sprint's own session time is known. */
    val sprintAnnounced: Boolean = false,
) {
    val race: Session get() = sessions.last { it.kind == SessionKind.RACE }
    val isSprintWeekend: Boolean get() = sprintAnnounced || sessions.any { it.kind == SessionKind.SPRINT }
    val key: String get() = "$season-$round"
}

object CalendarParser {
    // Jolpica (Ergast-compatible) field names. SprintShootout was 2023's name for Sprint Qualifying.
    private val FIELDS = listOf(
        "FirstPractice" to SessionKind.PRACTICE_1,
        "SecondPractice" to SessionKind.PRACTICE_2,
        "ThirdPractice" to SessionKind.PRACTICE_3,
        "SprintQualifying" to SessionKind.SPRINT_QUALIFYING,
        "SprintShootout" to SessionKind.SPRINT_QUALIFYING,
        "Sprint" to SessionKind.SPRINT,
        "Qualifying" to SessionKind.QUALIFYING,
    )

    /** Parses a `/ergast/f1/{season}/races.json` response. */
    fun parse(json: String): List<Race> {
        val races = JSONObject(json).getJSONObject("MRData")
            .getJSONObject("RaceTable").optJSONArray("Races") ?: return emptyList()
        return (0 until races.length()).map { i -> parseRace(races.getJSONObject(i)) }
    }

    private fun parseRace(o: JSONObject): Race {
        val circuit = o.getJSONObject("Circuit")
        val location = circuit.optJSONObject("Location")
        val sessions = FIELDS.mapNotNull { (field, kind) ->
            o.optJSONObject(field)?.let { session(kind, it.getString("date"), it.optString("time")) }
        }.toMutableList()
        sessions += session(SessionKind.RACE, o.getString("date"), o.optString("time"))
        return Race(
            season = o.getString("season").toInt(),
            round = o.getString("round").toInt(),
            name = o.getString("raceName"),
            circuit = circuit.getString("circuitName"),
            locality = location?.optString("locality").orEmpty(),
            country = location?.optString("country").orEmpty(),
            sessions = sessions.sortedBy { it.start },
            // The app's own fields, used only in the built-in fallback calendar.
            provisional = o.optBoolean("Provisional", false),
            sprintAnnounced = o.optBoolean("SprintWeekend", false),
        )
    }

    private fun session(kind: SessionKind, date: String, time: String?): Session {
        val day = LocalDate.parse(date)
        return if (time.isNullOrBlank()) {
            Session(kind, day.atStartOfDay().toInstant(ZoneOffset.UTC), timeKnown = false)
        } else {
            // Times look like "15:00:00Z"
            val t = LocalTime.parse(time.removeSuffix("Z"))
            Session(kind, day.atTime(t).toInstant(ZoneOffset.UTC), timeKnown = true)
        }
    }
}

object Schedule {
    /**
     * Per season, the downloaded calendar wins as soon as it has any races;
     * until then the built-in fallback fills in.
     */
    fun merge(downloaded: Map<Int, List<Race>>, fallback: Map<Int, List<Race>>): List<Race> =
        (downloaded.keys + fallback.keys).sorted().flatMap { season ->
            downloaded[season].orEmpty().ifEmpty { fallback[season].orEmpty() }
        }

    /** "in 86 days" when only the day is known; "Time TBC" once it's that close. */
    fun dayCountdown(from: Instant, day: Instant): String {
        val days = Duration.between(from, day).toDays()
        return if (days >= 2) "in $days days" else "Time TBC"
    }

    /** The race weekend to show: the first one whose race hasn't finished yet. */
    fun nextRace(races: List<Race>, now: Instant): Race? =
        races.sortedWith(compareBy({ it.season }, { it.round }))
            .firstOrNull { it.race.end.isAfter(now) }

    /** The session to highlight: the one running now, or else the next to start. */
    fun currentOrNextSession(race: Race, now: Instant): Session? =
        race.sessions.firstOrNull { it.end.isAfter(now) }

    fun isLive(session: Session, now: Instant): Boolean =
        session.timeKnown && !now.isBefore(session.start) && now.isBefore(session.end)

    /** All races still to come, the next one included. */
    fun upcoming(races: List<Race>, now: Instant): List<Race> =
        races.filter { it.race.end.isAfter(now) }.sortedWith(compareBy({ it.season }, { it.round }))

    /**
     * When to send each reminder: [minutesBefore] the start of every session in an enabled
     * group that has a confirmed time and whose reminder time is still ahead.
     */
    fun reminders(
        races: List<Race>,
        now: Instant,
        minutesBefore: Int,
        groups: Set<ReminderGroup>,
        horizon: Duration = Duration.ofDays(21),
    ): List<Reminder> = upcoming(races, now).flatMap { race ->
        race.sessions.filter { it.timeKnown && it.kind.group in groups }.map { s ->
            Reminder(race, s, s.start.minusSeconds(minutesBefore * 60L))
        }
    }.filter { it.at.isAfter(now) && it.at.isBefore(now.plus(horizon)) }

    /** "in 3 days", "in 5 h 20 min", "in 12 min", "now". */
    fun countdown(from: Instant, to: Instant): String {
        val d = Duration.between(from, to)
        if (d.isNegative || d.isZero) return "now"
        val days = d.toDays()
        val hours = d.toHours() % 24
        val minutes = d.toMinutes() % 60
        return when {
            days >= 2 -> "in $days days"
            days == 1L -> "in 1 day ${hours} h"
            hours > 0 -> "in $hours h $minutes min"
            minutes > 0 -> "in $minutes min"
            else -> "in under a minute"
        }
    }
}

data class Reminder(val race: Race, val session: Session, val at: Instant) {
    /** Stable per session, so rescheduling replaces rather than duplicates. */
    val id: Int get() = "${race.key}-${session.kind.name}".hashCode()
}
