package com.ginqo.opsstaffing.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.ginqo.opsstaffing.BuildConfig
import com.ginqo.opsstaffing.data.AppConfig
import com.ginqo.opsstaffing.data.TableData
import com.ginqo.opsstaffing.data.WidgetSnapshot

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MainScreen(viewModel: MainViewModel, onSignIn: () -> Unit) {
    val config by viewModel.config.collectAsStateWithLifecycle()
    val snapshot by viewModel.snapshot.collectAsStateWithLifecycle()
    val session by viewModel.session.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }

    LaunchedEffect(session.message) {
        session.message?.let {
            snackbar.showSnackbar(it)
            viewModel.dismissMessage()
        }
    }

    Scaffold(
        topBar = { TopAppBar(title = { Text("OPS Staffing widgets") }) },
        snackbarHost = { SnackbarHost(snackbar) },
    ) { padding ->
        val cfg = config ?: return@Scaffold
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(padding),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (session.busy) item { LinearProgressIndicator(Modifier.fillMaxWidth()) }
            item { AccountCard(viewModel, session.account, onSignIn) }
            item { ModelCard(viewModel, cfg, session) }
            item { KpiCard(viewModel, cfg, session) }
            item { TableCard(viewModel, cfg, session) }
            item { RefreshCard(viewModel, cfg, snapshot) }
        }
    }
}

@Composable
private fun Section(title: String, content: @Composable ColumnScope.() -> Unit) {
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(title, style = MaterialTheme.typography.titleMedium)
            content()
        }
    }
}

@Composable
private fun AccountCard(viewModel: MainViewModel, account: String?, onSignIn: () -> Unit) = Section("1. Account") {
    val auth = viewModel.auth
    if (!auth.isConfigured) {
        Text(
            "No Entra app registration is configured. Set entra.clientId and entra.tenant in local.properties, then rebuild. See the README.",
            color = MaterialTheme.colorScheme.error,
        )
    }
    val clipboard = LocalClipboardManager.current
    Text("Redirect URI to register in Entra ID (Android platform):", style = MaterialTheme.typography.labelMedium)
    Text(
        auth.redirectUri,
        fontFamily = FontFamily.Monospace,
        style = MaterialTheme.typography.bodySmall,
        modifier = Modifier.clickable { clipboard.setText(AnnotatedString(auth.redirectUri)) },
    )
    Text("Signature hash: ${auth.signatureHash}  (tap the URI to copy it)", style = MaterialTheme.typography.bodySmall)
    HorizontalDivider()
    if (account == null) {
        Button(onClick = onSignIn, enabled = auth.isConfigured) { Text("Sign in with Microsoft") }
    } else {
        Text("Signed in as $account")
        OutlinedButton(onClick = viewModel::signOut) { Text("Sign out") }
    }
    Text("Tenant: ${BuildConfig.ENTRA_TENANT}", style = MaterialTheme.typography.bodySmall)
}

@Composable
private fun ModelCard(viewModel: MainViewModel, cfg: AppConfig, session: SessionState) = Section("2. Semantic model") {
    var workspace by rememberSaveable(cfg.workspaceId) { mutableStateOf(cfg.workspaceId) }
    var name by rememberSaveable(cfg.modelName) { mutableStateOf(cfg.modelName) }
    OutlinedTextField(
        value = workspace, onValueChange = { workspace = it },
        label = { Text("Workspace ID (the GUID after /groups/ in the Fabric URL)") },
        singleLine = true, modifier = Modifier.fillMaxWidth(),
    )
    OutlinedTextField(
        value = name, onValueChange = { name = it },
        label = { Text("Semantic model name") }, singleLine = true, modifier = Modifier.fillMaxWidth(),
    )
    Text(
        if (cfg.semanticModelId.isBlank()) "Model ID: not looked up yet" else "Model ID: ${cfg.semanticModelId}",
        style = MaterialTheme.typography.bodySmall,
    )
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Button(onClick = { viewModel.saveModel(workspace, name) }, enabled = workspace.isNotBlank() && name.isNotBlank()) {
            Text("Save & connect")
        }
        OutlinedButton(onClick = viewModel::loadModels, enabled = cfg.workspaceId.isNotBlank()) { Text("Browse models") }
    }
    session.models.forEach { m ->
        TextButton(onClick = { viewModel.pickModel(m) }) { Text(m.name) }
    }
}

@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
private fun KpiCard(viewModel: MainViewModel, cfg: AppConfig, session: SessionState) =
    Section("3. KPI widget (up to ${AppConfig.MAX_KPIS})") {
        if (cfg.kpis.isEmpty()) Text("No KPIs yet. Pick measures below, or type a DAX expression.")
        cfg.kpis.forEachIndexed { i, k ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(k.label, style = MaterialTheme.typography.bodyLarge)
                    Text(k.expression, fontFamily = FontFamily.Monospace, style = MaterialTheme.typography.bodySmall)
                }
                TextButton(onClick = { viewModel.removeKpi(i) }) { Text("Remove") }
            }
        }
        val full = cfg.kpis.size >= AppConfig.MAX_KPIS
        HorizontalDivider()
        OutlinedButton(onClick = viewModel::loadMeasures, enabled = cfg.workspaceId.isNotBlank()) { Text("Load measures from model") }
        session.measuresError?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
        if (session.measures.isNotEmpty()) {
            Text("Tap a measure to add it:", style = MaterialTheme.typography.labelMedium)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                session.measures.forEach { m ->
                    val added = cfg.kpis.any { it.expression.equals(com.ginqo.opsstaffing.data.Dax.measureRef(m.name), ignoreCase = true) }
                    FilterChip(
                        selected = added,
                        enabled = !added && !full,
                        onClick = { viewModel.addMeasureAsKpi(m) },
                        label = { Text(if (m.table.isBlank()) m.name else "${m.name} · ${m.table}") },
                    )
                }
            }
        }
        HorizontalDivider()
        var label by rememberSaveable { mutableStateOf("") }
        var expr by rememberSaveable { mutableStateOf("") }
        OutlinedTextField(label, { label = it }, label = { Text("Label") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(
            expr, { expr = it },
            label = { Text("DAX expression, e.g. [Open Roles] or FORMAT([Utilisation], \"0%\")") },
            modifier = Modifier.fillMaxWidth(),
        )
        Button(onClick = { viewModel.addKpi(label, expr); label = ""; expr = "" }, enabled = expr.isNotBlank() && !full) {
            Text("Add KPI")
        }
    }

@Composable
private fun TableCard(viewModel: MainViewModel, cfg: AppConfig, session: SessionState) = Section("4. Table widget") {
    var title by rememberSaveable(cfg.tableTitle) { mutableStateOf(cfg.tableTitle) }
    var query by rememberSaveable(cfg.tableQuery) { mutableStateOf(cfg.tableQuery) }
    var rows by rememberSaveable(cfg.tableMaxRows) { mutableStateOf(cfg.tableMaxRows.toString()) }
    OutlinedTextField(title, { title = it }, label = { Text("Title") }, singleLine = true, modifier = Modifier.fillMaxWidth())
    OutlinedTextField(
        query, { query = it },
        label = { Text("DAX query (EVALUATE ...)") },
        placeholder = { Text("EVALUATE TOPN(8, SUMMARIZECOLUMNS('Client'[Name], \"Open\", [Open Roles]), [Open], DESC)") },
        textStyle = MaterialTheme.typography.bodySmall.copy(fontFamily = FontFamily.Monospace),
        minLines = 3, modifier = Modifier.fillMaxWidth(),
    )
    OutlinedTextField(
        rows, { rows = it.filter(Char::isDigit).take(2) }, label = { Text("Max rows") }, singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.width(140.dp),
    )
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        OutlinedButton(onClick = { viewModel.preview(query) }, enabled = query.isNotBlank()) { Text("Test query") }
        Button(onClick = { viewModel.saveTable(title, query, rows.toIntOrNull() ?: 8) }) { Text("Save") }
    }
    session.previewError?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
    session.preview?.let { PreviewTable(it) }
}

@Composable
private fun PreviewTable(t: TableData) {
    if (t.rows.isEmpty()) {
        Text("The query returned no rows.")
        return
    }
    Column(Modifier.horizontalScroll(rememberScrollState())) {
        (listOf(t.columns) + t.rows).forEachIndexed { i, r ->
            Row {
                r.forEach { cell ->
                    Text(
                        cell,
                        style = if (i == 0) MaterialTheme.typography.labelMedium else MaterialTheme.typography.bodySmall,
                        modifier = Modifier.width(120.dp).padding(end = 8.dp),
                        maxLines = 1,
                    )
                }
            }
        }
    }
}

@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
private fun RefreshCard(viewModel: MainViewModel, cfg: AppConfig, snapshot: WidgetSnapshot) = Section("5. Refresh") {
    Text("Background refresh every:", style = MaterialTheme.typography.labelMedium)
    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        AppConfig.REFRESH_CHOICES.forEach { m ->
            FilterChip(
                selected = cfg.refreshMinutes == m,
                onClick = { viewModel.setRefreshMinutes(m) },
                label = { Text(if (m < 60) "$m min" else "${m / 60} h") },
            )
        }
    }
    Text(
        "Android may run background work later than scheduled to save battery. The widget's ↻ button refreshes straight away.",
        style = MaterialTheme.typography.bodySmall,
    )
    Button(onClick = viewModel::refreshNow) { Text("Refresh widgets now") }
    Spacer(Modifier.width(1.dp))
    Text("Status: ${snapshot.status}" + (snapshot.statusMessage?.let { ". $it" } ?: ""), style = MaterialTheme.typography.bodySmall)
    snapshot.kpiError?.let { Text("KPI error: $it", color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
    snapshot.tableError?.let { Text("Table error: $it", color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
    Text("Add the widgets from your home screen: long-press, then Widgets, then OPS Staffing.", style = MaterialTheme.typography.bodySmall)
}
