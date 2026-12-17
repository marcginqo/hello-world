package com.nextmeeting.widget

/** Plain model of one calendar instance. No Android types, so it can be unit-tested on the JVM. */
data class Meeting(
    val eventId: Long,
    val title: String,
    val beginMillis: Long,
    val endMillis: Long,
    val location: String?,
    val description: String?,
    val organizerEmail: String?,
    val calendarOwnerEmail: String?,
    val calendarColor: Int?,
    /** CalendarContract.Attendees.ATTENDEE_STATUS_* of the calendar owner, or null if unknown. */
    val selfStatus: Int?,
    val attendees: List<Attendee> = emptyList(),
) {
    val isOrganizer: Boolean
        get() = organizerEmail != null && calendarOwnerEmail != null &&
            organizerEmail.equals(calendarOwnerEmail, ignoreCase = true)
}

data class Attendee(
    val name: String?,
    val email: String?,
    /** CalendarContract.Attendees.ATTENDEE_STATUS_* */
    val status: Int,
    val isOptional: Boolean,
) {
    val displayName: String
        get() = name?.takeIf { it.isNotBlank() }
            ?: email?.substringBefore('@')?.replace('.', ' ')?.split(' ')
                ?.joinToString(" ") { part -> part.replaceFirstChar { it.uppercase() } }
            ?: "Unknown"
}

/** Mirrors CalendarContract.Attendees status constants so pure code needs no android.jar. */
object AttendeeStatus {
    const val NONE = 0
    const val ACCEPTED = 1
    const val DECLINED = 2
    const val INVITED = 3
    const val TENTATIVE = 4
}
