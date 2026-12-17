package com.nextmeeting.widget

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import java.util.Locale

/**
 * Everything the widget shows, computed from a [Meeting] without touching Android APIs.
 *
 * "What you need to know" is a short list of the facts that matter right before a meeting:
 * whether you still owe an RSVP, whether you're running it, who's there, where it is,
 * the agenda from the invite, linked docs, and whether you're going straight into another one.
 */
data class MeetingBrief(
    val title: String,
    /** e.g. "Today · 10:30 – 11:00" */
    val whenLine: String,
    /** "Now", "in 25 min", "Tomorrow"… — a static label, used when a live countdown isn't. */
    val relativeLabel: String,
    val isOngoing: Boolean,
    val notes: List<String>,
    val join: JoinLink?,
)

object MeetingBriefBuilder {

    private const val MAX_NOTES = 5
    private const val MAX_AGENDA_LINES = 2
    private const val MAX_LINE = 90

    fun build(
        meeting: Meeting,
        nowMillis: Long,
        zone: ZoneId,
        is24h: Boolean,
        following: Meeting? = null,
        locale: Locale = Locale.getDefault(),
    ): MeetingBrief {
        val isOngoing = meeting.beginMillis <= nowMillis && nowMillis < meeting.endMillis
        val join = JoinLinks.find(meeting.location, meeting.description)

        val notes = buildList {
            rsvpNote(meeting)?.let(::add)
            if (meeting.isOrganizer) add("You're the organizer")
            peopleNote(meeting)?.let(::add)
            physicalLocation(meeting.location)?.let { add("At $it") }
            agendaLines(meeting.description).forEach(::add)
            val docs = JoinLinks.otherLinks(meeting.description) + JoinLinks.otherLinks(meeting.location)
            if (docs.isNotEmpty()) {
                add(if (docs.size == 1) "1 linked doc in the invite" else "${docs.size} linked docs in the invite")
            }
            if (following != null && following.beginMillis - meeting.endMillis <= 5 * 60_000) {
                add("Straight into \"${following.title.ellipsize(40)}\" at ${time(following.beginMillis, zone, is24h, locale)}")
            }
        }.take(MAX_NOTES)

        return MeetingBrief(
            title = meeting.title.ifBlank { "(No title)" },
            whenLine = whenLine(meeting, nowMillis, zone, is24h, locale),
            relativeLabel = relativeLabel(meeting, nowMillis, zone),
            isOngoing = isOngoing,
            notes = notes,
            join = join,
        )
    }

    // ---- notes ---------------------------------------------------------------------------

    private fun rsvpNote(m: Meeting): String? {
        if (m.isOrganizer) return null
        return when (m.selfStatus) {
            AttendeeStatus.INVITED, AttendeeStatus.NONE -> "You haven't RSVP'd yet"
            AttendeeStatus.TENTATIVE -> "You're marked as maybe"
            else -> null
        }
    }

    private fun peopleNote(m: Meeting): String? {
        val others = m.attendees.filter { a ->
            a.email == null || m.calendarOwnerEmail == null || !a.email.equals(m.calendarOwnerEmail, ignoreCase = true)
        }.filterNot { it.email?.endsWith("resource.calendar.google.com") == true } // meeting rooms
        if (others.isEmpty()) return null

        val coming = others.filter { it.status != AttendeeStatus.DECLINED }
        val declined = others.size - coming.size
        val organizer = coming.firstOrNull { it.email != null && it.email.equals(m.organizerEmail, ignoreCase = true) }
        // Organizer first, then required before optional.
        val ordered = listOfNotNull(organizer) + coming.filter { it !== organizer }.sortedBy { it.isOptional }
        val names = ordered.take(3).map { it.displayName.substringBefore(' ') }
        val extra = coming.size - names.size

        val sb = StringBuilder()
        if (names.isNotEmpty()) {
            sb.append("With ").append(names.joinToString(", "))
            if (extra > 0) sb.append(" +").append(extra)
        }
        if (declined > 0) {
            if (sb.isNotEmpty()) sb.append(" · ")
            sb.append(declined).append(" declined")
        }
        return sb.toString().ifEmpty { null }
    }

    private fun physicalLocation(location: String?): String? {
        val loc = location?.trim().orEmpty()
        if (loc.isEmpty()) return null
        if (Regex("""https?://""").containsMatchIn(loc)) return null
        if (loc.contains("Microsoft Teams", ignoreCase = true) || loc.equals("Zoom", true) ||
            loc.contains("Google Meet", ignoreCase = true)
        ) return null
        return loc.ellipsize(60)
    }

    /** Lines in an invite body that mark the start of auto-generated call boilerplate. */
    private val boilerplateStart = listOf(
        "join with google meet", "join by phone", "more phone numbers", "learn more about meet",
        "microsoft teams meeting", "join on your computer", "join the meeting now", "click here to join",
        "meeting id:", "passcode:", "join zoom meeting", "is inviting you to a scheduled zoom meeting",
        "one tap mobile", "dial by your location", "join webex meeting", "invitation from google calendar",
        "please do not edit this section", "-::~:~::", "________________",
    )

    internal fun agendaLines(description: String?): List<String> {
        if (description.isNullOrBlank()) return emptyList()
        val text = JoinLinks.decodeEntities(
            description
                .replace(Regex("""(?i)<\s*(br|/p|/div|/li|/h\d)\s*/?>"""), "\n")
                .replace(Regex("""(?i)<\s*li[^>]*>"""), "\n")
                .replace(Regex("""<[^>]+>"""), "")
        )
        val out = mutableListOf<String>()
        for (raw in text.lines()) {
            val line = raw.trim().trimStart('-', '*', '•', '·', '–').trim()
            if (line.isEmpty()) continue
            val lower = line.lowercase()
            if (boilerplateStart.any { lower.startsWith(it) || lower.contains(it) }) break
            if (Regex("""^https?://\S+$""").matches(line)) continue // bare link lines
            if (lower.matches(Regex("""^(agenda|notes?|description|details)\s*:?$"""))) continue
            out += line.replace(Regex("""https?://\S+"""), "").replace(Regex("""\s+"""), " ").trim()
                .ellipsize(MAX_LINE)
            if (out.size == MAX_AGENDA_LINES) break
        }
        return out.filter { it.length > 1 }
    }

    // ---- time ----------------------------------------------------------------------------

    private fun relativeLabel(m: Meeting, now: Long, zone: ZoneId): String {
        if (m.beginMillis <= now) return "Now"
        val mins = ((m.beginMillis - now + 59_999) / 60_000)
        if (mins < 60) return "in $mins min"
        if (mins < 6 * 60) {
            val h = mins / 60
            val mm = mins % 60
            return if (mm == 0L) "in ${h}h" else "in ${h}h ${mm}m"
        }
        return when (daysBetween(now, m.beginMillis, zone)) {
            0L -> "Later today"
            1L -> "Tomorrow"
            else -> "Upcoming"
        }
    }

    private fun whenLine(m: Meeting, now: Long, zone: ZoneId, is24h: Boolean, locale: Locale): String {
        val start = time(m.beginMillis, zone, is24h, locale)
        val end = time(m.endMillis, zone, is24h, locale)
        if (m.beginMillis <= now) return "Ends $end · started $start"
        val day = when (val d = daysBetween(now, m.beginMillis, zone)) {
            0L -> "Today"
            1L -> "Tomorrow"
            in 2..6 -> DateTimeFormatter.ofPattern("EEEE", locale).format(Instant.ofEpochMilli(m.beginMillis).atZone(zone))
            else -> DateTimeFormatter.ofPattern("EEE d MMM", locale).format(Instant.ofEpochMilli(m.beginMillis).atZone(zone))
        }
        return "$day · $start – $end"
    }

    private fun daysBetween(from: Long, to: Long, zone: ZoneId): Long {
        // LocalDate.ofInstant needs API 34; this works from API 26.
        val a: LocalDate = Instant.ofEpochMilli(from).atZone(zone).toLocalDate()
        val b: LocalDate = Instant.ofEpochMilli(to).atZone(zone).toLocalDate()
        return ChronoUnit.DAYS.between(a, b)
    }

    internal fun time(millis: Long, zone: ZoneId, is24h: Boolean, locale: Locale): String =
        DateTimeFormatter.ofPattern(if (is24h) "HH:mm" else "h:mm a", locale)
            .format(Instant.ofEpochMilli(millis).atZone(zone))

    private fun String.ellipsize(max: Int) = if (length <= max) this else take(max - 1).trimEnd() + "…"
}
