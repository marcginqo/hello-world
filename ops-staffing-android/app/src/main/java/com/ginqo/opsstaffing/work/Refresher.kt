package com.ginqo.opsstaffing.work

import android.content.Context
import com.ginqo.opsstaffing.auth.AuthManager
import com.ginqo.opsstaffing.auth.TokenResult
import com.ginqo.opsstaffing.data.AppConfig
import com.ginqo.opsstaffing.data.Dax
import com.ginqo.opsstaffing.data.KpiValue
import com.ginqo.opsstaffing.data.PowerBiClient
import com.ginqo.opsstaffing.data.PowerBiQueryException
import com.ginqo.opsstaffing.data.QueryResults
import com.ginqo.opsstaffing.data.QueryTable
import com.ginqo.opsstaffing.data.Repository
import com.ginqo.opsstaffing.data.WidgetSnapshot
import com.ginqo.opsstaffing.data.WidgetSnapshot.Status
import com.ginqo.opsstaffing.widget.updateAllWidgets
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.io.IOException

/**
 * Fetches fresh numbers and saves them for the widgets. The background worker and the app's
 * "Refresh widgets now" button both call it. A mutex stops two refreshes from running at once.
 */
class Refresher(
    private val context: Context,
    private val repository: Repository,
    private val auth: AuthManager,
    private val powerBi: PowerBiClient,
) {
    private val mutex = Mutex()

    enum class Outcome { SUCCESS, RETRY, FAILED }

    suspend fun refresh(now: () -> Long = System::currentTimeMillis): Outcome = mutex.withLock {
        val outcome = doRefresh(now)
        updateAllWidgets(context)
        outcome
    }

    private suspend fun doRefresh(now: () -> Long): Outcome {
        val config = repository.currentConfig()
        if (!config.hasWidgetContent || config.workspaceId.isBlank()) {
            repository.updateSnapshot {
                it.copy(status = Status.NOT_CONFIGURED, statusMessage = "Open the app to choose what to show")
            }
            return Outcome.SUCCESS
        }

        val token = when (val t = auth.acquireTokenSilently()) {
            is TokenResult.Success -> t.accessToken
            is TokenResult.SignInRequired -> {
                repository.updateSnapshot { it.copy(status = Status.SIGN_IN_REQUIRED, statusMessage = "Tap to sign in") }
                return Outcome.FAILED
            }
            is TokenResult.Failure -> {
                repository.updateSnapshot { it.copy(status = Status.ERROR, statusMessage = t.message) }
                return Outcome.RETRY
            }
        }

        return try {
            val modelId = resolveModelId(token, config)
            val kpiResult = if (config.kpis.isEmpty()) null else runCatching { fetchKpis(token, config, modelId) }
            val tableResult = if (config.tableQuery.isBlank()) null else runCatching {
                powerBi.executeQuery(token, config.workspaceId, modelId, config.tableQuery)
                    .toTableData(config.tableMaxRows)
            }

            // A network failure in either query means the whole refresh is worth retrying.
            val ioError = listOfNotNull(kpiResult?.exceptionOrNull(), tableResult?.exceptionOrNull())
                .firstOrNull { it is IOException }
            if (ioError != null) throw ioError
            // A 401 from the API means the cached token is no good. Report it like any other auth error.
            val authError = listOfNotNull(kpiResult?.exceptionOrNull(), tableResult?.exceptionOrNull())
                .filterIsInstance<PowerBiQueryException>().firstOrNull { it.httpCode == 401 }
            if (authError != null) throw authError

            repository.updateSnapshot { old ->
                val anySuccess = (kpiResult?.isSuccess == true) || (tableResult?.isSuccess == true)
                old.copy(
                    kpis = kpiResult?.getOrNull() ?: if (config.kpis.isEmpty()) emptyList() else old.kpis,
                    kpiError = kpiResult?.exceptionOrNull()?.let(::friendly),
                    table = tableResult?.getOrNull() ?: if (config.tableQuery.isBlank()) null else old.table,
                    tableError = tableResult?.exceptionOrNull()?.let(::friendly),
                    updatedAt = if (anySuccess) now() else old.updatedAt,
                    status = if (anySuccess) Status.OK else Status.ERROR,
                    statusMessage = if (anySuccess) null else "Query failed. Open the app for details",
                )
            }
            Outcome.SUCCESS
        } catch (e: IOException) {
            repository.updateSnapshot { it.copy(status = Status.ERROR, statusMessage = "Offline. Showing the last data") }
            Outcome.RETRY
        } catch (e: PowerBiQueryException) {
            repository.updateSnapshot { it.copy(status = Status.ERROR, statusMessage = e.message) }
            if (e.httpCode == 429 || (e.httpCode ?: 0) >= 500) Outcome.RETRY else Outcome.FAILED
        }
    }

    /** Fetches every KPI in a single query. If that query fails, each KPI runs on its own so one bad expression can't blank the rest. */
    private suspend fun fetchKpis(token: String, config: AppConfig, modelId: String): List<KpiValue> {
        val table = try {
            powerBi.executeQuery(token, config.workspaceId, modelId, Dax.kpiQuery(config.kpis))
        } catch (e: PowerBiQueryException) {
            if (e.httpCode != null && e.httpCode != 400) throw e
            if (config.kpis.size == 1) throw e
            return config.kpis.map { kpi ->
                val single = runCatching {
                    powerBi.executeQuery(token, config.workspaceId, modelId, Dax.singleKpiQuery(kpi))
                }
                single.exceptionOrNull()?.let { if (it is IOException) throw it }
                KpiValue(kpi.label, single.getOrNull()?.let { valueAt(it, 0) } ?: "⚠")
            }
        }
        return config.kpis.mapIndexed { i, kpi -> KpiValue(kpi.label, valueAt(table, i)) }
    }

    private fun valueAt(table: QueryTable, index: Int): String =
        QueryResults.format(table.cell(0, Dax.kpiColumn(index)))

    /** Looks up the semantic model ID from its name once, then saves it. */
    suspend fun resolveModelId(token: String, config: AppConfig): String {
        if (config.semanticModelId.isNotBlank()) return config.semanticModelId
        val models = powerBi.listSemanticModels(token, config.workspaceId)
        val match = models.firstOrNull { it.name.equals(config.modelName.trim(), ignoreCase = true) }
            ?: throw PowerBiQueryException(
                "No semantic model named \"${config.modelName}\" in this workspace. " +
                    "Found: " + models.joinToString { it.name }.ifEmpty { "none" }
            )
        repository.updateConfig { c ->
            if (c.workspaceId == config.workspaceId && c.modelName == config.modelName) c.copy(semanticModelId = match.id) else c
        }
        return match.id
    }

    private fun friendly(t: Throwable): String = t.message ?: t.javaClass.simpleName
}
