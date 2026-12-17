package com.nextmeeting.widget

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.ZoneId
import java.time.ZonedDateTime
import java.util.Locale

class MeetingBriefTest {

    private val zone = ZoneId.of("Europe/Amsterdam")
    private val now = ZonedDateTime.of(2026, 12, 17, 10, 0, 0, 0, zone).toInstant().toEpochMilli()
    private fun at(h: Int, m: Int, dayOffset: Long = 0) =
        ZonedDateTime.of(2026, 12, 17, h, m, 0, 0, zone).plusDays(dayOffset).toInstant().toEpochMilli()

    private fun meeting(
        begin: Long = at(10, 30),
        end: Long = at(11, 15),
        title: String = "Q1 roadmap review",
        location: String? = null,
        description: String? = null,
        organizer: String? = "priya@acme.com",
        self: Int? = AttendeeStatus.ACCEPTED,
        attendees: List<Attendee> = emptyList(),
    ) = Meeting(1, title, begin, end, location, description, organizer, "me@acme.com", null, self, attendees)

    private fun build(m: Meeting, following: Meeting? = null) =
        MeetingBriefBuilder.build(m, now, zone, is24h = true, following = following, locale = Locale.UK)

    @Test fun upcomingTodayWithMeetLink() {
        val b = build(meeting(description = "Join with Google Meet: https://meet.google.com/abc-defg-hij"))
        assertEquals("Today · 10:30 – 11:15", b.whenLine)
        assertEquals("in 30 min", b.relativeLabel)
        assertFalse(b.isOngoing)
        assertEquals("Meet", b.join?.service)
    }

    @Test fun ongoingMeeting() {
        val b = build(meeting(begin = at(9, 45), end = at(10, 30)))
        assertTrue(b.isOngoing)
        assertEquals("Now", b.relativeLabel)
        assertEquals("Ends 10:30 · started 09:45", b.whenLine)
    }

    @Test fun tomorrowAnd12hClock() {
        val m = meeting(begin = at(14, 0, 1), end = at(14, 30, 1))
        val b = MeetingBriefBuilder.build(m, now, zone, is24h = false, locale = Locale.US)
        assertEquals("Tomorrow", b.relativeLabel)
        assertEquals("Tomorrow · 2:00 PM – 2:30 PM", b.whenLine)
    }

    @Test fun needToKnowNotes() {
        val attendees = listOf(
            Attendee("Me", "me@acme.com", AttendeeStatus.ACCEPTED, false),
            Attendee("Sam Lee", "sam@acme.com", AttendeeStatus.ACCEPTED, false),
            Attendee("Priya Shah", "priya@acme.com", AttendeeStatus.ACCEPTED, false),
            Attendee(null, "lena.berg@acme.com", AttendeeStatus.INVITED, true),
            Attendee("Tom", "tom@acme.com", AttendeeStatus.ACCEPTED, false),
            Attendee("Ana", "ana@acme.com", AttendeeStatus.DECLINED, false),
        )
        val description = """
            <p>Agenda:</p><ul><li>Finalize launch dates for the mobile app</li><li>Budget sign-off</li><li>AOB</li></ul>
            <p>Deck: https://docs.google.com/presentation/d/xyz</p>
            -::~:~::~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~::~:~::-
            Join with Google Meet: https://meet.google.com/abc-defg-hij
        """.trimIndent()
        val following = meeting(begin = at(11, 15), end = at(12, 0), title = "1:1 with Sam")
        val b = build(meeting(description = description, self = AttendeeStatus.INVITED, attendees = attendees), following)

        assertEquals(
            listOf(
                "You haven't RSVP'd yet",
                "With Priya, Sam, Tom +1 · 1 declined",
                "Finalize launch dates for the mobile app",
                "Budget sign-off",
                "1 linked doc in the invite",
            ),
            b.notes,
        )
    }

    @Test fun organizerPhysicalRoomAndBackToBack() {
        val following = meeting(begin = at(11, 15), end = at(12, 0), title = "1:1 with Sam")
        val b = build(
            meeting(location = "Amsterdam HQ – Room 4B", organizer = "me@acme.com", self = AttendeeStatus.NONE),
            following,
        )
        assertEquals(
            listOf("You're the organizer", "At Amsterdam HQ – Room 4B", "Straight into \"1:1 with Sam\" at 11:15"),
            b.notes,
        )
        assertEquals(null, b.join)
    }

    @Test fun teamsBoilerplateIsDropped() {
        val desc = """
            Please review the attached proposal before we meet.
            ________________________________________________________________________________
            Microsoft Teams meeting
            Join on your computer, mobile app or room device
            Click here to join the meeting<https://teams.microsoft.com/l/meetup-join/19%3ameeting_x/0>
            Meeting ID: 123 456 789
            Passcode: abc
        """.trimIndent()
        assertEquals(listOf("Please review the attached proposal before we meet."), MeetingBriefBuilder.agendaLines(desc))
    }

    @Test fun zoomInviteBoilerplateIsDropped() {
        val desc = "Marc is inviting you to a scheduled Zoom meeting.\n\nJoin Zoom Meeting\nhttps://us02web.zoom.us/j/8?pwd=a"
        assertEquals(emptyList<String>(), MeetingBriefBuilder.agendaLines(desc))
        assertEquals("Zoom", build(meeting(description = desc)).join?.service)
    }
}
