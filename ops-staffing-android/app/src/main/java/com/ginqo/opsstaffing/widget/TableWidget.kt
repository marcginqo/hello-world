package com.ginqo.opsstaffing.widget

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.LocalSize
import androidx.glance.action.actionStartActivity
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.lazy.LazyColumn
import androidx.glance.appwidget.lazy.itemsIndexed
import androidx.glance.appwidget.provideContent
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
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
            TableContent(config.tableTitle.ifBlank { "Staffing" }, snapshot)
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
    val size = LocalSize.current
    val showFooter = size.height >= 150.dp
    WidgetCard {
        WidgetHeader(title) {
            if (!showFooter) UpdatedAndRefresh(snapshot.tableUpdatedAt, showTime = size.width >= 220.dp)
        }
        Spacer(GlanceModifier.height(8.dp))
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
                style = TextStyle(color = WidgetStyle.textSecondary, fontSize = 12.sp),
                modifier = GlanceModifier.defaultWeight().fillMaxWidth().clickable(actionStartActivity<MainActivity>()),
            )
        } else {
            val numeric = numericColumns(table.columns.size, table.rows)
            TableRow(table.columns, header = true, numeric)
            HorizontalLine()
            LazyColumn(modifier = GlanceModifier.defaultWeight().fillMaxWidth()) {
                itemsIndexed(table.rows) { _, row -> TableRow(row, header = false, numeric) }
            }
            (snapshot.tableError ?: statusLine(snapshot))?.let {
                Text(text = it.lineSequence().first(), maxLines = 1, style = TextStyle(color = WidgetStyle.error, fontSize = 11.sp))
            }
        }
        if (showFooter) WidgetFooter(asOfText(snapshot.tableAsOf, narrow = size.width < 250.dp), snapshot.tableUpdatedAt)
    }
}

private val NUMBER_LIKE = Regex("""^[\s(+\-−]*[$€£]?\s*[\d.,\s]*\d[\d.,]*\s*(%|[KMB]|[$€£])?\)?$""")

/** Columns whose cells all look like numbers ("18.4%", "1,210", "$3K", "–" for blank) are right-aligned. */
internal fun numericColumns(count: Int, rows: List<List<String>>): List<Boolean> = List(count) { c ->
    val cells = rows.mapNotNull { it.getOrNull(c)?.trim() }.filter { it.isNotEmpty() && it != "–" }
    // The first column is a row label (or a rank such as "#"), so it stays left-aligned.
    c > 0 && cells.isNotEmpty() && cells.all { NUMBER_LIKE.matches(it) }
}

@Composable
private fun TableRow(cells: List<String>, header: Boolean, numeric: List<Boolean>) {
    Row(
        modifier = GlanceModifier.fillMaxWidth().padding(vertical = if (header) 2.dp else 4.dp)
            .clickable(actionStartActivity<MainActivity>()),
    ) {
        cells.forEachIndexed { i, cell ->
            Text(
                text = cell,
                maxLines = 1,
                style = TextStyle(
                    color = if (header) WidgetStyle.textSecondary else WidgetStyle.textPrimary,
                    fontSize = if (header) 11.sp else 13.sp,
                    fontWeight = if (header) FontWeight.Medium else FontWeight.Normal,
                    // Numbers right-aligned so their digits line up; text left-aligned.
                    textAlign = if (numeric.getOrElse(i) { false }) TextAlign.End else TextAlign.Start,
                ),
                modifier = GlanceModifier.defaultWeight(),
            )
        }
    }
}
