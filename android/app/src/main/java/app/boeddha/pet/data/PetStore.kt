package app.boeddha.pet.data

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import app.boeddha.pet.mood.MoodEngine
import app.boeddha.pet.mood.PetInputs
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import java.time.LocalDate
import java.time.LocalTime

private val Context.store: DataStore<Preferences> by preferencesDataStore(name = "boeddha")

/** Settings plus the latest numbers read from the phone. -1 means "not known". */
data class PetState(
    val name: String = "Boeddha",
    val stepGoal: Int = 8000,
    val bedtimeMinute: Int = 22 * 60,
    val wakeMinute: Int = 7 * 60,
    val pettedAt: Long = 0L,
    val steps: Int = -1,
    val screenMinutes: Int = -1,
    val dataDay: Long = -1L,
) {
    fun inputs(now: LocalTime = LocalTime.now(), nowMillis: Long = System.currentTimeMillis()): PetInputs {
        val today = dataDay == LocalDate.now().toEpochDay()
        return PetInputs(
            minuteOfDay = now.hour * 60 + now.minute,
            steps = steps.takeIf { today && it >= 0 },
            screenMinutes = screenMinutes.takeIf { today && it >= 0 },
            minutesSincePetted = if (pettedAt > 0) (nowMillis - pettedAt) / 60_000 else null,
            stepGoal = stepGoal,
            bedtimeMinute = bedtimeMinute,
            wakeMinute = wakeMinute,
        )
    }

    fun mood(now: LocalTime = LocalTime.now()) = MoodEngine.decide(inputs(now))

    fun isNight(now: LocalTime = LocalTime.now()) =
        MoodEngine.isNight(now.hour * 60 + now.minute, bedtimeMinute, wakeMinute)

    /** Steps for today only; yesterday's count doesn't carry over midnight. */
    val stepsToday: Int? get() = steps.takeIf { it >= 0 && dataDay == LocalDate.now().toEpochDay() }
    val screenToday: Int? get() = screenMinutes.takeIf { it >= 0 && dataDay == LocalDate.now().toEpochDay() }
}

object PetStore {
    private val NAME = stringPreferencesKey("name")
    private val STEP_GOAL = intPreferencesKey("step_goal")
    private val BEDTIME = intPreferencesKey("bedtime_minute")
    private val WAKE = intPreferencesKey("wake_minute")
    private val PETTED_AT = longPreferencesKey("petted_at")
    private val STEPS = intPreferencesKey("steps")
    private val SCREEN = intPreferencesKey("screen_minutes")
    private val DATA_DAY = longPreferencesKey("data_day")

    fun flow(context: Context): Flow<PetState> = context.store.data.map { p ->
        val d = PetState()
        PetState(
            name = p[NAME] ?: d.name,
            stepGoal = p[STEP_GOAL] ?: d.stepGoal,
            bedtimeMinute = p[BEDTIME] ?: d.bedtimeMinute,
            wakeMinute = p[WAKE] ?: d.wakeMinute,
            pettedAt = p[PETTED_AT] ?: 0L,
            steps = p[STEPS] ?: -1,
            screenMinutes = p[SCREEN] ?: -1,
            dataDay = p[DATA_DAY] ?: -1L,
        )
    }

    suspend fun read(context: Context): PetState = flow(context).first()

    suspend fun saveSettings(context: Context, name: String, stepGoal: Int, bedtime: Int, wake: Int) {
        context.store.edit {
            it[NAME] = name.ifBlank { "Boeddha" }
            it[STEP_GOAL] = stepGoal
            it[BEDTIME] = bedtime
            it[WAKE] = wake
        }
    }

    suspend fun markPetted(context: Context) {
        context.store.edit { it[PETTED_AT] = System.currentTimeMillis() }
    }

    /**
     * Saves today's numbers. A null value means it couldn't be read just now:
     * keep today's last known value, but drop yesterday's.
     */
    suspend fun saveToday(context: Context, steps: Int?, screenMinutes: Int?) {
        val today = LocalDate.now().toEpochDay()
        context.store.edit {
            val sameDay = it[DATA_DAY] == today
            it[STEPS] = steps ?: (if (sameDay) it[STEPS] ?: -1 else -1)
            it[SCREEN] = screenMinutes ?: (if (sameDay) it[SCREEN] ?: -1 else -1)
            it[DATA_DAY] = today
        }
    }
}
