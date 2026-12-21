package com.ginqo.opsstaffing.widget

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.GlanceTheme
import androidx.glance.LocalSize
import androidx.glance.action.actionStartActivity
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.appWidgetBackground
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import com.ginqo.opsstaffing.data.AsOf
import com.ginqo.opsstaffing.data.KpiValue
import com.ginqo.opsstaffing.data.Period
import com.ginqo.opsstaffing.data.Periods
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.glance.action.ActionParameters
import androidx.glance.action.actionParametersOf
import androidx.glance.appwidget.action.ActionCallback
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.state.updateAppWidgetState
import androidx.glance.currentState
import androidx.glance.text.TextAlign
import com.ginqo.opsstaffing.data.WidgetSnapshot
import com.ginqo.opsstaffing.graph
import com.ginqo.opsstaffing.ui.MainActivity
import com.ginqo.opsstaffing.work.RefreshWorker
import kotlinx.coroutines.launch

/** Shows up to four KPI values from the semantic model in a 2×2 grid, or one row when the widget is wide. */
class KpiWidget : GlanceAppWidget() {

    override val sizeMode = SizeMode.Responsive(setOf(SHORT, SMALL, TALL, SHORT_WIDE, WIDE, WIDE_TALL, LARGE))

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val repo = context.graph.repository
        val initialSnapshot = repo.currentSnapshot()
        val initialConfig = repo.currentConfig()
        provideContent {
            val snapshot by repo.snapshot.collectAsState(initialSnapshot)
            val config by repo.config.collectAsState(initialConfig)
            // Each widget instance remembers its own period (Glance keeps per-widget preferences).
            val selected = Period.parse(currentState<Preferences>()[PERIOD_KEY]) ?: config.defaultPeriod
            // With a scope set, the title says which scope the numbers are for (e.g. "EMS Operations").
            val title = config.scopeLabel ?: config.modelName.ifBlank { "Fabric KPIs" }
            GlanceTheme { KpiContent(title, snapshot, selected) }
        }
    }

    companion object {
        val PERIOD_KEY = stringPreferencesKey("period")

        /** Resized down to 1 row high: no room for the as-of line. */
        val SHORT = DpSize(110.dp, 80.dp)
        val SHORT_WIDE = DpSize(250.dp, 80.dp)
        val SMALL = DpSize(110.dp, 110.dp)
        /** Tall enough for the period buttons and the date-range line on top of the KPI rows. */
        val TALL = DpSize(110.dp, 150.dp)
        val WIDE = DpSize(250.dp, 110.dp)
        val WIDE_TALL = DpSize(250.dp, 150.dp)
        val LARGE = DpSize(250.dp, 180.dp)
    }
}

class KpiWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = KpiWidget()

    override fun onEnabled(context: Context) {
        super.onEnabled(context)
        onWidgetEnabled(context, goAsync())
    }

    override fun onDisabled(context: Context) {
        super.onDisabled(context)
        onWidgetDisabled(context)
    }
}

/** Placing the first widget starts the periodic refresh and fetches data straight away. */
internal fun onWidgetEnabled(context: Context, pending: android.content.BroadcastReceiver.PendingResult?) {
    val appContext = context.applicationContext
    kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.Dispatchers.IO).launch {
        try {
            RefreshWorker.schedule(appContext, appContext.graph.repository.currentConfig().refreshMinutes)
            RefreshWorker.refreshNow(appContext)
        } finally {
            pending?.finish()
        }
    }
}

/** A tap on WTD/MTD/QTD/YTD. Values for every period are already cached, so this only redraws the widget. */
class SelectPeriodAction : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        val period = Period.parse(parameters[PeriodParam]) ?: return
        updateAppWidgetState(context, glanceId) { it[KpiWidget.PERIOD_KEY] = period.name }
        KpiWidget().update(context, glanceId)
    }

    companion object {
        val PeriodParam = ActionParameters.Key<String>("period")
    }
}

@Composable
private fun KpiContent(title: String, snapshot: WidgetSnapshot, selected: Period) {
    val size = LocalSize.current
    Column(
        modifier = GlanceModifier
            .fillMaxSize()
            .appWidgetBackground()
            .cornerRadius(20.dp)
            .background(GlanceTheme.colors.widgetBackground)
            .padding(12.dp)
            .clickable(actionStartActivity<MainActivity>()),
    ) {
        val hasPeriods = snapshot.kpis.any { it.periods.isNotEmpty() }
        // One row high: no room for the buttons, so the header shows the period and a tap cycles to the next one.
        val compact = hasPeriods && size.height < 100.dp
        WidgetHeader(title, snapshot.kpisUpdatedAt, cyclePeriod = if (compact) selected else null)
        if (hasPeriods) {
            if (!compact) PeriodSwitch(selected)
            PeriodRangeLine(snapshot, selected)
        } else {
            AsOfLine(snapshot.kpiAsOf)
        }
        Spacer(GlanceModifier.height(4.dp))
        val kpis = snapshot.kpis
        if (kpis.isEmpty()) {
            Text(
                text = statusLine(snapshot) ?: "No KPIs yet. Open the app to add some",
                style = TextStyle(color = GlanceTheme.colors.onSurfaceVariant, fontSize = 12.sp),
            )
            return@Column
        }
        val perRow = if (size.width >= KpiWidget.WIDE.width && size.height < KpiWidget.LARGE.height) 4 else 2
        kpis.chunked(perRow).forEach { rowItems ->
            Row(modifier = GlanceModifier.fillMaxWidth().defaultWeight(), verticalAlignment = Alignment.CenterVertically) {
                rowItems.forEach { KpiCell(it, selected, GlanceModifier.defaultWeight()) }
                repeat(perRow - rowItems.size) { Spacer(GlanceModifier.defaultWeight()) }
            }
        }
        (statusLine(snapshot) ?: snapshot.kpiError?.lineSequence()?.firstOrNull())?.let {
            Text(text = it, maxLines = 1, style = TextStyle(color = GlanceTheme.colors.error, fontSize = 10.sp))
        }
    }
}

/** The WTD · MTD · QTD · YTD buttons. The selected one is highlighted. */
@Composable
private fun PeriodSwitch(selected: Period) {
    // Narrow widgets: a smaller font and no bold, so "WTD" fits in a quarter of ~86dp.
    val narrow = LocalSize.current.width < 150.dp
    Row(modifier = GlanceModifier.fillMaxWidth().padding(top = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Period.entries.forEach { p ->
            val isSelected = p == selected
            val base = GlanceModifier.defaultWeight().padding(vertical = 2.dp)
                .clickable(actionRunCallback<SelectPeriodAction>(actionParametersOf(SelectPeriodAction.PeriodParam to p.name)))
            Text(
                text = p.short,
                maxLines = 1,
                modifier = if (isSelected) base.background(GlanceTheme.colors.primaryContainer).cornerRadius(8.dp) else base,
                style = TextStyle(
                    color = if (isSelected) GlanceTheme.colors.onPrimaryContainer else GlanceTheme.colors.onSurfaceVariant,
                    fontSize = if (narrow) 10.sp else 11.sp,
                    fontWeight = if (isSelected && !narrow) FontWeight.Bold else FontWeight.Normal,
                    textAlign = TextAlign.Center,
                ),
            )
        }
    }
}

/** "YTD · Jan 1 – May 18, 2026", or just "Jan 1 – May 18" on a narrow widget. */
@Composable
private fun PeriodRangeLine(snapshot: WidgetSnapshot, selected: Period) {
    val size = LocalSize.current
    // Only where there's room left for the KPI numbers (the TALL and larger sizes).
    if (size.height < KpiWidget.TALL.height) return
    val end = AsOf.parseOrNull(snapshot.kpiPeriodEnd) ?: return
    val start = snapshot.kpiPeriodStarts[selected]?.let(AsOf::parseOrNull) ?: return
    val wide = size.width >= 200.dp
    val text = if (wide) "${selected.short} · " + Periods.rangeLabel(start, end, withYear = true)
    else Periods.rangeLabel(start, end, withYear = false)
    Text(
        text = text,
        maxLines = 1,
        style = TextStyle(color = GlanceTheme.colors.onSurfaceVariant, fontSize = 10.sp),
    )
}

@Composable
private fun KpiCell(kpi: KpiValue, selected: Period, modifier: GlanceModifier) {
    Column(modifier = modifier.padding(horizontal = 2.dp)) {
        Text(
            text = kpi.valueFor(selected),
            maxLines = 1,
            style = TextStyle(color = GlanceTheme.colors.primary, fontSize = 22.sp, fontWeight = FontWeight.Bold),
        )
        Text(
            text = kpi.label,
            maxLines = 1,
            style = TextStyle(color = GlanceTheme.colors.onSurfaceVariant, fontSize = 11.sp),
        )
    }
}
