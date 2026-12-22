package com.ginqo.opsstaffing.ui

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.ginqo.opsstaffing.auth.AuthManager
import com.ginqo.opsstaffing.auth.TokenResult
import com.ginqo.opsstaffing.data.AppConfig
import com.ginqo.opsstaffing.data.AsOf
import com.ginqo.opsstaffing.data.AsOfMode
import com.ginqo.opsstaffing.data.DateColumn
import com.ginqo.opsstaffing.data.Dax
import com.ginqo.opsstaffing.data.KpiDef
import com.ginqo.opsstaffing.data.KpiFormat
import com.ginqo.opsstaffing.data.MeasureInfo
import com.ginqo.opsstaffing.data.Period
import com.ginqo.opsstaffing.data.QueryResults
import com.ginqo.opsstaffing.data.SemanticModel
import com.ginqo.opsstaffing.data.TableData
import com.ginqo.opsstaffing.data.WidgetSnapshot
import com.ginqo.opsstaffing.graph
import com.ginqo.opsstaffing.widget.updateAllWidgets
import com.ginqo.opsstaffing.work.Refresher
import com.ginqo.opsstaffing.work.RefreshWorker
import com.microsoft.identity.client.IAccount
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class SessionState(
    val account: String? = null,
    /** MSAL still has the account, but its session expired and it needs an interactive sign-in. */
    val needsReauth: Boolean = false,
    val busy: Boolean = false,
    val message: String? = null,
    val models: List<SemanticModel> = emptyList(),
    val measures: List<MeasureInfo> = emptyList(),
    val measuresError: String? = null,
    val preview: TableData? = null,
    val previewError: String? = null,
    val dateColumns: List<DateColumn> = emptyList(),
    val dateColumnsError: String? = null,
    /** Which settings card asked for the date columns, so only that card shows them. */
    val dateColumnsFor: DateColumnTarget? = null,
    val scopeColumns: List<DateColumn> = emptyList(),
    val scopeValueChoices: List<String> = emptyList(),
    /** The column [scopeValueChoices] belong to, so values of one column are never saved with another. */
    val scopeValuesFor: String = "",
    /** True when the column has more values than the list holds (see [Dax.SCOPE_VALUE_LIMIT]). */
    val scopeValuesTruncated: Boolean = false,
    val scopeError: String? = null,
)

enum class DateColumnTarget { AS_OF, PERIODS }

class MainViewModel(app: Application) : AndroidViewModel(app) {

    private val graph = app.graph
    private val repo = graph.repository
    val auth: AuthManager = graph.auth

    val config: StateFlow<AppConfig?> = repo.config.stateIn(viewModelScope, SharingStarted.Eagerly, null)
    val snapshot: StateFlow<WidgetSnapshot> = repo.snapshot.stateIn(viewModelScope, SharingStarted.Eagerly, WidgetSnapshot())

    private val _session = MutableStateFlow(SessionState())
    val session: StateFlow<SessionState> = _session.asStateFlow()

    /** How many actions are running. The UI is busy while this is above zero. */
    private var busyCount = 0

    /** Re-reads the signed-in account. The activity calls this on resume, for example after a sign-in finished in the background. */
    fun reloadAccount() {
        viewModelScope.launch {
            val account = auth.currentAccount()?.username
            _session.update { it.copy(account = account, needsReauth = if (account == null) false else it.needsReauth) }
        }
    }

    fun dismissMessage() = _session.update { it.copy(message = null) }

    /**
     * Runs the interactive sign-in. [interactive] runs in the activity's scope (see MainActivity),
     * so the view model never holds on to the activity.
     */
    suspend fun signIn(interactive: suspend () -> IAccount) = busy {
        val account = interactive()
        _session.update { it.copy(account = account.username, needsReauth = false, message = "Signed in as ${account.username}") }
        RefreshWorker.schedule(getApplication(), repo.currentConfig().refreshMinutes)
        refreshAfterChange()
    }

    fun signOut() = launchBusy {
        graph.refresher.signOut()
        _session.update { SessionState(message = "Signed out. Cached data was cleared.") }
    }

    /** Saves the Entra app registration details. Changing them signs out the current account first. */
    fun saveAuth(clientId: String, tenant: String) = launchBusy {
        val cfg = repo.currentConfig()
        val newClientId = clientId.trim()
        val newTenant = tenant.trim()
        if (cfg.clientId.trim() == newClientId && cfg.tenant.trim() == newTenant) return@launchBusy
        if (!AuthManager.isValidClientId(newClientId)) {
            _session.update { it.copy(message = "The client ID should be a GUID, like 1b2c3d4e-...") }
            return@launchBusy
        }
        if (auth.currentAccount() != null) graph.refresher.signOut()
        repo.updateConfig { it.copy(clientId = newClientId, tenant = newTenant) }
        _session.update { SessionState(message = "App registration saved. Now sign in.") }
    }

    /**
     * Saves the workspace and model. If [modelId] is given, it's used as is. This is needed by users with
     * only a direct Build share on the model, who can't list the workspace's models.
     */
    fun saveModel(workspaceId: String, modelName: String, modelId: String) = launchBusy {
        val before = repo.currentConfig()
        val after = repo.updateConfig {
            it.copy(workspaceId = workspaceId.trim(), modelName = modelName.trim(), semanticModelId = modelId.trim())
        }
        val modelChanged = before.workspaceId != after.workspaceId || before.semanticModelId != after.semanticModelId ||
            before.modelName != after.modelName
        if (modelChanged) clearCachedData()
        _session.update { it.copy(measures = emptyList(), measuresError = null) }
        val token = tokenOrMessage() ?: return@launchBusy
        val id = graph.refresher.resolveModelId(token, repo.currentConfig())
        _session.update { it.copy(message = "Connected to \"${after.modelName}\" ($id)") }
        if (modelChanged) refreshAfterChange()
    }

    fun loadModels() = launchBusy {
        val token = tokenOrMessage() ?: return@launchBusy
        val models = graph.powerBi.listSemanticModels(token, repo.currentConfig().workspaceId)
        _session.update { it.copy(models = models, message = if (models.isEmpty()) "No semantic models visible in this workspace" else null) }
    }

    fun pickModel(model: SemanticModel) = launchBusy {
        repo.updateConfig { it.copy(modelName = model.name, semanticModelId = model.id) }
        clearCachedData()
        _session.update { it.copy(models = emptyList(), measures = emptyList(), message = "Using \"${model.name}\"") }
        refreshAfterChange()
    }

    /** Lists the model's measures with INFO.VIEW.MEASURES(), so the user can tap one to make it a KPI. */
    fun loadMeasures() = launchBusy {
        val token = tokenOrMessage() ?: return@launchBusy
        val cfg = repo.currentConfig()
        val modelId = graph.refresher.resolveModelId(token, cfg)
        val result = runCatching { graph.powerBi.executeQuery(token, cfg.workspaceId, modelId, Dax.LIST_MEASURES) }
        result.onSuccess { t ->
            val measures = QueryResults.measures(t)
            _session.update {
                it.copy(measures = measures, measuresError = if (measures.isEmpty()) "The model has no visible measures." else null)
            }
        }.onFailure { e ->
            if (e is CancellationException) throw e
            _session.update {
                it.copy(
                    measures = emptyList(),
                    measuresError = "Couldn't list measures (${e.message}). You can still type a measure name, e.g. [Open Roles].",
                )
            }
        }
    }

    fun addKpi(label: String, expression: String) = launchBusy {
        if (expression.isBlank()) return@launchBusy
        repo.updateConfig { c ->
            val kpi = KpiDef(label.ifBlank { expression.trim().trim('[', ']') }.trim(), expression.trim())
            if (c.kpis.size >= AppConfig.MAX_KPIS || kpi in c.kpis) c else c.copy(kpis = c.kpis + kpi)
        }
        refreshAfterChange()
    }

    /** Adds a measure as a KPI. Its format string, if any, is applied with FORMAT so the widget shows 87% rather than 0.87. */
    fun addMeasureAsKpi(m: MeasureInfo) = addKpi(m.name, Dax.measureKpiExpression(m.name, m.formatString))

    /** Removes a KPI by value, not by position, so a double tap or a concurrent change can't remove the wrong one. */
    fun removeKpi(kpi: KpiDef) = launchBusy {
        repo.updateConfig { c -> c.copy(kpis = c.kpis - kpi) }
        repo.updateSnapshot { s ->
            val i = s.kpiSource.indexOf(kpi)
            if (i < 0 || s.kpis.size != s.kpiSource.size) s
            else s.copy(kpis = s.kpis.filterIndexed { j, _ -> j != i }, kpiSource = s.kpiSource - kpi)
        }
        updateAllWidgets(getApplication())
        refreshAfterChange()
    }

    fun saveTable(title: String, query: String, maxRows: Int) = launchBusy {
        val q = query.trim()
        repo.updateConfig { it.copy(tableTitle = title.trim(), tableQuery = q, tableMaxRows = maxRows.coerceIn(1, 50)) }
        // Don't show the old query's rows under the new settings while the new query runs.
        repo.updateSnapshot { s -> if (s.tableSource == q) s else s.copy(table = null, tableSource = "", tableError = null, tableAsOf = "") }
        updateAllWidgets(getApplication())
        refreshAfterChange()
        _session.update { it.copy(message = "Table widget saved") }
    }

    /** Runs any DAX query and shows the first rows. Use it to test a query before saving. */
    fun preview(query: String) = launchBusy {
        _session.update { it.copy(preview = null, previewError = null) }
        val token = tokenOrMessage() ?: return@launchBusy
        val cfg = repo.currentConfig()
        val modelId = graph.refresher.resolveModelId(token, cfg)
        val dax = Dax.substituteAsOf(query.trim(), AsOf.resolve(cfg))
        runCatching { graph.powerBi.executeQuery(token, cfg.workspaceId, modelId, dax) }
            .onSuccess { t -> _session.update { it.copy(preview = t.toTableData(20)) } }
            .onFailure { e ->
                if (e is CancellationException) throw e
                _session.update { it.copy(previewError = e.message) }
            }
    }

    /** Saves the as-of date settings, clears data computed for the old date, and refreshes. */
    fun saveAsOf(mode: AsOfMode, monthsBack: Int, fixedDate: String, column: String) = launchBusy {
        if (mode == AsOfMode.FIXED && AsOf.parseOrNull(fixedDate) == null) {
            _session.update { it.copy(message = "Enter the fixed date as YYYY-MM-DD, e.g. 2026-05-18") }
            return@launchBusy
        }
        val before = repo.currentConfig()
        val after = repo.updateConfig {
            it.copy(
                asOfMode = mode,
                asOfMonthsBack = monthsBack.coerceIn(0, 120),
                asOfFixedDate = fixedDate.trim(),
                asOfColumn = column.trim(),
            )
        }
        if (before.asOfSettings != after.asOfSettings) {
            clearCachedData()
            refreshAfterChange()
        }
        val label = AsOf.resolve(after)?.let { "As-of date: ${AsOf.label(it)}" } ?: "As-of date turned off"
        _session.update { it.copy(message = label) }
    }

    /** Saves the to-date period settings (WTD/MTD/QTD/YTD) and refreshes when the results change. */
    fun savePeriods(column: String, weekStart: String, defaultPeriod: Period) = launchBusy {
        val before = repo.currentConfig()
        val after = repo.updateConfig {
            it.copy(periodColumn = column.trim(), weekStart = weekStart, defaultPeriod = defaultPeriod)
        }
        if (before.asOfSettings != after.asOfSettings) {
            clearCachedData()
            refreshAfterChange()
        } else {
            updateAllWidgets(getApplication())
        }
        _session.update {
            it.copy(message = if (after.periodsEnabled) "Periods saved" else "Periods turned off")
        }
    }

    /** Turns the KPI widget's trend lines on or off. Turning them on fetches them straight away. */
    fun setShowTrends(show: Boolean) = launchBusy {
        repo.updateConfig { it.copy(showTrends = show) }
        if (show) refreshAfterChange() else updateAllWidgets(getApplication())
    }

    /** Lists the model's text columns, to pick the scope column (e.g. the one holding "EMS Operations"). */
    fun loadScopeColumns() = launchBusy {
        _session.update { it.copy(scopeColumns = emptyList(), scopeError = null) }
        val token = tokenOrMessage() ?: return@launchBusy
        val cfg = repo.currentConfig()
        val modelId = graph.refresher.resolveModelId(token, cfg)
        val columns = try {
            QueryResults.textColumns(graph.powerBi.executeQuery(token, cfg.workspaceId, modelId, Dax.LIST_COLUMNS_INFO))
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            runCatching {
                QueryResults.allColumns(graph.powerBi.executeQuery(token, cfg.workspaceId, modelId, Dax.LIST_COLUMNS))
            }.getOrElse { e2 ->
                if (e2 is CancellationException) throw e2
                _session.update { it.copy(scopeError = "Couldn't list columns: ${e2.message}") }
                return@launchBusy
            }
        }
        _session.update { it.copy(scopeColumns = columns, scopeError = if (columns.isEmpty()) "No text columns found." else null) }
    }

    /** Loads the distinct values of the chosen scope column, to tick the ones to keep. */
    fun loadScopeValues(column: String) {
        // Only the latest request counts: a slower answer for an earlier column must not replace it.
        scopeValuesJob?.cancel()
        _session.update { it.copy(scopeValueChoices = emptyList(), scopeValuesFor = column, scopeValuesTruncated = false, scopeError = null) }
        if (column.isBlank()) return
        scopeValuesJob = viewModelScope.launch { busy { fetchScopeValues(column) } }
    }

    private var scopeValuesJob: Job? = null

    private suspend fun fetchScopeValues(column: String) {
        val token = tokenOrMessage() ?: return
        val cfg = repo.currentConfig()
        val modelId = graph.refresher.resolveModelId(token, cfg)
        runCatching { graph.powerBi.executeQuery(token, cfg.workspaceId, modelId, Dax.distinctValuesQuery(column)) }
            .onSuccess { t ->
                val values = QueryResults.distinctLiterals(t)
                _session.update {
                    if (it.scopeValuesFor != column) it
                    else it.copy(
                        scopeValueChoices = values,
                        scopeValuesTruncated = t.rows.size >= Dax.SCOPE_VALUE_LIMIT,
                        scopeError = if (values.isEmpty()) "That column has no values." else null,
                    )
                }
            }
            .onFailure { e ->
                if (e is CancellationException) throw e
                _session.update { if (it.scopeValuesFor != column) it else it.copy(scopeError = "Couldn't load values: ${e.message}") }
            }
    }

    /** Saves the scope filter. Empty values turn it off. Cached numbers for the old scope are cleared. */
    fun saveScope(column: String, values: List<String>) = launchBusy {
        val before = repo.currentConfig()
        val after = repo.updateConfig { it.copy(scopeColumn = column.trim(), scopeValues = values) }
        if (before.asOfSettings != after.asOfSettings) {
            clearCachedData()
            refreshAfterChange()
        }
        _session.update { it.copy(message = after.scopeLabel?.let { l -> "Scope: $l" } ?: "Scope filter turned off") }
    }

    /** Turns the period switch on or off for one KPI, e.g. off for a point-in-time headcount. */
    fun setKpiUsesPeriods(kpi: KpiDef, use: Boolean) = launchBusy {
        repo.updateConfig { c -> c.copy(kpis = c.kpis.map { if (it == kpi) it.copy(usePeriods = use) else it }) }
        refreshAfterChange()
    }

    /** Finds the model's date columns, so the user can pick the one that carries the "current date". */
    fun loadDateColumns(target: DateColumnTarget) = launchBusy {
        _session.update { it.copy(dateColumns = emptyList(), dateColumnsError = null, dateColumnsFor = target) }
        val token = tokenOrMessage() ?: return@launchBusy
        val cfg = repo.currentConfig()
        val modelId = graph.refresher.resolveModelId(token, cfg)
        val columns = try {
            QueryResults.dateColumns(graph.powerBi.executeQuery(token, cfg.workspaceId, modelId, Dax.LIST_COLUMNS_INFO))
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            // Fall back to column names when the INFO functions aren't allowed.
            runCatching {
                QueryResults.dateColumnsByName(graph.powerBi.executeQuery(token, cfg.workspaceId, modelId, Dax.LIST_COLUMNS))
            }.getOrElse { e2 ->
                if (e2 is CancellationException) throw e2
                _session.update { it.copy(dateColumns = emptyList(), dateColumnsFor = target, dateColumnsError = "Couldn't list columns: ${e2.message}") }
                return@launchBusy
            }
        }
        _session.update {
            it.copy(
                dateColumns = columns, dateColumnsFor = target,
                dateColumnsError = if (columns.isEmpty()) "No date columns found." else null,
            )
        }
    }

    fun setRefreshMinutes(minutes: Int) = launchBusy {
        repo.updateConfig { it.copy(refreshMinutes = minutes) }
        RefreshWorker.schedule(getApplication(), minutes, replace = true)
    }

    fun refreshNow() = launchBusy { refresh(quiet = false) }

    /** Changes how a KPI's number is shown, then reloads, because the model is asked for a different value. */
    fun setKpiFormat(kpi: KpiDef, format: KpiFormat) = launchBusy {
        repo.updateConfig { c -> c.copy(kpis = c.kpis.map { if (it == kpi) it.copy(numberFormat = format) else it }) }
        refresh(quiet = true)
    }

    /**
     * After a settings change: reload straight away, here in the app, so the Overview is up to date even when no
     * widget is placed (the background worker only runs for widgets). Refresher.refresh also redraws the widgets.
     */
    private suspend fun refreshAfterChange() = refresh(quiet = true)

    private var lastAutoRefresh = 0L
    /** The KPI list the last automatic refresh ran for, so a list that keeps failing isn't retried on every resume. */
    private var lastAutoKpis: List<KpiDef>? = null

    /**
     * Called when the app comes to the front: reloads the numbers if they're older than the refresh interval
     * or were computed for other KPIs, so the Overview isn't stale. Quiet unless it fails.
     */
    fun refreshIfStale() {
        viewModelScope.launch {
            val cfg = repo.currentConfig()
            if (!cfg.hasWidgetContent || cfg.workspaceId.isBlank() || auth.currentAccount() == null) return@launch
            val snap = repo.currentSnapshot()
            val now = System.currentTimeMillis()
            val updated = maxOf(snap.kpisUpdatedAt, snap.tableUpdatedAt)
            val otherKpis = cfg.kpis.isNotEmpty() && snap.kpiSource != cfg.kpis && cfg.kpis != lastAutoKpis
            val stale = now - updated > cfg.refreshMinutes * 60_000L || otherKpis
            // At most once a minute, so a failing refresh isn't retried on every return to the app.
            if (!stale || now - lastAutoRefresh < 60_000L) return@launch
            lastAutoRefresh = now
            lastAutoKpis = cfg.kpis
            busy { refresh(quiet = true) }
        }
    }

    private suspend fun refresh(quiet: Boolean) {
        val result = graph.refresher.refresh()
        val message = when (result.outcome) {
            Refresher.Outcome.SUCCESS -> result.message?.let { "Refreshed, with problems: $it" } ?: if (quiet) null else "Refreshed"
            else -> result.message ?: "Refresh failed"
        }
        if (result.outcome == Refresher.Outcome.FAILED && auth.currentAccount() != null &&
            snapshot.value.status == WidgetSnapshot.Status.SIGN_IN_REQUIRED
        ) {
            _session.update { it.copy(needsReauth = true) }
        }
        if (message != null) _session.update { it.copy(message = message) }
    }

    private suspend fun clearCachedData() {
        repo.updateSnapshot {
            it.copy(
                kpis = emptyList(), kpiSource = emptyList(), kpiError = null, kpiAsOf = "",
                table = null, tableSource = "", tableError = null, tableAsOf = "",
            )
        }
        updateAllWidgets(getApplication())
    }

    private suspend fun tokenOrMessage(): String? = when (val t = auth.acquireTokenSilently()) {
        is TokenResult.Success -> t.accessToken
        is TokenResult.SignInRequired -> {
            // MSAL may still hold the account (expired session). Keep it, and offer "Sign in again" instead.
            val account = auth.currentAccount()?.username
            _session.update {
                it.copy(
                    account = account,
                    needsReauth = account != null,
                    message = if (account != null) "Your session expired. Sign in again." else "Please sign in first.",
                )
            }
            null
        }
        is TokenResult.Failure -> {
            _session.update { it.copy(message = "Couldn't get a token: ${t.message}") }
            null
        }
    }

    private fun launchBusy(block: suspend () -> Unit) {
        viewModelScope.launch { busy(block) }
    }

    private suspend fun busy(block: suspend () -> Unit) {
        busyCount++
        _session.update { it.copy(busy = true) }
        try {
            block()
        } catch (e: AuthManager.SignInCancelledException) {
            _session.update { it.copy(message = "Sign-in cancelled") }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            _session.update { it.copy(message = e.message ?: e.javaClass.simpleName) }
        } finally {
            busyCount--
            _session.update { it.copy(busy = busyCount > 0) }
        }
    }

    init {
        reloadAccount()
    }
}
