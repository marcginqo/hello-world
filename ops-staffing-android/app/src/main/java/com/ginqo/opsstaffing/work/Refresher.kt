package com.ginqo.opsstaffing.work

import android.content.Context
import android.util.Log
import com.ginqo.opsstaffing.auth.AuthManager
import com.ginqo.opsstaffing.auth.TokenResult
import com.ginqo.opsstaffing.data.AppConfig
import com.ginqo.opsstaffing.data.AsOfMode
import com.ginqo.opsstaffing.data.DaxContext
import com.ginqo.opsstaffing.data.KpiDef
import com.ginqo.opsstaffing.data.Period
import com.ginqo.opsstaffing.data.Periods
import com.ginqo.opsstaffing.data.Dax
import com.ginqo.opsstaffing.data.KpiFormat
import com.ginqo.opsstaffing.data.KpiValue
import com.ginqo.opsstaffing.data.PowerBiClient
import com.ginqo.opsstaffing.data.PowerBiQueryException
import com.ginqo.opsstaffing.data.QueryResults
import com.ginqo.opsstaffing.data.QueryTable
import com.ginqo.opsstaffing.data.Repository
import com.ginqo.opsstaffing.data.TableData
import com.ginqo.opsstaffing.data.WidgetSnapshot
import com.ginqo.opsstaffing.data.WidgetSnapshot.Status
import com.ginqo.opsstaffing.widget.updateAllWidgets
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.JsonNull
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.io.IOException
import java.time.LocalDate

private const val TAG = "Refresher"

/**
 * Fetches fresh numbers and saves them for the widgets. The background worker and the app's
 * "Refresh widgets now" button both call it. A mutex stops two refreshes from running at once, and
 * stops sign-out from racing with a refresh that's in progress.
 */
class Refresher(
    private val context: Context,
    private val repository: Repository,
    private val auth: AuthManager,
    private val powerBi: PowerBiClient,
) {
    private val mutex = Mutex()

    enum class Outcome { SUCCESS, NOT_CONFIGURED, RETRY, FAILED }

    /** The result of one refresh. [message] says what went wrong, if anything. */
    data class Result(val outcome: Outcome, val message: String? = null)

    suspend fun refresh(now: () -> Long = System::currentTimeMillis): Result = mutex.withLock {
        val result = doRefresh(now)
        updateAllWidgets(context)
        result
    }

    /**
     * Signs out and deletes the cached data. It takes the same lock as [refresh], so a refresh that's
     * already running finishes first and its results are then cleared, not written back afterwards.
     */
    suspend fun signOut() = mutex.withLock {
        auth.signOut()
        RefreshWorker.cancelAll(context)
        repository.saveSnapshot(WidgetSnapshot(status = Status.SIGN_IN_REQUIRED))
        updateAllWidgets(context)
    }

    private suspend fun doRefresh(now: () -> Long): Result {
        val config = repository.currentConfig()
        if (!config.hasWidgetContent || config.workspaceId.isBlank()) {
            repository.updateSnapshot {
                it.copy(status = Status.NOT_CONFIGURED, statusMessage = "Open the app to choose what to show")
            }
            return Result(Outcome.NOT_CONFIGURED, "Nothing to refresh yet. Add a KPI or a table query first.")
        }

        val token = when (val t = auth.acquireTokenSilently()) {
            is TokenResult.Success -> t.accessToken
            is TokenResult.SignInRequired -> {
                // Don't keep showing business data on the home screen once the session is gone.
                repository.saveSnapshot(WidgetSnapshot(status = Status.SIGN_IN_REQUIRED, statusMessage = t.reason))
                return Result(Outcome.FAILED, "Sign in again (${t.reason})")
            }
            is TokenResult.Failure -> {
                repository.updateSnapshot { it.copy(status = Status.ERROR, statusMessage = t.message) }
                return Result(Outcome.RETRY, t.message)
            }
        }

        // Worked out at each refresh, so a rolling as-of date moves forward by itself every day.
        val ctx = DaxContext.from(config, LocalDate.now())
        val asOf = ctx.asOf
        if (config.asOfMode == AsOfMode.FIXED && asOf == null) {
            repository.updateSnapshot { it.copy(status = Status.ERROR, statusMessage = "The fixed as-of date isn't valid") }
            return Result(Outcome.FAILED, "The fixed as-of date isn't valid. Use YYYY-MM-DD.")
        }

        return try {
            var modelId = resolveModelId(token, config)
            var fetched = fetchAll(token, config, modelId, ctx)
            // A 404 on a looked-up ID usually means the model was republished under the same name with a new ID.
            if (fetched.errors.any { it is PowerBiQueryException && it.httpCode == 404 } && config.modelName.isNotBlank()) {
                val freshId = resolveModelId(token, config.copy(semanticModelId = ""))
                if (freshId != modelId) {
                    modelId = freshId
                    fetched = fetchAll(token, config, modelId, ctx)
                }
            }

            fetched.errors.firstOrNull { it is IOException }?.let { throw it }
            fetched.errors.filterIsInstance<PowerBiQueryException>().firstOrNull { it.httpCode == 401 }?.let { throw it }

            // Settings may have changed while the queries ran. Then don't save results for the old settings.
            // The change has already queued a new refresh.
            val latest = repository.currentConfig()
            val asOfCurrent = latest.asOfSettings == config.asOfSettings
            val kpisCurrent = latest.kpis == config.kpis && asOfCurrent
            val tableCurrent = latest.tableQuery == config.tableQuery && asOfCurrent
            // Label results with the as-of date only when the date actually reached that query.
            val kpiAsOfIso = if (asOf != null &&
                (config.asOfColumn.isNotBlank() || config.kpis.any { Dax.containsAsOf(it.expression) })
            ) asOf.toString() else ""
            val tableAsOfIso = if (asOf != null && Dax.containsAsOf(config.tableQuery)) asOf.toString() else ""
            val periodsUsed = ctx.periodsEnabled && config.kpis.any { it.periodsApply }
            val periodEndIso = if (periodsUsed) ctx.periodEnd.toString() else ""
            val periodStarts = if (periodsUsed) {
                Period.entries.associateWith { Periods.start(it, ctx.periodEnd, ctx.weekStart).toString() }
            } else emptyMap()
            val time = now()

            repository.updateSnapshot { old ->
                var s = old
                if (kpisCurrent) s = when {
                    config.kpis.isEmpty() -> s.copy(
                        kpis = emptyList(), kpiSource = emptyList(), kpiError = null, kpiAsOf = "",
                        kpiPeriodEnd = "", kpiPeriodStarts = emptyMap(),
                    )
                    fetched.kpis != null -> s.copy(
                        kpis = fetched.kpis.values, kpiSource = config.kpis,
                        kpiError = fetched.kpis.error, kpisUpdatedAt = time, kpiAsOf = kpiAsOfIso,
                        kpiPeriodEnd = periodEndIso, kpiPeriodStarts = periodStarts,
                    )
                    // Keep old values (with their own as-of date) only when they came from the same KPI list.
                    old.kpiSource == config.kpis -> s.copy(kpiError = fetched.kpiError?.let(::friendly))
                    else -> s.copy(
                        kpis = emptyList(), kpiAsOf = "", kpiPeriodEnd = "", kpiPeriodStarts = emptyMap(),
                        kpiError = fetched.kpiError?.let(::friendly),
                    )
                }
                if (tableCurrent) s = when {
                    config.tableQuery.isBlank() -> s.copy(table = null, tableSource = "", tableError = null, tableAsOf = "")
                    fetched.table != null -> s.copy(
                        table = fetched.table, tableSource = config.tableQuery, tableError = null, tableUpdatedAt = time,
                        tableAsOf = tableAsOfIso,
                    )
                    old.tableSource == config.tableQuery -> s.copy(tableError = fetched.tableError?.let(::friendly))
                    else -> s.copy(table = null, tableAsOf = "", tableError = fetched.tableError?.let(::friendly))
                }
                s.copy(
                    status = if (fetched.anySuccess) Status.OK else Status.ERROR,
                    statusMessage = if (fetched.anySuccess) null else fetched.errors.firstOrNull()?.let(::friendly),
                )
            }

            val retryable = fetched.errors.any { it is PowerBiQueryException && it.isTransient }
            val message = fetched.errors.firstOrNull()?.let(::friendly) ?: fetched.kpis?.error
            when {
                retryable -> Result(Outcome.RETRY, message)
                !fetched.anySuccess -> Result(Outcome.FAILED, message)
                else -> Result(Outcome.SUCCESS, message)
            }
        } catch (e: IOException) {
            repository.updateSnapshot { it.copy(status = Status.ERROR, statusMessage = "Offline. Showing the last data") }
            Result(Outcome.RETRY, "Network error: ${e.message}")
        } catch (e: PowerBiQueryException) {
            repository.updateSnapshot { it.copy(status = Status.ERROR, statusMessage = e.message) }
            Result(if (e.isTransient) Outcome.RETRY else Outcome.FAILED, e.message)
        }
    }

    private class KpiFetch(val values: List<KpiValue>, val error: String?)

    private class Fetched(
        val kpis: KpiFetch?, val kpiError: Throwable?,
        val table: TableData?, val tableError: Throwable?,
    ) {
        val errors = listOfNotNull(kpiError, tableError)
        val anySuccess = kpis != null || table != null
    }

    private suspend fun fetchAll(token: String, config: AppConfig, modelId: String, ctx: DaxContext): Fetched {
        val asOf = ctx.asOf
        val kpi = if (config.kpis.isEmpty()) null else runCatching {
            fetchKpis(token, config, modelId, ctx).let { if (config.trendsEnabled) withTrends(token, config, modelId, ctx, it) else it }
        }
        val table = if (config.tableQuery.isBlank()) null else runCatching {
            powerBi.executeQuery(token, config.workspaceId, modelId, Dax.substituteAsOf(config.tableQuery, asOf))
                .toTableData(config.tableMaxRows, TableData.MAX_WIDGET_COLUMNS)
        }
        return Fetched(kpi?.getOrNull(), kpi?.exceptionOrNull(), table?.getOrNull(), table?.exceptionOrNull())
    }

    /**
     * Fetches every KPI in a single query. If that fails with a DAX error, each KPI runs on its own,
     * so one bad expression shows ⚠ instead of blanking the rest. Errors that affect every query
     * (auth, throttling, outages) are rethrown, never turned into ⚠.
     */
    private suspend fun fetchKpis(token: String, config: AppConfig, modelId: String, ctx: DaxContext): KpiFetch {
        val table = try {
            powerBi.executeQuery(token, config.workspaceId, modelId, Dax.kpiQuery(config.kpis, ctx))
        } catch (e: PowerBiQueryException) {
            if (!e.isQueryError || config.kpis.size == 1) throw e
            val errors = mutableListOf<String>()
            val values = config.kpis.map { kpi ->
                try {
                    val t = powerBi.executeQuery(token, config.workspaceId, modelId, Dax.singleKpiQuery(kpi, ctx))
                    kpiValue(t, 0, kpi, ctx, config.defaultPeriod)
                } catch (single: PowerBiQueryException) {
                    if (!single.isQueryError) throw single
                    errors += "${kpi.label}: ${single.message?.lineSequence()?.firstOrNull()}"
                    KpiValue(kpi.label, "⚠")
                }
            }
            return KpiFetch(values, errors.joinToString("\n").ifEmpty { null })
        }
        return KpiFetch(config.kpis.mapIndexed { i, kpi -> kpiValue(table, i, kpi, ctx, config.defaultPeriod) }, null)
    }

    /**
     * Adds the weekly trend lines, from a separate query. They're decoration: if that query fails, the KPIs are
     * still shown, without lines. Errors that affect every query (offline, auth, throttling) surface through the
     * KPI query itself.
     */
    private suspend fun withTrends(token: String, config: AppConfig, modelId: String, ctx: DaxContext, fetch: KpiFetch): KpiFetch {
        val query = Dax.trendQuery(config.kpis, ctx) { i -> fetch.values.getOrNull(i)?.display != "⚠" } ?: return fetch
        val table = try {
            powerBi.executeQuery(token, config.workspaceId, modelId, query)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w(TAG, "Trend query failed; showing KPIs without trend lines", e)
            return fetch
        }
        val values = fetch.values.mapIndexed { i, v ->
            val kpi = config.kpis.getOrNull(i)
            if (kpi == null || !Dax.hasTrend(kpi, ctx) || v.display == "⚠") v
            else v.copy(trend = (0 until Dax.TREND_WEEKS).map { w -> QueryResults.number(table.cell(0, Dax.trendColumn(i, w))) })
        }
        return KpiFetch(values, fetch.error)
    }

    /** Reads KPI [index] from a ROW() result: one value, or one per period. */
    private fun kpiValue(table: QueryTable, index: Int, kpi: KpiDef, ctx: DaxContext, defaultPeriod: Period): KpiValue {
        val periods = Dax.kpiColumns(kpi, ctx)
        fun read(column: String): String {
            val cell = table.cell(0, column)
            // Only a real number gets the app's format. Text (a FORMAT the app couldn't strip, a measure that
            // returns text, a date) is shown as the model sent it, never re-read as a number.
            val p = cell as? JsonPrimitive
            if (kpi.numberFormat != KpiFormat.MODEL && p != null && p !is JsonNull && !p.isString) {
                p.doubleOrNull?.takeIf { it.isFinite() }?.let { return kpi.numberFormat.format(it) }
            }
            // FORMAT() turns a blank into "", so show the same dash as for a real blank.
            return QueryResults.format(cell).ifEmpty { "–" }
        }
        if (periods == listOf(null)) return KpiValue(kpi.label, read(Dax.kpiColumn(index)))
        val values = periods.filterNotNull().associateWith { p -> read(Dax.kpiColumn(index, p)) }
        return KpiValue(kpi.label, values[defaultPeriod] ?: values.values.first(), values)
    }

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

/** Throttling or a server-side problem: worth retrying later. */
val PowerBiQueryException.isTransient: Boolean get() = httpCode == 429 || (httpCode ?: 0) >= 500

/** A problem with the DAX itself (HTTP 400, or an error reported inside a 200 response), not with access or the service. */
val PowerBiQueryException.isQueryError: Boolean get() = httpCode == null || httpCode == 400
