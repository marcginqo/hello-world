package com.ginqo.opsstaffing.data

import android.content.Context
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.ginqo.opsstaffing.BuildConfig
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.serialization.json.Json

private val Context.dataStore by preferencesDataStore(name = "ops_staffing")

/** Stores the app's settings and the last widget snapshot. One instance per process (see [com.ginqo.opsstaffing.OpsStaffingApp]). */
class Repository(context: Context) {

    private val store = context.applicationContext.dataStore
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }

    private val defaultConfig = AppConfig(
        clientId = BuildConfig.ENTRA_CLIENT_ID,
        tenant = BuildConfig.ENTRA_TENANT,
        workspaceId = BuildConfig.DEFAULT_WORKSPACE_ID,
        modelName = BuildConfig.DEFAULT_MODEL_NAME,
        semanticModelId = BuildConfig.DEFAULT_SEMANTIC_MODEL_ID,
    )

    val config: Flow<AppConfig> = store.data
        .map { prefs -> prefs[CONFIG]?.let { decodeOrNull<AppConfig>(it) } ?: defaultConfig }
        .distinctUntilChanged()

    val snapshot: Flow<WidgetSnapshot> = store.data
        .map { prefs -> prefs[SNAPSHOT]?.let { decodeOrNull<WidgetSnapshot>(it) } ?: WidgetSnapshot() }
        .distinctUntilChanged()

    suspend fun currentConfig(): AppConfig = config.first()

    suspend fun currentSnapshot(): WidgetSnapshot = snapshot.first()

    /** Changes the settings in one step. Changing the workspace or model name clears the looked-up model ID. */
    suspend fun updateConfig(transform: (AppConfig) -> AppConfig): AppConfig {
        var result = defaultConfig
        store.edit { prefs ->
            val old = prefs[CONFIG]?.let { decodeOrNull<AppConfig>(it) } ?: defaultConfig
            var new = transform(old)
            if (new.workspaceId.trim() != old.workspaceId.trim() || new.modelName.trim() != old.modelName.trim()) {
                if (new.semanticModelId == old.semanticModelId) new = new.copy(semanticModelId = "")
            }
            prefs[CONFIG] = json.encodeToString(AppConfig.serializer(), new)
            result = new
        }
        return result
    }

    suspend fun saveSnapshot(snapshot: WidgetSnapshot) {
        store.edit { it[SNAPSHOT] = json.encodeToString(WidgetSnapshot.serializer(), snapshot) }
    }

    suspend fun updateSnapshot(transform: (WidgetSnapshot) -> WidgetSnapshot) {
        store.edit { prefs ->
            val old = prefs[SNAPSHOT]?.let { decodeOrNull<WidgetSnapshot>(it) } ?: WidgetSnapshot()
            prefs[SNAPSHOT] = json.encodeToString(WidgetSnapshot.serializer(), transform(old))
        }
    }

    private inline fun <reified T> decodeOrNull(text: String): T? =
        runCatching { json.decodeFromString<T>(text) }.getOrNull()

    private companion object {
        val CONFIG = stringPreferencesKey("config_json")
        val SNAPSHOT = stringPreferencesKey("snapshot_json")
    }
}
