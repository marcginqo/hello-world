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
import com.ginqo.opsstaffing.data.KpiValue
import com.ginqo.opsstaffing.data.WidgetSnapshot
import com.ginqo.opsstaffing.graph
import com.ginqo.opsstaffing.ui.MainActivity
import com.ginqo.opsstaffing.work.RefreshWorker
import kotlinx.coroutines.launch

/** Shows up to four KPI values from the semantic model in a 2×2 grid, or one row when the widget is wide. */
class KpiWidget : GlanceAppWidget() {

    override val sizeMode = SizeMode.Responsive(setOf(SHORT, SMALL, SHORT_WIDE, WIDE, LARGE))

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val repo = context.graph.repository
        val initialSnapshot = repo.currentSnapshot()
        val initialConfig = repo.currentConfig()
        provideContent {
            val snapshot by repo.snapshot.collectAsState(initialSnapshot)
            val config by repo.config.collectAsState(initialConfig)
            GlanceTheme { KpiContent(config.modelName.ifBlank { "Fabric KPIs" }, snapshot) }
        }
    }

    companion object {
        /** Resized down to 1 row high: no room for the as-of line. */
        val SHORT = DpSize(110.dp, 80.dp)
        val SHORT_WIDE = DpSize(250.dp, 80.dp)
        val SMALL = DpSize(110.dp, 110.dp)
        val WIDE = DpSize(250.dp, 110.dp)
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

@Composable
private fun KpiContent(title: String, snapshot: WidgetSnapshot) {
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
        WidgetHeader(title, snapshot.kpisUpdatedAt)
        AsOfLine(snapshot.kpiAsOf)
        Spacer(GlanceModifier.height(6.dp))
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
                rowItems.forEach { KpiCell(it, GlanceModifier.defaultWeight()) }
                repeat(perRow - rowItems.size) { Spacer(GlanceModifier.defaultWeight()) }
            }
        }
        (statusLine(snapshot) ?: snapshot.kpiError?.lineSequence()?.firstOrNull())?.let {
            Text(text = it, maxLines = 1, style = TextStyle(color = GlanceTheme.colors.error, fontSize = 10.sp))
        }
    }
}

@Composable
private fun KpiCell(kpi: KpiValue, modifier: GlanceModifier) {
    Column(modifier = modifier.padding(horizontal = 2.dp)) {
        Text(
            text = kpi.display,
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
