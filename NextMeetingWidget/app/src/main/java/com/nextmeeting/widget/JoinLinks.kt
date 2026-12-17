package com.nextmeeting.widget

/** A video-call link found in an event, plus the service name for the button label. */
data class JoinLink(val url: String, val service: String)

object JoinLinks {

    private data class Provider(val service: String, val pattern: Regex)

    // Order matters: the first provider that matches anywhere wins.
    private val providers = listOf(
        Provider("Meet", Regex("""https?://meet\.google\.com/[a-z]{3}-[a-z]{4}-[a-z]{3}[^\s<>"')\]]*""", RegexOption.IGNORE_CASE)),
        Provider("Zoom", Regex("""https?://(?:[\w-]+\.)?zoom\.(?:us|com)/(?:j|my|w|s)/[^\s<>"')\]]+""", RegexOption.IGNORE_CASE)),
        Provider("Teams", Regex("""https?://teams\.(?:microsoft|live)\.com/(?:l/meetup-join|meet)/[^\s<>"')\]]+""", RegexOption.IGNORE_CASE)),
        Provider("Webex", Regex("""https?://[\w-]+\.webex\.com/[^\s<>"')\]]+""", RegexOption.IGNORE_CASE)),
        Provider("Whereby", Regex("""https?://whereby\.com/[^\s<>"')\]]+""", RegexOption.IGNORE_CASE)),
        Provider("GoTo", Regex("""https?://(?:global\.gotomeeting\.com/join|meet\.goto\.com)/[^\s<>"')\]]+""", RegexOption.IGNORE_CASE)),
        Provider("Chime", Regex("""https?://chime\.aws/\d+[^\s<>"')\]]*""", RegexOption.IGNORE_CASE)),
        Provider("Jitsi", Regex("""https?://meet\.jit\.si/[^\s<>"')\]]+""", RegexOption.IGNORE_CASE)),
    )

    private val anyUrl = Regex("""https?://[^\s<>"')\]]+""", RegexOption.IGNORE_CASE)

    /** Location is checked before the description: it is where calendars put the "real" link. */
    fun find(location: String?, description: String?): JoinLink? {
        val sources = listOfNotNull(location, description?.let(::decodeEntities))
        for (provider in providers) {
            for (text in sources) {
                provider.pattern.find(text)?.let {
                    return JoinLink(it.value.trimEnd('.', ',', ';'), provider.service)
                }
            }
        }
        // A bare URL in the location field is almost always the meeting link.
        location?.let { loc -> anyUrl.find(loc)?.let { return JoinLink(it.value, "call") } }
        return null
    }

    /** All URLs in [text] that are not video-call links (agenda docs, decks, tickets…). */
    fun otherLinks(text: String?): List<String> {
        if (text.isNullOrBlank()) return emptyList()
        val decoded = decodeEntities(text)
        return anyUrl.findAll(decoded).map { it.value.trimEnd('.', ',', ';') }
            .filter { url -> providers.none { it.pattern.matches(url) || it.pattern.containsMatchIn(url) } }
            .filterNot { isBoilerplateUrl(it) }
            .distinct()
            .toList()
    }

    private fun isBoilerplateUrl(url: String): Boolean {
        val u = url.lowercase()
        return listOf(
            "support.google.com", "aka.ms/", "go.microsoft.com", "zoom.us/download",
            "zoom.us/u/", "zoom.us/skype", "calendar.google.com", "tel:", "microsoft.com/microsoft-teams",
            "teams.microsoft.com/meetingoptions", "help.webex.com", "g.co/",
        ).any { it in u }
    }

    internal fun decodeEntities(s: String): String = s
        .replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">")
        .replace("&quot;", "\"").replace("&#39;", "'").replace("&nbsp;", " ")
}
