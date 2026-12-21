package com.ginqo.opsstaffing.widget

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.text.format.DateUtils
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.GlanceTheme
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.LocalContext
import androidx.glance.LocalSize
import androidx.glance.action.ActionParameters
import androidx.glance.action.clickable
import androidx.glance.appwidget.action.ActionCallback
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.updateAll
import androidx.glance.layout.Alignment
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import androidx.glance.ColorFilter
import com.ginqo.opsstaffing.R
import com.ginqo.opsstaffing.data.AsOf
import com.ginqo.opsstaffing.data.Period
import androidx.glance.action.actionParametersOf
import androidx.glance.layout.padding
import com.ginqo.opsstaffing.data.WidgetSnapshot
import com.ginqo.opsstaffing.work.RefreshWorker

/** Redraws every instance of both widgets. */
suspend fun updateAllWidgets(context: Context) {
    KpiWidget().updateAll(context)
    TableWidget().updateAll(context)
}

/** True while at least one of the app's widgets is on a home screen. */
fun hasAnyWidget(context: Context): Boolean {
    val manager = AppWidgetManager.getInstance(context) ?: return false
    return listOf(KpiWidgetReceiver::class.java, TableWidgetReceiver::class.java).any {
        manager.getAppWidgetIds(ComponentName(context, it)).isNotEmpty()
    }
}

/** Called when the last instance of one widget type is removed. Stops background refreshes once no widget is left. */
internal fun onWidgetDisabled(context: Context) {
    if (!hasAnyWidget(context)) RefreshWorker.cancelAll(context)
}

/** The widget's refresh button. It queues a one-off refresh, and the widget redraws when that finishes. */
class RefreshAction : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        RefreshWorker.refreshNow(context)
    }
}

/** The title row: title on the left, "updated 09:41" and a refresh button on the right. */
@Composable
internal fun WidgetHeader(title: String, updatedAt: Long, cyclePeriod: Period? = null) {
    Row(modifier = GlanceModifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(
            text = title,
            maxLines = 1,
            style = TextStyle(color = GlanceTheme.colors.onSurface, fontSize = 13.sp, fontWeight = FontWeight.Medium),
            modifier = GlanceModifier.defaultWeight(),
        )
        if (cyclePeriod != null) {
            // Compact widgets: shows the period, and a tap moves to the next one (WTD → MTD → QTD → YTD → WTD).
            val next = Period.entries[(cyclePeriod.ordinal + 1) % Period.entries.size]
            Text(
                text = cyclePeriod.short + " ▸",
                maxLines = 1,
                style = TextStyle(color = GlanceTheme.colors.primary, fontSize = 11.sp, fontWeight = FontWeight.Bold),
                modifier = GlanceModifier.padding(horizontal = 4.dp)
                    .clickable(actionRunCallback<SelectPeriodAction>(actionParametersOf(SelectPeriodAction.PeriodParam to next.name))),
            )
        }
        Text(
            text = updatedLabel(LocalContext.current, updatedAt),
            maxLines = 1,
            style = TextStyle(color = GlanceTheme.colors.onSurfaceVariant, fontSize = 11.sp),
        )
        Spacer(GlanceModifier.width(6.dp))
        Image(
            provider = ImageProvider(R.drawable.ic_refresh),
            contentDescription = "Refresh",
            colorFilter = ColorFilter.tint(GlanceTheme.colors.onSurfaceVariant),
            modifier = GlanceModifier.size(20.dp).clickable(actionRunCallback<RefreshAction>()),
        )
    }
}

/** A small "As of Mon, May 18, 2026" line, shown when the data was computed for an as-of date. */
@Composable
internal fun AsOfLine(asOfIso: String) {
    if (asOfIso.isEmpty()) return
    val size = LocalSize.current
    // Leave the room to the numbers when the widget is very short.
    if (size.height < 100.dp) return
    // Narrow widgets get "As of May 18", wider ones "As of Mon, May 18, 2026".
    val label = if (size.width < 200.dp) AsOf.shortLabel(asOfIso) else AsOf.label(asOfIso)
    if (label.isEmpty()) return
    Text(
        text = "As of $label",
        maxLines = 1,
        style = TextStyle(color = GlanceTheme.colors.onSurfaceVariant, fontSize = 10.sp),
    )
}

/**
 * An absolute time such as "09:41", or "Dec 18, 09:41" when it isn't today. Widgets are redrawn only on
 * refresh, so a relative label like "5 min ago" would freeze and become wrong.
 */
internal fun updatedLabel(context: Context, updatedAt: Long): String {
    if (updatedAt <= 0L) return ""
    var flags = DateUtils.FORMAT_SHOW_TIME
    if (!DateUtils.isToday(updatedAt)) flags = flags or DateUtils.FORMAT_SHOW_DATE or DateUtils.FORMAT_ABBREV_MONTH
    return DateUtils.formatDateTime(context, updatedAt, flags)
}

/** A one-line status for the bottom of the widget, or null when everything is fine. */
internal fun statusLine(s: WidgetSnapshot): String? = when (s.status) {
    WidgetSnapshot.Status.OK -> null
    WidgetSnapshot.Status.NOT_CONFIGURED -> s.statusMessage ?: "Open the app to set up"
    WidgetSnapshot.Status.SIGN_IN_REQUIRED -> "Sign in needed. Tap to open the app"
    WidgetSnapshot.Status.ERROR -> s.statusMessage?.lineSequence()?.firstOrNull() ?: "Refresh failed"
}
