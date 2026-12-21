package com.ginqo.opsstaffing.widget

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.GlanceTheme
import androidx.glance.action.actionStartActivity
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.appWidgetBackground
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.lazy.LazyColumn
import androidx.glance.appwidget.lazy.itemsIndexed
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextAlign
import androidx.glance.text.TextStyle
import com.ginqo.opsstaffing.data.WidgetSnapshot
import com.ginqo.opsstaffing.graph
import com.ginqo.opsstaffing.ui.MainActivity

/** Shows the first rows of a DAX query, for example open roles by client. */
class TableWidget : GlanceAppWidget() {

    override val sizeMode = SizeMode.Exact

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val repo = context.graph.repository
        val initialSnapshot = repo.currentSnapshot()
        val initialConfig = repo.currentConfig()
        provideContent {
            val snapshot by repo.snapshot.collectAsState(initialSnapshot)
            val config by repo.config.collectAsState(initialConfig)
            GlanceTheme { TableContent(config.tableTitle.ifBlank { "Staffing" }, snapshot) }
        }
    }
}

class TableWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = TableWidget()

    override fun onEnabled(context: Context) {
        super.onEnabled(context)
        onWidgetEnabled(context, goAsync())
    }

    override fun onDisabled(context: Context) {
        super.onDisabled(context)
        onWidgetDisabled(context)
    }
}

@Composable
private fun TableContent(title: String, snapshot: WidgetSnapshot) {
    Column(
        modifier = GlanceModifier
            .fillMaxSize()
            .appWidgetBackground()
            .cornerRadius(20.dp)
            .background(GlanceTheme.colors.widgetBackground)
            .padding(12.dp),
    ) {
        WidgetHeader(title, snapshot.tableUpdatedAt)
        AsOfLine(snapshot.tableAsOf)
        Spacer(GlanceModifier.height(6.dp))
        val table = snapshot.table
        val message = when {
            table == null -> snapshot.tableError ?: statusLine(snapshot) ?: "No table query yet. Open the app to add one"
            table.rows.isEmpty() -> snapshot.tableError ?: "No rows"
            else -> null
        }
        if (message != null || table == null) {
            Text(
                text = message ?: "",
                maxLines = 4,
                style = TextStyle(color = GlanceTheme.colors.onSurfaceVariant, fontSize = 12.sp),
                modifier = GlanceModifier.clickable(actionStartActivity<MainActivity>()),
            )
            return@Column
        }
        TableRow(table.columns, header = true)
        LazyColumn(modifier = GlanceModifier.defaultWeight().fillMaxWidth()) {
            itemsIndexed(table.rows) { _, row -> TableRow(row, header = false) }
        }
        (snapshot.tableError ?: statusLine(snapshot))?.let {
            Text(text = it.lineSequence().first(), maxLines = 1, style = TextStyle(color = GlanceTheme.colors.error, fontSize = 10.sp))
        }
    }
}

@Composable
private fun TableRow(cells: List<String>, header: Boolean) {
    Row(
        modifier = GlanceModifier.fillMaxWidth().padding(vertical = 3.dp)
            .clickable(actionStartActivity<MainActivity>()),
    ) {
        cells.forEachIndexed { i, cell ->
            Text(
                text = cell,
                maxLines = 1,
                style = TextStyle(
                    color = if (header) GlanceTheme.colors.onSurfaceVariant else GlanceTheme.colors.onSurface,
                    fontSize = if (header) 11.sp else 13.sp,
                    fontWeight = if (header) FontWeight.Medium else FontWeight.Normal,
                    // First column left-aligned (usually a label), the rest right-aligned (usually numbers).
                    textAlign = if (i == 0) TextAlign.Start else TextAlign.End,
                ),
                modifier = GlanceModifier.defaultWeight(),
            )
        }
    }
}
