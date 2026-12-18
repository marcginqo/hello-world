package app.nextrace.f1

/**
 * Each team's colour and short name, used in place of team logos (which are trademarks).
 * Colours are approximations of the 2026 liveries. Keys are Jolpica constructor ids.
 */
object Teams {
    data class Look(val color: Long, val short: String)

    private val looks = mapOf(
        "mercedes" to Look(0xFF27F4D2, "MER"),
        "ferrari" to Look(0xFFE8002D, "FER"),
        "red_bull" to Look(0xFF3671C6, "RBR"),
        "mclaren" to Look(0xFFFF8000, "MCL"),
        "rb" to Look(0xFF6692FF, "RB"),
        "alpine" to Look(0xFFFF87BC, "ALP"),
        "haas" to Look(0xFFB6BABD, "HAA"),
        "audi" to Look(0xFFF50537, "AUD"),
        "sauber" to Look(0xFF52E252, "SAU"),
        "williams" to Look(0xFF64C4FF, "WIL"),
        "aston_martin" to Look(0xFF229971, "AMR"),
        "cadillac" to Look(0xFFD4D4D4, "CAD"),
    )

    fun look(team: Team): Look = looks[team.id]
        ?: Look(0xFF8A8A99, team.name.filter { it.isLetter() }.take(3).uppercase().ifEmpty { "?" })

    fun color(team: Team) = look(team).color
}
