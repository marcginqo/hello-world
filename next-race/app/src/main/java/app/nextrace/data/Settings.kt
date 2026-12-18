package app.nextrace.data

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.core.stringSetPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import app.nextrace.calendar.ReminderGroup
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map

private val Context.store: DataStore<Preferences> by preferencesDataStore(name = "settings")

data class ReminderSettings(
    val enabled: Boolean = true,
    val minutesBefore: Int = 15,
    val groups: Set<ReminderGroup> = setOf(ReminderGroup.SPRINT, ReminderGroup.QUALIFYING, ReminderGroup.RACE),
)

object Settings {
    val LEAD_TIMES = listOf(5, 15, 30, 60)

    private val ENABLED = booleanPreferencesKey("reminders_enabled")
    private val MINUTES = intPreferencesKey("minutes_before")
    private val GROUPS = stringSetPreferencesKey("groups")
    private val SCHEDULED = stringPreferencesKey("scheduled_ids")

    fun flow(context: Context): Flow<ReminderSettings> = context.store.data.map { p ->
        val d = ReminderSettings()
        ReminderSettings(
            enabled = p[ENABLED] ?: d.enabled,
            minutesBefore = p[MINUTES] ?: d.minutesBefore,
            groups = p[GROUPS]?.mapNotNull { n -> ReminderGroup.entries.find { it.name == n } }?.toSet() ?: d.groups,
        )
    }

    suspend fun read(context: Context) = flow(context).first()

    suspend fun save(context: Context, s: ReminderSettings) {
        context.store.edit {
            it[ENABLED] = s.enabled
            it[MINUTES] = s.minutesBefore
            it[GROUPS] = s.groups.map { g -> g.name }.toSet()
        }
    }

    /** Ids of the alarms currently set, so old ones can be cancelled before setting new ones. */
    suspend fun scheduledIds(context: Context): Set<Int> =
        context.store.data.first()[SCHEDULED]?.split(',')?.mapNotNull { it.toIntOrNull() }?.toSet() ?: emptySet()

    suspend fun setScheduledIds(context: Context, ids: Collection<Int>) {
        context.store.edit { it[SCHEDULED] = ids.joinToString(",") }
    }
}
