package com.ginqo.opsstaffing.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.ginqo.opsstaffing.R
import com.ginqo.opsstaffing.data.AppConfig
import com.ginqo.opsstaffing.data.AsOf
import com.ginqo.opsstaffing.data.Dax
import com.ginqo.opsstaffing.data.KpiValue
import com.ginqo.opsstaffing.data.Period
import com.ginqo.opsstaffing.data.Periods
import com.ginqo.opsstaffing.data.TableData
import com.ginqo.opsstaffing.data.WidgetSnapshot
import com.ginqo.opsstaffing.widget.Sparkline
import com.ginqo.opsstaffing.widget.numericColumns
import com.ginqo.opsstaffing.widget.statusLine
import com.ginqo.opsstaffing.widget.updatedLabel

private val PERIOD_NAMES = mapOf(
    Period.WTD to "Week to date", Period.MTD to "Month to date", Period.QTD to "Quarter to date", Period.YTD to "Year to date",
)

/**
 * The app's first tab: the same numbers as the widgets, larger. The period buttons here only change this
 * screen; each widget keeps its own choice.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun OverviewScreen(
    viewModel: MainViewModel,
    cfg: AppConfig,
    snapshot: WidgetSnapshot,
    session: SessionState,
    onOpenTab: (Tab) -> Unit,
    modifier: Modifier = Modifier,
) {
    var period by rememberSaveable { mutableStateOf(cfg.defaultPeriod) }
    val kpis = snapshot.kpis
    val hasPeriods = kpis.any { it.periods.isNotEmpty() }
    val table = snapshot.table?.takeIf { cfg.tableQuery.isNotBlank() }
    val context = LocalContext.current
    val updatedAt = maxOf(snapshot.kpisUpdatedAt, if (table != null) snapshot.tableUpdatedAt else 0L)

    PullToRefreshBox(isRefreshing = session.busy, onRefresh = viewModel::refreshNow, modifier = modifier.fillMaxSize()) {
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 20.dp, end = 20.dp, top = 8.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            item(key = "header") { AppHeader(busy = session.busy, onRefresh = viewModel::refreshNow) }
            item(key = "title") {
                Column {
                    Text(
                        cfg.scopeLabel ?: "All data",
                        style = MaterialTheme.typography.headlineLarge,
                        fontWeight = FontWeight.Bold,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                    val asOf = AsOf.label(snapshot.kpiAsOf.ifEmpty { snapshot.tableAsOf })
                    if (asOf.isNotEmpty()) Text("As of $asOf", color = Brand.textSecondary, style = MaterialTheme.typography.bodyMedium)
                }
            }
            if (hasPeriods) item(key = "periods") { PeriodPills(period, onSelect = { period = it }, rangeLabel = periodRange(snapshot, period)) }

            val problem = overviewProblem(snapshot)
            when {
                session.account == null && kpis.isEmpty() && table == null -> item(key = "empty") {
                    EmptyCard("Sign in to see your KPIs", "Sign in and pick the semantic model on the Connect tab.", "Open Connect") {
                        onOpenTab(Tab.CONNECT)
                    }
                }
                !cfg.hasWidgetContent -> item(key = "empty") {
                    EmptyCard("Choose what to show", "Pick the KPIs and the table on the Widgets tab.", "Open Widgets") {
                        onOpenTab(Tab.WIDGETS)
                    }
                }
                kpis.isEmpty() && table == null -> item(key = "empty") {
                    EmptyCard("No numbers yet", problem ?: "Pull down, or tap Refresh, to load them.", "Refresh now", viewModel::refreshNow)
                }
                problem != null -> item(key = "problem") {
                    Text(problem, color = Brand.error, style = MaterialTheme.typography.bodySmall)
                }
            }

            if (kpis.isNotEmpty()) {
                item(key = "hero") { HeroKpi(kpis[0], 0, period, periodRange(snapshot, period)) }
                kpis.drop(1).withIndex().chunked(2).forEach { pair ->
                    item(key = "kpis${pair.first().index}") {
                        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            pair.forEach { (i, kpi) -> KpiTile(kpi, i + 1, period, Modifier.weight(1f)) }
                            if (pair.size == 1) Spacer(Modifier.weight(1f))
                        }
                    }
                }
            }
            snapshot.kpiError?.let { item(key = "kpiError") { Text(it, color = Brand.error, style = MaterialTheme.typography.bodySmall) } }
            table?.let { item(key = "table") { OverviewTable(cfg.tableTitle, it, snapshot.tableAsOf) } }
            snapshot.tableError?.takeIf { cfg.tableQuery.isNotBlank() }?.let {
                item(key = "tableError") { Text(it, color = Brand.error, style = MaterialTheme.typography.bodySmall) }
            }
            if (updatedAt > 0L) item(key = "footer") {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        "Updated ${updatedLabel(context, updatedAt)}",
                        color = Brand.textSecondary,
                        style = MaterialTheme.typography.bodyMedium,
                        modifier = Modifier.weight(1f),
                    )
                    IconButton(
                        onClick = viewModel::refreshNow,
                        enabled = !session.busy,
                        colors = IconButtonDefaults.iconButtonColors(contentColor = Brand.pillSelected),
                    ) {
                        Icon(painterResource(R.drawable.ic_refresh), contentDescription = "Refresh")
                    }
                }
            }
        }
    }
}

/** What went wrong with the last refresh, worded for the app (the widget's wording says "open the app"). */
private fun overviewProblem(s: WidgetSnapshot): String? = when (s.status) {
    WidgetSnapshot.Status.OK -> null
    // The empty-state cards already say what to set up.
    WidgetSnapshot.Status.NOT_CONFIGURED -> null
    WidgetSnapshot.Status.SIGN_IN_REQUIRED -> "Your sign-in has expired. Sign in again on the Connect tab."
    WidgetSnapshot.Status.ERROR -> statusLine(s)
}

/** "Jan 1 – May 18, 2026" for the selected period, or null when the refresh didn't record the dates. */
private fun periodRange(snapshot: WidgetSnapshot, period: Period): String? {
    val end = AsOf.parseOrNull(snapshot.kpiPeriodEnd) ?: return null
    val start = snapshot.kpiPeriodStarts[period]?.let(AsOf::parseOrNull) ?: return null
    return Periods.rangeLabel(start, end, withYear = true)
}

@Composable
private fun AppHeader(busy: Boolean, onRefresh: () -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth().padding(top = 8.dp)) {
        Image(painterResource(R.drawable.ic_widget_logo), contentDescription = null, modifier = Modifier.size(28.dp))
        Spacer(Modifier.width(10.dp))
        Text("OPS Staffing", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
        IconButton(onClick = onRefresh, enabled = !busy, colors = IconButtonDefaults.iconButtonColors(contentColor = Brand.textPrimary)) {
            Icon(painterResource(R.drawable.ic_refresh), contentDescription = "Refresh")
        }
    }
}

/** WTD · MTD · QTD · YTD: the selected one light blue, the others light grey, as on the widget. */
@Composable
private fun PeriodPills(selected: Period, onSelect: (Period) -> Unit, rangeLabel: String?) {
    Column {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Period.entries.forEach { p ->
                val isSelected = p == selected
                // A 48dp touch target around a 36dp pill.
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .weight(1f)
                        .height(48.dp)
                        .clickable { onSelect(p) }
                        .semantics {
                            role = Role.Tab
                            this.selected = isSelected
                            contentDescription = PERIOD_NAMES.getValue(p)
                        },
                ) {
                    Box(
                        contentAlignment = Alignment.Center,
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(36.dp)
                            .clip(RoundedCornerShape(18.dp))
                            .background(if (isSelected) Brand.pillSelected else Brand.pillUnselected),
                    ) {
                    Text(
                        p.short,
                        color = if (isSelected) Brand.onPillSelected else Brand.onPillUnselected,
                        fontWeight = FontWeight.Bold,
                        style = MaterialTheme.typography.labelLarge,
                    )
                    }
                }
            }
        }
        Text(
            PERIOD_NAMES.getValue(selected) + (rangeLabel?.let { " · $it" } ?: ""),
            color = Brand.textSecondary,
            style = MaterialTheme.typography.bodySmall,
        )
    }
}

/** A rounded card in the widget style: a light veil over the navy with a faint edge. */
@Composable
internal fun BrandCard(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    val shape = RoundedCornerShape(20.dp)
    Column(
        modifier = modifier
            .clip(shape)
            .background(Brand.card)
            .border(1.dp, Brand.cardBorder, shape)
            .padding(16.dp),
        content = content,
    )
}

/** The first KPI, large, like the hero card at the top of the mockup. */
@Composable
private fun HeroKpi(kpi: KpiValue, index: Int, period: Period, rangeLabel: String?) {
    val shape = RoundedCornerShape(24.dp)
    val color = Brand.accent(index)
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(shape)
            .background(Brand.heroCard)
            .border(1.dp, Brand.cardBorder, shape)
            .padding(20.dp),
    ) {
        Text(kpi.label, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
        KpiValueText(kpi.valueFor(period), color, maxSize = 52)
        val caption = if (kpi.periods.isNotEmpty()) "${period.short}${rangeLabel?.let { " · $it" } ?: ""}" else "Point in time"
        Text(caption, color = Brand.textSecondary, style = MaterialTheme.typography.bodyMedium)
        if (kpi.trend.count { it != null } >= 2) {
            Spacer(Modifier.height(12.dp))
            TrendLine(kpi.trend, color, Modifier.fillMaxWidth().height(52.dp))
            Text(
                "Last ${Dax.TREND_WEEKS} weeks",
                color = Brand.textSecondary,
                style = MaterialTheme.typography.labelSmall,
                modifier = Modifier.padding(top = 4.dp),
            )
        }
    }
}

@Composable
private fun KpiTile(kpi: KpiValue, index: Int, period: Period, modifier: Modifier) {
    val color = Brand.accent(index)
    BrandCard(modifier) {
        Text(kpi.label, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
        KpiValueText(kpi.valueFor(period), color, maxSize = 32)
        Spacer(Modifier.height(8.dp))
        if (kpi.trend.count { it != null } >= 2) TrendLine(kpi.trend, color, Modifier.fillMaxWidth().height(30.dp))
        else Text(if (kpi.periods.isEmpty()) "Point in time" else period.short, color = Brand.textSecondary, style = MaterialTheme.typography.labelSmall)
    }
}

/** A KPI value on one line, shrinking (down to 16sp) rather than wrapping or being cut off when it's long. */
@Composable
private fun KpiValueText(value: String, color: Color, maxSize: Int) {
    BasicText(
        value,
        style = TextStyle(color = color, fontWeight = FontWeight.Bold, fontSize = maxSize.sp),
        maxLines = 1,
        softWrap = false,
        overflow = TextOverflow.Ellipsis,
        autoSize = TextAutoSize.StepBased(minFontSize = 16.sp, maxFontSize = maxSize.sp),
    )
}

/** The weekly trend line: oldest on the left, a dot on the latest week, gaps for blank weeks. */
@Composable
fun TrendLine(values: List<Double?>, color: Color, modifier: Modifier = Modifier) {
    Canvas(modifier.semantics { contentDescription = "Trend of the last ${values.size} weeks" }) {
        val stroke = 2.5.dp.toPx()
        val dot = stroke * 1.6f
        val points = Sparkline.points(values, size.width, size.height, inset = dot + 1f)
        if (points.isEmpty()) return@Canvas
        val path = Path()
        var penDown = false
        points.forEachIndexed { i, p ->
            if (p == null) {
                penDown = false
                return@forEachIndexed
            }
            if (penDown) path.lineTo(p.x, p.y) else path.moveTo(p.x, p.y)
            // A point with no neighbours would draw nothing: give it a small dot.
            if (!penDown && points.getOrNull(i + 1) == null) drawCircle(color, stroke, Offset(p.x, p.y))
            penDown = true
        }
        drawPath(path, color, style = Stroke(width = stroke, cap = StrokeCap.Round, join = StrokeJoin.Round))
        points.lastOrNull { it != null }?.let { drawCircle(color, dot, Offset(it.x, it.y)) }
    }
}

@Composable
private fun OverviewTable(title: String, table: TableData, asOfIso: String) {
    BrandCard(Modifier.fillMaxWidth()) {
        Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        val asOf = AsOf.label(asOfIso)
        if (asOf.isNotEmpty()) Text("As of $asOf", color = Brand.textSecondary, style = MaterialTheme.typography.bodySmall)
        Spacer(Modifier.height(10.dp))
        if (table.rows.isEmpty()) {
            Text("No rows", color = Brand.textSecondary)
            return@BrandCard
        }
        val columns = table.columns.size
        val numeric = numericColumns(columns, table.rows)
        // Short columns (a rank, a code) get less room than names.
        val weights = List(columns) { c ->
            val longest = (table.rows.map { it.getOrNull(c).orEmpty() } + table.columns[c]).maxOf { it.length }
            if (longest <= 3) 0.4f else 1f
        }
        TableLine(table.columns, numeric, weights, header = true)
        HorizontalDivider(color = Brand.divider, modifier = Modifier.padding(vertical = 4.dp))
        table.rows.forEach { TableLine(it, numeric, weights, header = false) }
    }
}

@Composable
private fun TableLine(cells: List<String>, numeric: List<Boolean>, weights: List<Float>, header: Boolean) {
    Row(Modifier.fillMaxWidth().padding(vertical = if (header) 2.dp else 6.dp)) {
        weights.indices.forEach { i ->
            Text(
                cells.getOrNull(i).orEmpty(),
                color = if (header) Brand.textSecondary else Brand.textPrimary,
                style = if (header) MaterialTheme.typography.labelMedium else MaterialTheme.typography.bodyLarge,
                textAlign = if (numeric.getOrElse(i) { false }) TextAlign.End else TextAlign.Start,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(weights[i]).padding(end = if (i < weights.size - 1) 8.dp else 0.dp),
            )
        }
    }
}

@Composable
private fun EmptyCard(title: String, text: String, action: String, onAction: () -> Unit) {
    BrandCard(Modifier.fillMaxWidth()) {
        Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        Spacer(Modifier.height(4.dp))
        Text(text, color = Brand.textSecondary, style = MaterialTheme.typography.bodyMedium)
        Spacer(Modifier.height(12.dp))
        Button(onClick = onAction) { Text(action) }
    }
}
