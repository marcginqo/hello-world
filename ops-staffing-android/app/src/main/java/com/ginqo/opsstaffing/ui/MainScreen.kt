package com.ginqo.opsstaffing.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import com.ginqo.opsstaffing.R
import com.ginqo.opsstaffing.data.KpiFormat
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import com.ginqo.opsstaffing.auth.AuthManager
import com.ginqo.opsstaffing.data.AppConfig
import com.ginqo.opsstaffing.data.AsOf
import com.ginqo.opsstaffing.data.AsOfMode
import com.ginqo.opsstaffing.data.Dax
import com.ginqo.opsstaffing.data.DaxContext
import com.ginqo.opsstaffing.data.Period
import com.ginqo.opsstaffing.data.Periods
import com.ginqo.opsstaffing.data.TableData
import com.ginqo.opsstaffing.data.WidgetSnapshot

/** The app's tabs. The four after Overview hold the settings, grouped as on the old single page. */
enum class Tab(val label: String, val icon: Int) {
    OVERVIEW("Overview", R.drawable.ic_nav_home),
    CONNECT("Connect", R.drawable.ic_nav_account),
    DATA("Data", R.drawable.ic_nav_filter),
    WIDGETS("Widgets", R.drawable.ic_nav_widgets),
    REFRESH("Refresh", R.drawable.ic_refresh),
}

@Composable
fun MainScreen(viewModel: MainViewModel, onSignIn: () -> Unit) {
    val config by viewModel.config.collectAsStateWithLifecycle()
    val snapshot by viewModel.snapshot.collectAsStateWithLifecycle()
    val session by viewModel.session.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }
    var tab by rememberSaveable { mutableStateOf(Tab.OVERVIEW) }
    // Keeps each tab's unsaved input (typed text, picked columns) while another tab is open.
    val tabState = rememberSaveableStateHolder()

    LaunchedEffect(session.message) {
        session.message?.let {
            snackbar.showSnackbar(it)
            viewModel.dismissMessage()
        }
    }

    Box(Modifier.fillMaxSize().background(Brand.background)) {
        Scaffold(
            containerColor = Color.Transparent,
            contentColor = Brand.textPrimary,
            snackbarHost = { SnackbarHost(snackbar) },
            bottomBar = {
                NavigationBar(containerColor = Brand.navBar) {
                    Tab.entries.forEach { t ->
                        NavigationBarItem(
                            selected = tab == t,
                            onClick = { tab = t },
                            icon = { Icon(painterResource(t.icon), contentDescription = null) },
                            label = { Text(t.label, maxLines = 1) },
                            colors = NavigationBarItemDefaults.colors(
                                selectedIconColor = Brand.onPillSelected,
                                selectedTextColor = Brand.pillSelected,
                                indicatorColor = Brand.pillSelected,
                                unselectedIconColor = Brand.textSecondary,
                                unselectedTextColor = Brand.textSecondary,
                            ),
                        )
                    }
                }
            },
        ) { padding ->
            val cfg = config ?: return@Scaffold
            val modifier = Modifier.padding(padding)
            tabState.SaveableStateProvider(tab.name) {
                when (tab) {
                    Tab.OVERVIEW -> OverviewScreen(viewModel, cfg, snapshot, session, onOpenTab = { tab = it }, modifier = modifier)
                    Tab.CONNECT -> SettingsTab(
                        "Connection", "Sign in, then pick the semantic model.", session.busy, modifier,
                        SettingsSection("account") { AccountCard(viewModel, cfg, session, onSignIn) },
                        SettingsSection("model") { ModelCard(viewModel, cfg, session) },
                    )
                    Tab.DATA -> SettingsTab(
                        "Data", "Which slice of the model the KPIs show: scope, date and periods.", session.busy, modifier,
                        SettingsSection("scope") { ScopeCard(viewModel, cfg, session) },
                        SettingsSection("asOf") { AsOfCard(viewModel, cfg, session) },
                        SettingsSection("periods") { PeriodsCard(viewModel, cfg, session) },
                    )
                    Tab.WIDGETS -> SettingsTab(
                        "KPIs and table", "What the widgets and the Overview show, and how numbers look.", session.busy, modifier,
                        SettingsSection("kpis") { KpiCard(viewModel, cfg, session) },
                        SettingsSection("table") { TableCard(viewModel, cfg, session) },
                    )
                    Tab.REFRESH -> SettingsTab(
                        "Refresh", "How often the widgets update, and the last result.", session.busy, modifier,
                        SettingsSection("refresh") { RefreshCard(viewModel, cfg, snapshot, session) },
                    )
                }
            }
        }
    }
}

@Composable
private fun SettingsTab(title: String, subtitle: String, busy: Boolean, modifier: Modifier, vararg sections: SettingsSection) =
    SettingsList(
        busy = busy,
        modifier = modifier,
        sections = listOf(
            SettingsSection("header") {
                Column(Modifier.padding(top = 4.dp, bottom = 2.dp)) {
                    Text(title, style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
                    Text(subtitle, color = Brand.textSecondary, style = MaterialTheme.typography.bodyMedium)
                }
            },
        ) + sections,
    )

@Composable
private fun Section(title: String, content: @Composable ColumnScope.() -> Unit) {
    BrandCard(Modifier.fillMaxWidth()) {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            content()
        }
    }
}

@Composable
private fun AccountCard(viewModel: MainViewModel, cfg: AppConfig, session: SessionState, onSignIn: () -> Unit) = Section("Account") {
    val account = session.account
    val auth = viewModel.auth
    val configured = AuthManager.isValidClientId(cfg.clientId)
    var clientId by rememberSaveable(cfg.clientId) { mutableStateOf(cfg.clientId) }
    var tenant by rememberSaveable(cfg.tenant) { mutableStateOf(cfg.tenant) }
    val clipboard = LocalClipboardManager.current

    Text(
        "Your Entra ID app registration needs this redirect URI (Authentication > Add a platform > Android). Tap it to copy.",
        style = MaterialTheme.typography.labelMedium,
    )
    Text(
        auth.redirectUri,
        fontFamily = FontFamily.Monospace,
        style = MaterialTheme.typography.bodySmall,
        modifier = Modifier.clickable { clipboard.setText(AnnotatedString(auth.redirectUri)) },
    )
    Text(
        "Package name: ${BuildConfig.APPLICATION_ID}\nSignature hash: ${auth.signatureHash}",
        fontFamily = FontFamily.Monospace,
        style = MaterialTheme.typography.bodySmall,
        modifier = Modifier.clickable { clipboard.setText(AnnotatedString(auth.signatureHash)) },
    )
    HorizontalDivider()
    OutlinedTextField(
        clientId, { clientId = it.trim() },
        label = { Text("Application (client) ID") }, singleLine = true, modifier = Modifier.fillMaxWidth(),
    )
    OutlinedTextField(
        tenant, { tenant = it.trim() },
        label = { Text("Tenant (domain, e.g. contoso.com, or tenant ID)") }, singleLine = true, modifier = Modifier.fillMaxWidth(),
    )
    val changed = clientId != cfg.clientId || tenant != cfg.tenant
    if (changed || !configured) {
        Button(onClick = { viewModel.saveAuth(clientId, tenant) }, enabled = !session.busy && clientId.isNotBlank() && tenant.isNotBlank()) {
            Text("Save app registration")
        }
    }
    HorizontalDivider()
    if (account == null) {
        Button(onClick = onSignIn, enabled = configured && !changed && !session.busy) { Text("Sign in with Microsoft") }
    } else {
        Text("Signed in as $account")
        if (session.needsReauth) {
            Text("Your session expired.", color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
            Button(onClick = onSignIn, enabled = !session.busy) { Text("Sign in again") }
        }
        OutlinedButton(onClick = viewModel::signOut, enabled = !session.busy) { Text("Sign out") }
    }
}

@Composable
private fun ModelCard(viewModel: MainViewModel, cfg: AppConfig, session: SessionState) = Section("Semantic model") {
    var workspace by rememberSaveable(cfg.workspaceId) { mutableStateOf(cfg.workspaceId) }
    var name by rememberSaveable(cfg.modelName) { mutableStateOf(cfg.modelName) }
    // Keyed on workspace + name only: refreshes store the looked-up ID in the config, and that must not
    // overwrite an ID the user is still typing.
    var modelId by rememberSaveable(cfg.workspaceId, cfg.modelName) { mutableStateOf(cfg.semanticModelId) }
    OutlinedTextField(
        value = workspace, onValueChange = { workspace = it },
        label = { Text("Workspace ID (the GUID after /groups/ in the Fabric URL)") },
        singleLine = true, modifier = Modifier.fillMaxWidth(),
    )
    OutlinedTextField(
        value = name, onValueChange = { name = it },
        label = { Text("Semantic model name") }, singleLine = true, modifier = Modifier.fillMaxWidth(),
    )
    OutlinedTextField(
        value = modelId, onValueChange = { modelId = it.trim() },
        label = { Text("Semantic model ID (optional: leave empty to look it up by name)") },
        singleLine = true, modifier = Modifier.fillMaxWidth(),
        supportingText = { Text("Looking up by name needs a workspace role. With only Build permission on the model, paste its ID (the GUID after /datasets/ or /semanticmodels/ in its URL).") },
    )
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Button(
            onClick = { viewModel.saveModel(workspace, name, modelId) },
            enabled = !session.busy && workspace.isNotBlank() && (name.isNotBlank() || modelId.isNotBlank()),
        ) {
            Text("Save & connect")
        }
        OutlinedButton(onClick = viewModel::loadModels, enabled = !session.busy && cfg.workspaceId.isNotBlank()) { Text("Browse models") }
    }
    session.models.forEach { m ->
        TextButton(onClick = { viewModel.pickModel(m) }, enabled = !session.busy) { Text(m.name) }
    }
}

@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
private fun ScopeCard(viewModel: MainViewModel, cfg: AppConfig, session: SessionState) = Section("Scope") {
    var column by rememberSaveable(cfg.scopeColumn) { mutableStateOf(cfg.scopeColumn) }
    var values by rememberSaveable(cfg.scopeValues) { mutableStateOf(cfg.scopeValues) }
    var search by rememberSaveable { mutableStateOf("") }
    var valueSearch by rememberSaveable { mutableStateOf("") }

    Text(
        "Like the web app's scope (e.g. EMS Operations): every KPI is calculated for the chosen values only. " +
            "Current scope: " + (cfg.scopeLabel ?: "none (all data)"),
        style = MaterialTheme.typography.bodySmall,
    )
    OutlinedTextField(
        column, { column = it; values = emptyList(); valueSearch = "" },
        label = { Text("Scope column, e.g. 'Scope'[Name]") }, singleLine = true, modifier = Modifier.fillMaxWidth(),
        textStyle = MaterialTheme.typography.bodyMedium.copy(fontFamily = FontFamily.Monospace),
    )
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        OutlinedButton(onClick = viewModel::loadScopeColumns, enabled = !session.busy && cfg.workspaceId.isNotBlank()) {
            Text("Find columns")
        }
        OutlinedButton(onClick = { viewModel.loadScopeValues(column) }, enabled = !session.busy && column.isNotBlank()) {
            Text("Load values")
        }
    }
    if (session.scopeColumns.isNotEmpty()) {
        OutlinedTextField(
            search, { search = it }, label = { Text("Search columns, e.g. scope") }, singleLine = true,
            modifier = Modifier.fillMaxWidth(),
        )
        val shown = session.scopeColumns.filter { search.isBlank() || it.reference.contains(search.trim(), ignoreCase = true) }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            shown.take(40).forEach { c ->
                FilterChip(
                    selected = Dax.sameColumn(column, c.reference),
                    onClick = { column = c.reference; values = emptyList(); valueSearch = ""; viewModel.loadScopeValues(c.reference) },
                    label = { Text(c.reference) },
                    enabled = !session.busy,
                )
            }
        }
        if (shown.size > 40) Text("${shown.size - 40} more. Type to narrow the list.", style = MaterialTheme.typography.bodySmall)
    }
    // Value chips belong to the column they were loaded for; once the column text changes they are hidden.
    val choices = if (column.isNotBlank() && Dax.sameColumn(column, session.scopeValuesFor)) session.scopeValueChoices else emptyList()
    if (values.isNotEmpty()) {
        Text("Selected: " + values.joinToString(", ") { Dax.literalDisplay(it) }, style = MaterialTheme.typography.bodySmall)
    }
    if (choices.isNotEmpty()) {
        Text("Tick the values to keep:", style = MaterialTheme.typography.labelMedium)
        if (choices.size > 20) {
            OutlinedTextField(
                valueSearch, { valueSearch = it }, label = { Text("Search values, e.g. EMS") }, singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
        }
        val shownValues = choices.filter { valueSearch.isBlank() || Dax.literalDisplay(it).contains(valueSearch.trim(), ignoreCase = true) }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            shownValues.take(100).forEach { v ->
                FilterChip(
                    selected = v in values,
                    onClick = { values = if (v in values) values - v else values + v },
                    label = { Text(Dax.literalDisplay(v)) },
                )
            }
        }
        if (shownValues.size > 100) Text("${shownValues.size - 100} more. Type to narrow the list.", style = MaterialTheme.typography.bodySmall)
        if (session.scopeValuesTruncated) {
            Text(
                "Only the first ${Dax.SCOPE_VALUE_LIMIT} values were loaded. This is probably not the scope column.",
                style = MaterialTheme.typography.bodySmall,
            )
        }
    } else if (session.busy && column.isNotBlank() && Dax.sameColumn(column, session.scopeValuesFor)) {
        Text("Loading the values of $column…", style = MaterialTheme.typography.bodySmall)
    }
    session.scopeError?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
    // Fallback when the values can't be loaded: type the value exactly as the web app shows it.
    var typed by rememberSaveable { mutableStateOf("") }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        OutlinedTextField(
            typed, { typed = it },
            label = { Text("Or type a text value, e.g. EMS Operations") }, singleLine = true,
            modifier = Modifier.weight(1f),
        )
        TextButton(
            onClick = {
                val literal = Dax.stringLiteral(typed.trim())
                if (literal !in values) values = values + literal
                typed = ""
            },
            // The column first: changing the column clears the picked values.
            enabled = typed.isNotBlank() && column.isNotBlank(),
        ) { Text("Add") }
    }
    if (!session.busy && (column.isBlank() || values.isEmpty())) {
        Text(
            if (column.isBlank()) "To save, first pick or type the scope column." else "To save, tick or type at least one value.",
            style = MaterialTheme.typography.bodySmall,
        )
    }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Button(onClick = { viewModel.saveScope(column, values) }, enabled = !session.busy && column.isNotBlank() && values.isNotEmpty()) {
            Text("Save scope")
        }
        if (cfg.scopeEnabled) {
            OutlinedButton(onClick = { viewModel.saveScope("", emptyList()) }, enabled = !session.busy) { Text("Clear") }
        }
    }
}

@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class, ExperimentalMaterial3Api::class)
@Composable
private fun AsOfCard(viewModel: MainViewModel, cfg: AppConfig, session: SessionState) = Section("As-of date") {
    var mode by rememberSaveable(cfg.asOfMode) { mutableStateOf(cfg.asOfMode) }
    var months by rememberSaveable(cfg.asOfMonthsBack) { mutableStateOf(cfg.asOfMonthsBack.toString()) }
    var fixed by rememberSaveable(cfg.asOfFixedDate) { mutableStateOf(cfg.asOfFixedDate) }
    var column by rememberSaveable(cfg.asOfColumn) { mutableStateOf(cfg.asOfColumn) }
    var showPicker by remember { mutableStateOf(false) }

    Text(
        "The date the app passes to the model as \"today\". The rolling option uses today minus N months, moved back to the same weekday.",
        style = MaterialTheme.typography.bodySmall,
    )
    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        listOf(AsOfMode.OFF to "Off", AsOfMode.ROLLING to "Rolling", AsOfMode.FIXED to "Fixed date").forEach { (m, label) ->
            FilterChip(selected = mode == m, onClick = { mode = m }, label = { Text(label) }, enabled = !session.busy)
        }
    }
    // One parse for both the preview and Save, so what's shown is what gets saved.
    val monthsValue = months.toIntOrNull()?.takeIf { it in 0..120 }
    val draft = cfg.copy(
        asOfMode = mode,
        asOfMonthsBack = monthsValue ?: cfg.asOfMonthsBack,
        asOfFixedDate = fixed,
    )
    val usesPlaceholder = cfg.kpis.any { Dax.containsAsOf(it.expression) } || Dax.containsAsOf(cfg.tableQuery)
    when (mode) {
        AsOfMode.OFF -> {
            Text(
                "No date is passed, so the model's own default applies. Any ${Dax.AS_OF_PLACEHOLDER} in your KPIs or table query becomes TODAY().",
                style = MaterialTheme.typography.bodySmall,
            )
            if (usesPlaceholder) {
                Text(
                    "Your KPIs or table query use ${Dax.AS_OF_PLACEHOLDER}. With the as-of date off, they'll use today's date, which may be after the model's data.",
                    color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall,
                )
            }
        }
        AsOfMode.ROLLING -> {
            OutlinedTextField(
                months, { months = it.filter(Char::isDigit).take(3) },
                label = { Text("Months back (0–120)") }, singleLine = true,
                isError = monthsValue == null,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.width(160.dp),
            )
        }
        AsOfMode.FIXED -> Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(
                fixed, { fixed = it.trim() }, label = { Text("Date (YYYY-MM-DD)") }, singleLine = true,
                modifier = Modifier.width(200.dp),
            )
            OutlinedButton(onClick = { showPicker = true }) { Text("Pick") }
        }
    }
    AsOf.resolve(draft)?.let { d ->
        Text("Today this gives: ${AsOf.label(d)}", style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.primary)
    }
    if (mode != AsOfMode.OFF) {
        OutlinedTextField(
            column, { column = it },
            label = { Text("Date column to filter (optional), e.g. 'Reference Date'[Date]") },
            singleLine = true, modifier = Modifier.fillMaxWidth(),
            textStyle = MaterialTheme.typography.bodyMedium.copy(fontFamily = FontFamily.Monospace),
            supportingText = {
                Text("Every KPI is calculated with this column set to the as-of date. The table query isn't filtered by it: type ${Dax.AS_OF_PLACEHOLDER} in the query (or in a KPI expression) wherever the date should go.")
            },
        )
        OutlinedButton(onClick = { viewModel.loadDateColumns(DateColumnTarget.AS_OF) }, enabled = !session.busy && cfg.workspaceId.isNotBlank()) {
            Text("Find date columns in model")
        }
        val mine = session.dateColumnsFor == DateColumnTarget.AS_OF
        if (mine) session.dateColumnsError?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
        if (mine && session.dateColumns.isNotEmpty()) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                session.dateColumns.forEach { c ->
                    FilterChip(
                        selected = column.trim() == c.reference,
                        onClick = { column = c.reference },
                        label = { Text(c.reference) },
                    )
                }
            }
        }
    }
    Button(
        onClick = {
            val m = monthsValue ?: cfg.asOfMonthsBack
            months = m.toString()
            viewModel.saveAsOf(mode, m, fixed, if (mode == AsOfMode.OFF) cfg.asOfColumn else column)
        },
        enabled = !session.busy && (mode != AsOfMode.ROLLING || monthsValue != null),
    ) { Text("Save as-of date") }

    if (showPicker) {
        val initial = AsOf.parseOrNull(fixed) ?: java.time.LocalDate.now()
        val state = androidx.compose.material3.rememberDatePickerState(
            initialSelectedDateMillis = initial.atStartOfDay(java.time.ZoneOffset.UTC).toInstant().toEpochMilli(),
        )
        androidx.compose.material3.DatePickerDialog(
            onDismissRequest = { showPicker = false },
            confirmButton = {
                TextButton(onClick = {
                    state.selectedDateMillis?.let {
                        fixed = java.time.Instant.ofEpochMilli(it).atZone(java.time.ZoneOffset.UTC).toLocalDate().toString()
                    }
                    showPicker = false
                }) { Text("OK") }
            },
            dismissButton = { TextButton(onClick = { showPicker = false }) { Text("Cancel") } },
        ) { androidx.compose.material3.DatePicker(state = state) }
    }
}

@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
private fun PeriodsCard(viewModel: MainViewModel, cfg: AppConfig, session: SessionState) = Section("Periods (WTD · MTD · QTD · YTD)") {
    var column by rememberSaveable(cfg.periodColumn) { mutableStateOf(cfg.periodColumn) }
    var weekStart by rememberSaveable(cfg.weekStart) { mutableStateOf(cfg.weekStart) }
    var defaultPeriod by rememberSaveable(cfg.defaultPeriod) { mutableStateOf(cfg.defaultPeriod) }

    Text(
        "With a date column set, the KPI widget gets WTD · MTD · QTD · YTD buttons. Each period runs from its first day to the " +
            "as-of date (or today when the as-of date is off). The year runs January–December. Use plain measures " +
            "(e.g. a SUM), not measures that already calculate their own YTD.",
        style = MaterialTheme.typography.bodySmall,
    )
    OutlinedTextField(
        column, { column = it },
        label = { Text("Date column for periods, e.g. 'Date'[Date] (empty = off)") },
        singleLine = true, modifier = Modifier.fillMaxWidth(),
        textStyle = MaterialTheme.typography.bodyMedium.copy(fontFamily = FontFamily.Monospace),
    )
    OutlinedButton(onClick = { viewModel.loadDateColumns(DateColumnTarget.PERIODS) }, enabled = !session.busy && cfg.workspaceId.isNotBlank()) {
        Text("Find date columns in model")
    }
    val mine = session.dateColumnsFor == DateColumnTarget.PERIODS
    if (mine) session.dateColumnsError?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
    if (Dax.sameColumn(column, cfg.asOfColumn) && cfg.asOfMode != AsOfMode.OFF) {
        Text(
            "This is also the as-of date column. Inside each period this column holds the whole period, not the single as-of date, " +
                "so measures that read the as-of date from it (e.g. with SELECTEDVALUE) will come out blank. Use the date table here " +
                "and a separate reference-date column for the as-of date.",
            color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall,
        )
    }
    if (mine && session.dateColumns.isNotEmpty()) {
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            session.dateColumns.forEach { c ->
                FilterChip(selected = column.trim() == c.reference, onClick = { column = c.reference }, label = { Text(c.reference) })
            }
        }
    }
    Text("Week starts on", style = MaterialTheme.typography.labelMedium)
    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        listOf("MONDAY" to "Monday", "SUNDAY" to "Sunday").forEach { (v, label) ->
            FilterChip(selected = weekStart == v, onClick = { weekStart = v }, label = { Text(label) })
        }
    }
    Text("New widgets start on", style = MaterialTheme.typography.labelMedium)
    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Period.entries.forEach { p ->
            FilterChip(selected = defaultPeriod == p, onClick = { defaultPeriod = p }, label = { Text(p.short) })
        }
    }
    if (column.isNotBlank()) {
        val ctx = DaxContext.from(cfg.copy(weekStart = weekStart))
        Text("Today the periods are:", style = MaterialTheme.typography.labelMedium)
        Period.entries.forEach { p ->
            val start = Periods.start(p, ctx.periodEnd, ctx.weekStart)
            Text(
                "${p.short}: ${AsOf.label(start)} – ${AsOf.label(ctx.periodEnd)}",
                style = MaterialTheme.typography.bodySmall,
            )
        }
    }
    Button(onClick = { viewModel.savePeriods(column, weekStart, defaultPeriod) }, enabled = !session.busy) {
        Text("Save periods")
    }
    HorizontalDivider()
    Row(verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text("Trend lines on the KPI widget", style = MaterialTheme.typography.bodyMedium)
            Text(
                if (cfg.periodsEnabled) "A line of the last ${Dax.TREND_WEEKS} weeks under each KPI that uses periods."
                else "Needs the period column above.",
                style = MaterialTheme.typography.bodySmall,
            )
        }
        Switch(
            checked = cfg.showTrends,
            onCheckedChange = viewModel::setShowTrends,
            enabled = !session.busy && cfg.periodsEnabled,
        )
    }
}

@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
private fun KpiCard(viewModel: MainViewModel, cfg: AppConfig, session: SessionState) =
    Section("KPIs (up to ${AppConfig.MAX_KPIS})") {
        if (cfg.kpis.isEmpty()) Text("No KPIs yet. Pick measures below, or type a DAX expression.")
        cfg.kpis.forEach { k ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(k.label, style = MaterialTheme.typography.bodyLarge)
                    Text(k.expression, fontFamily = FontFamily.Monospace, style = MaterialTheme.typography.bodySmall)
                    FormatPicker(k.numberFormat, enabled = !session.busy) { viewModel.setKpiFormat(k, it) }
                    if (cfg.periodsEnabled) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            androidx.compose.material3.Switch(
                                checked = k.periodsApply,
                                onCheckedChange = { viewModel.setKpiUsesPeriods(k, it) },
                                enabled = !session.busy,
                            )
                            Spacer(Modifier.width(8.dp))
                            Text(
                                if (k.periodsApply) "WTD/MTD/QTD/YTD" else "Point in time (no period)",
                                style = MaterialTheme.typography.bodySmall,
                            )
                        }
                    }
                }
                TextButton(onClick = { viewModel.removeKpi(k) }, enabled = !session.busy) { Text("Remove") }
            }
        }
        val full = cfg.kpis.size >= AppConfig.MAX_KPIS
        HorizontalDivider()
        OutlinedButton(onClick = viewModel::loadMeasures, enabled = !session.busy && cfg.workspaceId.isNotBlank()) { Text("Load measures from model") }
        session.measuresError?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
        if (session.measures.isNotEmpty()) {
            Text("Tap a measure to add it:", style = MaterialTheme.typography.labelMedium)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                session.measures.forEach { m ->
                    val expr = com.ginqo.opsstaffing.data.Dax.measureKpiExpression(m.name, m.formatString)
                    val added = cfg.kpis.any { it.expression.equals(expr, ignoreCase = true) }
                    FilterChip(
                        selected = added,
                        enabled = !added && !full && !session.busy,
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
        Button(onClick = { viewModel.addKpi(label, expr); label = ""; expr = "" }, enabled = expr.isNotBlank() && !full && !session.busy) {
            Text("Add KPI")
        }
        if (cfg.kpis.isNotEmpty()) {
            var showDax by rememberSaveable { mutableStateOf(false) }
            TextButton(onClick = { showDax = !showDax }) { Text(if (showDax) "Hide DAX" else "Show DAX sent to the model") }
            if (showDax) {
                val dax = com.ginqo.opsstaffing.data.Dax.kpiQuery(cfg.kpis, DaxContext.from(cfg))
                val clipboard = LocalClipboardManager.current
                Text(
                    dax,
                    fontFamily = FontFamily.Monospace,
                    style = MaterialTheme.typography.bodySmall,
                    modifier = Modifier.clickable { clipboard.setText(AnnotatedString(dax)) },
                )
                Text("Tap the query to copy it. Columns k0_YTD etc. are KPI 1 for YTD, and so on.", style = MaterialTheme.typography.bodySmall)
            }
        }
    }

/** "Format: Short (1.21M) ▾", opening a menu of the formats with an example of each. */
@Composable
private fun FormatPicker(current: KpiFormat, enabled: Boolean, onPick: (KpiFormat) -> Unit) {
    var open by remember { mutableStateOf(false) }
    fun describe(f: KpiFormat) = f.example().let { if (it.isEmpty()) f.label else "${f.label} · $it" }
    Box {
        TextButton(onClick = { open = true }, enabled = enabled, contentPadding = PaddingValues(horizontal = 0.dp)) {
            Text("Format: ${describe(current)}")
            Icon(painterResource(R.drawable.ic_arrow_drop_down), contentDescription = null)
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            KpiFormat.entries.forEach { f ->
                DropdownMenuItem(
                    text = { Text(describe(f), fontWeight = if (f == current) FontWeight.Bold else FontWeight.Normal) },
                    onClick = {
                        open = false
                        if (f != current) onPick(f)
                    },
                )
            }
        }
    }
}

@Composable
private fun TableCard(viewModel: MainViewModel, cfg: AppConfig, session: SessionState) = Section("Table") {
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
        OutlinedButton(onClick = { viewModel.preview(query) }, enabled = !session.busy && query.isNotBlank()) { Text("Test query") }
        Button(onClick = { viewModel.saveTable(title, query, rows.toIntOrNull() ?: 8) }, enabled = !session.busy) { Text("Save") }
    }
    session.previewError?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
    session.preview?.let { p ->
        if (p.columns.size > TableData.MAX_WIDGET_COLUMNS) {
            Text(
                "The widget shows only the first ${TableData.MAX_WIDGET_COLUMNS} of ${p.columns.size} columns.",
                color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall,
            )
        }
        PreviewTable(p)
    }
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
private fun RefreshCard(viewModel: MainViewModel, cfg: AppConfig, snapshot: WidgetSnapshot, session: SessionState) = Section("Refresh") {
    Text("Background refresh every:", style = MaterialTheme.typography.labelMedium)
    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        AppConfig.REFRESH_CHOICES.forEach { m ->
            FilterChip(
                selected = cfg.refreshMinutes == m,
                onClick = { viewModel.setRefreshMinutes(m) },
                enabled = !session.busy,
                label = { Text(if (m < 60) "$m min" else "${m / 60} h") },
            )
        }
    }
    Text(
        "Android may run background work later than scheduled to save battery. The widget's ↻ button refreshes straight away.",
        style = MaterialTheme.typography.bodySmall,
    )
    Button(onClick = viewModel::refreshNow, enabled = !session.busy) { Text("Refresh widgets now") }
    Spacer(Modifier.width(1.dp))
    Text("Status: ${snapshot.status}" + (snapshot.statusMessage?.let { ". $it" } ?: ""), style = MaterialTheme.typography.bodySmall)
    snapshot.kpiError?.let { Text("KPI error: $it", color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
    snapshot.tableError?.let { Text("Table error: $it", color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
    Text("Add the widgets from your home screen: long-press, then Widgets, then OPS Staffing.", style = MaterialTheme.typography.bodySmall)
}
