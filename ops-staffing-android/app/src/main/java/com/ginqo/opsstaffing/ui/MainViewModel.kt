package com.ginqo.opsstaffing.ui

import android.app.Activity
import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.ginqo.opsstaffing.auth.AuthManager
import com.ginqo.opsstaffing.auth.TokenResult
import com.ginqo.opsstaffing.data.AppConfig
import com.ginqo.opsstaffing.data.Dax
import com.ginqo.opsstaffing.data.KpiDef
import com.ginqo.opsstaffing.data.MeasureInfo
import com.ginqo.opsstaffing.data.QueryResults
import com.ginqo.opsstaffing.data.SemanticModel
import com.ginqo.opsstaffing.data.TableData
import com.ginqo.opsstaffing.data.WidgetSnapshot
import com.ginqo.opsstaffing.graph
import com.ginqo.opsstaffing.widget.updateAllWidgets
import com.ginqo.opsstaffing.work.RefreshWorker
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class SessionState(
    val account: String? = null,
    val busy: Boolean = false,
    val message: String? = null,
    val models: List<SemanticModel> = emptyList(),
    val measures: List<MeasureInfo> = emptyList(),
    val measuresError: String? = null,
    val preview: TableData? = null,
    val previewError: String? = null,
)

class MainViewModel(app: Application) : AndroidViewModel(app) {

    private val graph = app.graph
    private val repo = graph.repository
    val auth: AuthManager = graph.auth

    val config: StateFlow<AppConfig?> = repo.config.stateIn(viewModelScope, SharingStarted.Eagerly, null)
    val snapshot: StateFlow<WidgetSnapshot> = repo.snapshot.stateIn(viewModelScope, SharingStarted.Eagerly, WidgetSnapshot())

    private val _session = MutableStateFlow(SessionState())
    val session: StateFlow<SessionState> = _session.asStateFlow()

    init {
        viewModelScope.launch { _session.update { it.copy(account = auth.currentAccount()?.username) } }
    }

    fun dismissMessage() = _session.update { it.copy(message = null) }

    fun signIn(activity: Activity) = launchBusy {
        val account = auth.signIn(activity, loginHint = null)
        _session.update { it.copy(account = account.username, message = "Signed in as ${account.username}") }
        RefreshWorker.schedule(getApplication(), repo.currentConfig().refreshMinutes)
        RefreshWorker.refreshNow(getApplication())
    }

    fun signOut() = launchBusy {
        auth.signOut()
        RefreshWorker.cancelAll(getApplication())
        repo.saveSnapshot(WidgetSnapshot(status = WidgetSnapshot.Status.SIGN_IN_REQUIRED))
        updateAllWidgets(getApplication())
        _session.update { SessionState(message = "Signed out. Cached data was cleared.") }
    }

    fun saveModel(workspaceId: String, modelName: String) = launchBusy {
        repo.updateConfig { it.copy(workspaceId = workspaceId.trim(), modelName = modelName.trim()) }
        _session.update { it.copy(measures = emptyList(), measuresError = null) }
        val token = tokenOrMessage() ?: return@launchBusy
        val id = graph.refresher.resolveModelId(token, repo.currentConfig())
        _session.update { it.copy(message = "Connected to \"${modelName.trim()}\" ($id)") }
    }

    fun loadModels() = launchBusy {
        val token = tokenOrMessage() ?: return@launchBusy
        val models = graph.powerBi.listSemanticModels(token, repo.currentConfig().workspaceId)
        _session.update { it.copy(models = models, message = if (models.isEmpty()) "No semantic models visible in this workspace" else null) }
    }

    fun pickModel(model: SemanticModel) = launchBusy {
        repo.updateConfig { it.copy(modelName = model.name, semanticModelId = model.id) }
        _session.update { it.copy(models = emptyList(), measures = emptyList(), message = "Using \"${model.name}\"") }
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
            if (c.kpis.size >= AppConfig.MAX_KPIS) c
            else c.copy(kpis = c.kpis + KpiDef(label.ifBlank { expression.trim().trim('[', ']') }.trim(), expression.trim()))
        }
        RefreshWorker.refreshNow(getApplication())
    }

    fun addMeasureAsKpi(m: MeasureInfo) = addKpi(m.name, Dax.measureRef(m.name))

    fun removeKpi(index: Int) = launchBusy {
        repo.updateConfig { c -> c.copy(kpis = c.kpis.filterIndexed { i, _ -> i != index }) }
        repo.updateSnapshot { s -> s.copy(kpis = s.kpis.filterIndexed { i, _ -> i != index }) }
        updateAllWidgets(getApplication())
    }

    fun saveTable(title: String, query: String, maxRows: Int) = launchBusy {
        repo.updateConfig { it.copy(tableTitle = title.trim(), tableQuery = query.trim(), tableMaxRows = maxRows.coerceIn(1, 50)) }
        RefreshWorker.refreshNow(getApplication())
        _session.update { it.copy(message = "Table widget saved") }
    }

    /** Runs any DAX query and shows the first rows. Use it to test a query before saving. */
    fun preview(query: String) = launchBusy {
        _session.update { it.copy(preview = null, previewError = null) }
        val token = tokenOrMessage() ?: return@launchBusy
        val cfg = repo.currentConfig()
        val modelId = graph.refresher.resolveModelId(token, cfg)
        runCatching { graph.powerBi.executeQuery(token, cfg.workspaceId, modelId, query.trim()) }
            .onSuccess { t -> _session.update { it.copy(preview = t.toTableData(20)) } }
            .onFailure { e -> _session.update { it.copy(previewError = e.message) } }
    }

    fun setRefreshMinutes(minutes: Int) = launchBusy {
        repo.updateConfig { it.copy(refreshMinutes = minutes) }
        RefreshWorker.schedule(getApplication(), minutes, replace = true)
    }

    fun refreshNow() = launchBusy {
        when (graph.refresher.refresh()) {
            com.ginqo.opsstaffing.work.Refresher.Outcome.SUCCESS -> _session.update { it.copy(message = "Widgets refreshed") }
            else -> _session.update { it.copy(message = snapshot.value.statusMessage ?: "Refresh failed") }
        }
    }

    private suspend fun tokenOrMessage(): String? = when (val t = auth.acquireTokenSilently()) {
        is TokenResult.Success -> t.accessToken
        is TokenResult.SignInRequired -> {
            _session.update { it.copy(account = null, message = "Please sign in first (${t.reason})") }
            null
        }
        is TokenResult.Failure -> {
            _session.update { it.copy(message = "Couldn't get a token: ${t.message}") }
            null
        }
    }

    private fun launchBusy(block: suspend () -> Unit) {
        viewModelScope.launch {
            _session.update { it.copy(busy = true) }
            try {
                block()
            } catch (e: AuthManager.SignInCancelledException) {
                _session.update { it.copy(message = "Sign-in cancelled") }
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                _session.update { it.copy(message = e.message ?: e.javaClass.simpleName) }
            } finally {
                _session.update { it.copy(busy = false) }
            }
        }
    }
}
