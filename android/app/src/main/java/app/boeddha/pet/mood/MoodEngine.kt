package app.boeddha.pet.mood

/** Boeddha's six moods, in the order the rules are checked. */
enum class Mood(val label: String, val message: String, val fx: String) {
    SLEEPY("Sleepy", "zzz… see you in the morning", "z Z"),
    LOVED("Loved", "More scratches, please!", "♥ ♥"),
    HAPPY("Zoomies", "We walked so far today!", "!!"),
    BORED("Bored", "Put the phone down and play?", "…"),
    RESTLESS("Restless", "Walkies? Pleeease?", "?"),
    CONTENT("Content", "Just hanging out.", ""),
}

/**
 * Everything the mood depends on.
 * [steps] and [screenMinutes] are null when that data isn't available (no permission yet).
 */
data class PetInputs(
    val minuteOfDay: Int,
    val steps: Int?,
    val screenMinutes: Int?,
    val minutesSincePetted: Long?,
    val stepGoal: Int = 8000,
    val bedtimeMinute: Int = 22 * 60,
    val wakeMinute: Int = 7 * 60,
)

object MoodEngine {
    const val LOVED_MINUTES = 60
    const val BORED_SCREEN_MINUTES = 4 * 60
    const val RESTLESS_STEPS = 2000
    const val RESTLESS_FROM_MINUTE = 14 * 60

    /** Checks the rules from top to bottom and returns the first mood that fits. */
    fun decide(i: PetInputs): Mood = when {
        isAsleep(i.minuteOfDay, i.bedtimeMinute, i.wakeMinute) -> Mood.SLEEPY
        i.minutesSincePetted != null && i.minutesSincePetted in 0 until LOVED_MINUTES -> Mood.LOVED
        i.steps != null && i.steps >= i.stepGoal -> Mood.HAPPY
        i.screenMinutes != null && i.screenMinutes > BORED_SCREEN_MINUTES -> Mood.BORED
        i.steps != null && i.steps < RESTLESS_STEPS && i.minuteOfDay >= RESTLESS_FROM_MINUTE -> Mood.RESTLESS
        else -> Mood.CONTENT
    }

    /** True between bedtime and wake time; handles a sleep window that crosses midnight. */
    fun isAsleep(minute: Int, bedtime: Int, wake: Int): Boolean =
        if (bedtime > wake) minute >= bedtime || minute < wake
        else minute in bedtime until wake

    /** Night scenery from 20:00, or whenever Boeddha is asleep. */
    fun isNight(minute: Int, bedtime: Int, wake: Int): Boolean =
        minute >= 20 * 60 || isAsleep(minute, bedtime, wake)
}
