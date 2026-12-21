package com.ginqo.opsstaffing.widget

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.LocalContext
import androidx.glance.LocalSize
import androidx.compose.ui.graphics.Color
import androidx.glance.layout.Box
import androidx.glance.layout.ContentScale
import androidx.glance.layout.fillMaxHeight
import androidx.glance.layout.fillMaxSize
import com.ginqo.opsstaffing.R
import androidx.glance.layout.width
import androidx.glance.unit.ColorProvider
import com.ginqo.opsstaffing.data.AppConfig
import com.ginqo.opsstaffing.data.Dax
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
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
import com.ginqo.opsstaffing.work.RefreshWorker
import kotlinx.coroutines.launch

/**
 * Shows up to four KPI values from the semantic model on a navy card: one row when there's room, otherwise 2×2,
 * with WTD/MTD/QTD/YTD buttons and an 8-week trend line under each value when the widget is tall enough.
 */
class KpiWidget : GlanceAppWidget() {

    // Exact: the layout is worked out for the widget's real size (see KpiLayout), not for a few fixed buckets.
    override val sizeMode = SizeMode.Exact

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
            KpiContent(title, snapshot, selected, showTrends = config.trendsEnabled)
        }
    }

    companion object {
        val PERIOD_KEY = stringPreferencesKey("period")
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

/**
 * What fits, worked out from the widget's size: how many KPIs per row and how big the values are, and whether
 * there's room for the trend lines, the footer and the period buttons (dropped in that order).
 */
internal data class KpiLayout(
    val perRow: Int,
    val valueSp: Float,
    val showPills: Boolean,
    val showFooter: Boolean,
    val showTrend: Boolean,
    /** One row high: less padding and smaller labels, so value and label both fit. */
    val compact: Boolean = false,
) {
    companion object {
        private const val PADDING = 20f
        private const val HEADER = 24f
        private const val PILLS = 26f
        private const val GAP = 4f
        private const val FOOTER = 27f
        private const val LABEL = 16f
        /** Height of a line of text per sp of font size (measured on a device: about 1.2). */
        private const val VALUE_LINE = 1.2f
        private const val TREND = 18f
        private const val STATUS = 15f
        private const val MIN_CELL = 72f
        private const val COMPACT_PADDING = 12f
        private const val COMPACT_LABEL = 14f
        private val VALUE_SIZES = listOf(30f, 25f, 20f, 16f)

        /** The largest value size that fits a cell [cell] dp wide. */
        private fun maxValueSp(cell: Float) = when {
            cell >= 110f -> 30f
            cell >= 88f -> 25f
            cell >= 70f -> 20f
            else -> 16f
        }

        /**
         * [width] and [height] in dp; [count] KPIs. [fontScale] is the user's font size setting (text grows with it);
         * [hasStatus] adds room for the one-line error under the KPIs.
         */
        fun of(
            width: Float, height: Float, count: Int, hasPeriods: Boolean, hasTrends: Boolean,
            fontScale: Float = 1f, hasStatus: Boolean = false,
        ): KpiLayout {
            val n = count.coerceIn(1, AppConfig.MAX_KPIS)
            val inner = width - 28f
            // Preferred: one row when each value gets enough room and the widget isn't tall enough for two rows anyway.
            val preferred = if (inner / n >= MIN_CELL && (n <= 2 || height < 250f)) n else minOf(2, n)
            // If even the smallest preferred layout doesn't fit (e.g. 4 KPIs on a short, wide widget), try one row.
            for (perRow in listOf(preferred, n).distinct()) {
                val rows = (n + perRow - 1) / perRow
                val sizes = VALUE_SIZES.filter { it <= maxValueSp(inner / perRow) }
                fun needed(sp: Float, pills: Boolean, footer: Boolean, trend: Boolean) =
                    PADDING + HEADER * fontScale + GAP +
                        (if (pills) PILLS * fontScale else 0f) +
                        (if (footer) FOOTER * fontScale else 0f) +
                        (if (hasStatus) STATUS * fontScale else 0f) +
                        rows * ((sp * VALUE_LINE + LABEL) * fontScale + (if (trend) TREND else 0f))
                // First choice: everything, with the value one size smaller if that's what it takes.
                sizes.take(2).firstOrNull { needed(it, hasPeriods, true, hasTrends) <= height }
                    ?.let { return KpiLayout(perRow, it, hasPeriods, showFooter = true, showTrend = hasTrends) }
                // Otherwise keep the values big and drop the extras: trend lines, then the footer, then the buttons.
                for (sp in sizes) {
                    var pills = hasPeriods
                    var footer = true
                    var trend = hasTrends
                    if (needed(sp, pills, footer, trend) > height) trend = false
                    if (needed(sp, pills, footer, trend) > height) footer = false
                    if (needed(sp, pills, footer, trend) > height) pills = false
                    if (needed(sp, pills, footer, trend) <= height) return KpiLayout(perRow, sp, pills, footer, trend)
                }
            }
            // Nothing fits properly: compact (less padding, small labels), one row, the largest value that fits.
            val compactSp = VALUE_SIZES.filter { it <= maxValueSp(inner / n) }.firstOrNull { sp ->
                COMPACT_PADDING + HEADER * fontScale + (if (hasStatus) STATUS * fontScale else 0f) +
                    (sp * VALUE_LINE + COMPACT_LABEL) * fontScale <= height
            } ?: VALUE_SIZES.last()
            return KpiLayout(n, compactSp, showPills = false, showFooter = false, showTrend = false, compact = true)
        }
    }
}

private val PERIOD_NAMES = mapOf(
    Period.WTD to "Week to date", Period.MTD to "Month to date", Period.QTD to "Quarter to date", Period.YTD to "Year to date",
)

@Composable
private fun KpiContent(title: String, snapshot: WidgetSnapshot, selected: Period, showTrends: Boolean) {
    val size = LocalSize.current
    val kpis = snapshot.kpis
    val hasPeriods = kpis.any { it.periods.isNotEmpty() }
    val hasTrends = showTrends && kpis.any { k -> k.trend.count { it != null } >= 2 }
    val context = LocalContext.current
    val status = statusLine(snapshot) ?: snapshot.kpiError?.lineSequence()?.firstOrNull()
    val layout = KpiLayout.of(
        size.width.value, size.height.value, kpis.size, hasPeriods, hasTrends,
        fontScale = context.resources.configuration.fontScale, hasStatus = status != null && kpis.isNotEmpty(),
    )
    // The header has a fixed width budget: what moves into it (cycler, time, refresh) pushes out the extras first.
    val cycler = hasPeriods && !layout.showPills
    val timeInHeader = !layout.showFooter
    val width = size.width
    WidgetCard(verticalPadding = if (layout.compact) 6.dp else 10.dp) {
        WidgetHeader(
            title,
            showLogo = width >= 170.dp || !(cycler && timeInHeader),
            showAppName = width >= (if (timeInHeader || cycler) 360.dp else 230.dp),
        ) {
            when {
                // No room for the buttons: the header shows the period, and a tap moves to the next one.
                cycler -> PeriodCycler(selected)
                hasPeriods && width >= 300.dp && !timeInHeader -> Text(
                    text = PERIOD_NAMES.getValue(selected),
                    maxLines = 1,
                    style = TextStyle(color = WidgetStyle.textSecondary, fontSize = 12.sp),
                )
            }
            if (timeInHeader) {
                Spacer(GlanceModifier.width(6.dp))
                // Narrow: just the refresh button, so it's never pushed off the edge.
                UpdatedAndRefresh(snapshot.kpisUpdatedAt, showTime = width >= 220.dp)
            }
        }
        if (hasPeriods && layout.showPills) PeriodSwitch(selected)
        if (!layout.compact) Spacer(GlanceModifier.height(4.dp))
        if (kpis.isEmpty()) {
            Text(
                text = statusLine(snapshot) ?: "No KPIs yet. Open the app to add some",
                style = TextStyle(color = WidgetStyle.textSecondary, fontSize = 12.sp),
                modifier = GlanceModifier.defaultWeight(),
            )
        } else {
            val density = LocalContext.current.resources.displayMetrics.density
            val cellWidthDp = (size.width.value - 28f) / layout.perRow - 12f
            kpis.withIndex().chunked(layout.perRow).forEach { rowItems ->
                Row(modifier = GlanceModifier.fillMaxWidth().defaultWeight(), verticalAlignment = Alignment.CenterVertically) {
                    rowItems.forEachIndexed { col, (index, kpi) ->
                        // The padding sits on an outer box: a background also fills its own view's padding.
                        if (col > 0) Box(GlanceModifier.width(1.dp).fillMaxHeight().padding(vertical = 8.dp)) {
                            Box(GlanceModifier.fillMaxSize().background(WidgetStyle.divider)) {}
                        }
                        KpiCell(kpi, index, selected, layout, cellWidthDp, density, GlanceModifier.defaultWeight())
                    }
                    repeat(layout.perRow - rowItems.size) { Spacer(GlanceModifier.defaultWeight()) }
                }
            }
            status?.let { Text(text = it, maxLines = 1, style = TextStyle(color = WidgetStyle.error, fontSize = 11.sp)) }
        }
        if (layout.showFooter) WidgetFooter(footerText(snapshot, selected, hasPeriods, size.width < 250.dp), snapshot.kpisUpdatedAt)
    }
}

/** The footer's left side: the selected period's dates ("YTD · Jan 1 – May 18, 2026"), or the as-of date. */
private fun footerText(snapshot: WidgetSnapshot, selected: Period, hasPeriods: Boolean, narrow: Boolean): String {
    if (hasPeriods) {
        val end = AsOf.parseOrNull(snapshot.kpiPeriodEnd)
        val start = snapshot.kpiPeriodStarts[selected]?.let(AsOf::parseOrNull)
        if (end != null && start != null) {
            return if (narrow) Periods.rangeLabel(start, end, withYear = false)
            else "${selected.short} · " + Periods.rangeLabel(start, end, withYear = true)
        }
    }
    return asOfText(snapshot.kpiAsOf, narrow)
}

/**
 * The WTD · MTD · QTD · YTD buttons. Every button always gets an explicit background (blue when selected,
 * light grey otherwise; rounded drawables, so the corners are round on every Android version): a home screen reapplies a new widget layout over the old views, so a button whose
 * background was simply left out kept the blue from when it was last selected.
 */
@Composable
private fun PeriodSwitch(selected: Period) {
    // Narrow widgets: a smaller font, so "WTD" fits in a quarter of the width.
    val narrow = LocalSize.current.width < 170.dp
    Row(modifier = GlanceModifier.fillMaxWidth().padding(top = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Period.entries.forEachIndexed { i, p ->
            if (i > 0) Spacer(GlanceModifier.width(if (narrow) 3.dp else 6.dp))
            val isSelected = p == selected
            Text(
                text = p.short,
                maxLines = 1,
                modifier = GlanceModifier.defaultWeight()
                    .background(ImageProvider(if (isSelected) R.drawable.pill_selected else R.drawable.pill_unselected))
                    .padding(vertical = 3.dp)
                    .clickable(actionRunCallback<SelectPeriodAction>(actionParametersOf(SelectPeriodAction.PeriodParam to p.name))),
                style = TextStyle(
                    color = if (isSelected) WidgetStyle.onPillSelected else WidgetStyle.onPillUnselected,
                    fontSize = if (narrow) 11.sp else 12.sp,
                    fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Medium,
                    textAlign = TextAlign.Center,
                ),
            )
        }
    }
}

/** Compact widgets: "YTD ▸" in the header; a tap moves to the next period (WTD → MTD → QTD → YTD → WTD). */
@Composable
private fun PeriodCycler(selected: Period) {
    val next = Period.entries[(selected.ordinal + 1) % Period.entries.size]
    Text(
        text = selected.short + " ▸",
        maxLines = 1,
        style = TextStyle(color = WidgetStyle.onPillSelected, fontSize = 12.sp, fontWeight = FontWeight.Bold),
        modifier = GlanceModifier
            .background(ImageProvider(R.drawable.pill_selected))
            .padding(horizontal = 8.dp, vertical = 2.dp)
            .clickable(actionRunCallback<SelectPeriodAction>(actionParametersOf(SelectPeriodAction.PeriodParam to next.name))),
    )
}

@Composable
private fun KpiCell(
    kpi: KpiValue, index: Int, selected: Period, layout: KpiLayout, cellWidthDp: Float, density: Float, modifier: GlanceModifier,
) {
    val accent = WidgetStyle.accent(index)
    Column(modifier = modifier.padding(horizontal = 6.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text(
            text = kpi.valueFor(selected),
            maxLines = 1,
            style = TextStyle(
                color = ColorProvider(Color(accent)),
                fontSize = layout.valueSp.sp,
                fontWeight = FontWeight.Bold,
                textAlign = TextAlign.Center,
            ),
        )
        Text(
            text = kpi.label,
            maxLines = 1,
            style = TextStyle(color = WidgetStyle.textSecondary, fontSize = if (layout.compact) 11.sp else 13.sp, textAlign = TextAlign.Center),
        )
        if (layout.showTrend) {
            val heightDp = 15f
            val bitmap = Sparkline.bitmap(
                kpi.trend,
                widthPx = (cellWidthDp * density).toInt(),
                heightPx = (heightDp * density).toInt(),
                color = accent,
                strokePx = 2f * density,
            )
            Spacer(GlanceModifier.height(3.dp))
            if (bitmap != null) {
                Image(
                    provider = ImageProvider(bitmap),
                    contentDescription = "${kpi.label}: trend over the last ${Dax.TREND_WEEKS} weeks",
                    contentScale = ContentScale.FillBounds,
                    modifier = GlanceModifier.fillMaxWidth().height(heightDp.dp),
                )
            } else {
                // Keeps the values of all KPIs on one line when one of them has no trend.
                Spacer(GlanceModifier.height(heightDp.dp))
            }
        }
    }
}
