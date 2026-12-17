package com.nextmeeting.widget

import android.Manifest
import android.content.ContentUris
import android.content.Context
import android.content.pm.PackageManager
import android.provider.CalendarContract.Attendees
import android.provider.CalendarContract.Events
import android.provider.CalendarContract.Instances

/** Reads the device calendar (every account synced to the phone: Google, Exchange/Outlook, …). */
class CalendarRepository(private val context: Context) {

    fun hasPermission(): Boolean =
        context.checkSelfPermission(Manifest.permission.READ_CALENDAR) == PackageManager.PERMISSION_GRANTED

    /**
     * The meeting to show now plus the one after it (for back-to-back warnings).
     * A meeting in progress wins over the next one until it ends, unless it started more
     * than 10 minutes ago and another meeting starts within the next 5 minutes.
     */
    fun nextMeetings(nowMillis: Long, lookAheadDays: Int = 7): List<Meeting> {
        if (!hasPermission()) return emptyList()

        val builder = Instances.CONTENT_URI.buildUpon()
        // Look back a full day so long meetings that are still running are included.
        ContentUris.appendId(builder, nowMillis - 24 * 60 * 60_000L)
        ContentUris.appendId(builder, nowMillis + lookAheadDays * 24 * 60 * 60_000L)

        val projection = arrayOf(
            Instances.EVENT_ID,
            Instances.TITLE,
            Instances.BEGIN,
            Instances.END,
            Instances.EVENT_LOCATION,
            Instances.DESCRIPTION,
            Instances.ORGANIZER,
            Instances.OWNER_ACCOUNT,
            Instances.DISPLAY_COLOR,
            Instances.SELF_ATTENDEE_STATUS,
            Instances.ALL_DAY,
            Instances.STATUS,
            Instances.AVAILABILITY,
            Instances.VISIBLE,
        )

        val candidates = mutableListOf<Meeting>()
        context.contentResolver.query(builder.build(), projection, null, null, "${Instances.BEGIN} ASC")?.use { c ->
            while (c.moveToNext()) {
                val end = c.getLong(3)
                if (end <= nowMillis) continue
                if (c.getInt(10) == 1) continue                                   // all-day
                if (!c.isNull(11) && c.getInt(11) == Events.STATUS_CANCELED) continue
                if (c.getInt(13) == 0) continue                                   // hidden calendar
                if (!c.isNull(9) && c.getInt(9) == Attendees.ATTENDEE_STATUS_DECLINED) continue
                if (c.getInt(12) == Events.AVAILABILITY_FREE && c.getString(5).isNullOrBlank() &&
                    c.getString(4).isNullOrBlank()
                ) continue                                                        // "free" placeholders / reminders
                candidates += Meeting(
                    eventId = c.getLong(0),
                    title = c.getString(1).orEmpty(),
                    beginMillis = c.getLong(2),
                    endMillis = end,
                    location = c.getString(4),
                    description = c.getString(5),
                    organizerEmail = c.getString(6),
                    calendarOwnerEmail = c.getString(7),
                    calendarColor = if (c.isNull(8)) null else c.getInt(8),
                    selfStatus = if (c.isNull(9)) null else c.getInt(9),
                )
            }
        }
        // The same event can appear once per synced calendar; keep the first.
        val unique = candidates.distinctBy { Triple(it.title, it.beginMillis, it.endMillis) }

        val ongoing = unique.filter { it.beginMillis <= nowMillis }
        val upcoming = unique.filter { it.beginMillis > nowMillis }
        val current = ongoing.lastOrNull()
        val soon = upcoming.firstOrNull()

        val ordered = when {
            current == null -> upcoming
            soon != null && nowMillis - current.beginMillis > 10 * 60_000 &&
                soon.beginMillis - nowMillis <= 5 * 60_000 -> upcoming
            else -> listOf(current) + upcoming
        }
        return ordered.take(2).map { it.copy(attendees = attendees(it.eventId)) }
    }

    private fun attendees(eventId: Long): List<Attendee> {
        val out = mutableListOf<Attendee>()
        context.contentResolver.query(
            Attendees.CONTENT_URI,
            arrayOf(
                Attendees.ATTENDEE_NAME,
                Attendees.ATTENDEE_EMAIL,
                Attendees.ATTENDEE_STATUS,
                Attendees.ATTENDEE_TYPE,
            ),
            "${Attendees.EVENT_ID} = ?",
            arrayOf(eventId.toString()),
            null,
        )?.use { c ->
            while (c.moveToNext()) {
                if (c.getInt(3) == Attendees.TYPE_RESOURCE) continue
                out += Attendee(
                    name = c.getString(0),
                    email = c.getString(1),
                    status = c.getInt(2),
                    isOptional = c.getInt(3) == Attendees.TYPE_OPTIONAL,
                )
            }
        }
        return out
    }
}
