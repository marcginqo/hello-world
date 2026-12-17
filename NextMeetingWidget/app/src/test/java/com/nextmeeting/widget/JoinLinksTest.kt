package com.nextmeeting.widget

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class JoinLinksTest {

    @Test fun findsGoogleMeetInDescription() {
        val link = JoinLinks.find(null, "Agenda below\n\nJoin with Google Meet: https://meet.google.com/abc-defg-hij\nJoin by phone")
        assertEquals(JoinLink("https://meet.google.com/abc-defg-hij", "Meet"), link)
    }

    @Test fun findsZoomWithPasswordAndStripsTrailingPunctuation() {
        val link = JoinLinks.find("https://acme.zoom.us/j/123456789?pwd=XyZ.", null)
        assertEquals(JoinLink("https://acme.zoom.us/j/123456789?pwd=XyZ", "Zoom"), link)
    }

    @Test fun findsTeamsInsideHtml() {
        val html = """<a href="https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc%40thread.v2/0?context=%7b%22Tid%22%7d">Click here to join the meeting</a>"""
        val link = JoinLinks.find("Microsoft Teams Meeting", html)
        assertEquals("Teams", link?.service)
        assertEquals(true, link?.url?.startsWith("https://teams.microsoft.com/l/meetup-join/"))
    }

    @Test fun decodesHtmlEntitiesInLinks() {
        val link = JoinLinks.find(null, "https://acme.zoom.us/j/1?pwd=a&amp;from=addon")
        assertEquals("https://acme.zoom.us/j/1?pwd=a&from=addon", link?.url)
    }

    @Test fun bareUrlInLocationIsTreatedAsCallLink() {
        assertEquals(JoinLink("https://call.example.com/room/42", "call"), JoinLinks.find("https://call.example.com/room/42", null))
    }

    @Test fun physicalMeetingHasNoLink() {
        assertNull(JoinLinks.find("Room 4B", "Bring the printed deck"))
    }

    @Test fun otherLinksSkipsCallLinksAndBoilerplate() {
        val desc = """Deck: https://docs.google.com/presentation/d/abc
            |Join: https://meet.google.com/abc-defg-hij
            |Learn more about Meet at: https://support.google.com/a/users/answer/9282720""".trimMargin()
        assertEquals(listOf("https://docs.google.com/presentation/d/abc"), JoinLinks.otherLinks(desc))
    }
}
