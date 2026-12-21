package com.ginqo.opsstaffing.widget

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.text.format.DateUtils
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.Dp
import androidx.glance.action.actionStartActivity
import androidx.glance.appwidget.appWidgetBackground
import androidx.glance.appwidget.cornerRadius
import androidx.glance.background
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.ColumnScope
import androidx.glance.layout.ContentScale
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.unit.ColorProvider
import com.ginqo.opsstaffing.ui.MainActivity
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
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

/** The widgets' look: a dark navy card with white text, and one accent colour per KPI. */
internal object WidgetStyle {
    val textPrimary = ColorProvider(Color(0xFFFFFFFF))
    val textSecondary = ColorProvider(Color(0xFFB4C2D9))
    /** Thin lines between header, KPIs and footer. */
    val divider = ColorProvider(Color(0x33FFFFFF))
    val error = ColorProvider(Color(0xFFFF9C8F))
    /** Period buttons (backgrounds: drawable/pill_selected and pill_unselected): light blue with navy text, or a light grey tint. */
    val onPillSelected = ColorProvider(Color(0xFF0B1E3A))
    val onPillUnselected = ColorProvider(Color(0xFFC9D3E3))

    /**
     * KPI accents, in fixed order (KPI 1 is always mint, KPI 2 sky blue, ...): the value and its trend line.
     * All clear 3:1 contrast on the navy card.
     */
    val accents = listOf(0xFF4FD1B5, 0xFF6CB4FF, 0xFFF2B84B, 0xFFF28DB2).map { it.toInt() }
    fun accent(index: Int): Int = accents[index % accents.size]
}

/** The rounded navy card every widget sits on. Tapping an empty part opens the app. */
@Composable
internal fun WidgetCard(verticalPadding: Dp = 10.dp, content: @Composable ColumnScope.() -> Unit) {
    Column(
        modifier = GlanceModifier
            .fillMaxSize()
            .appWidgetBackground()
            .cornerRadius(24.dp)
            .background(ImageProvider(R.drawable.widget_background), contentScale = ContentScale.FillBounds)
            .padding(horizontal = 14.dp, vertical = verticalPadding)
            .clickable(actionStartActivity<MainActivity>()),
        content = content,
    )
}

/**
 * The top row: the app mark and name, then the widget's title (e.g. the scope "EMS Operations"), and
 * [trailing] content on the right. The app name is left out when the widget is narrow.
 */
@Composable
internal fun WidgetHeader(
    title: String,
    showLogo: Boolean = true,
    showAppName: Boolean = LocalSize.current.width >= 230.dp,
    trailing: @Composable () -> Unit = {},
) {
    Row(modifier = GlanceModifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        if (showLogo) {
            Image(
                provider = ImageProvider(R.drawable.ic_widget_logo),
                contentDescription = null,
                modifier = GlanceModifier.size(18.dp),
            )
            Spacer(GlanceModifier.width(6.dp))
        }
        if (showAppName) {
            Text(
                text = "OPS Staffing",
                maxLines = 1,
                style = TextStyle(color = WidgetStyle.textPrimary, fontSize = 14.sp, fontWeight = FontWeight.Bold),
            )
            Spacer(GlanceModifier.width(8.dp))
            Box(GlanceModifier.width(1.dp).height(16.dp).background(WidgetStyle.divider)) {}
            Spacer(GlanceModifier.width(8.dp))
        }
        Text(
            text = title,
            maxLines = 1,
            style = TextStyle(color = WidgetStyle.textPrimary, fontSize = 14.sp, fontWeight = FontWeight.Medium),
            modifier = GlanceModifier.defaultWeight(),
        )
        trailing()
    }
}

/** "09:40" and the refresh button. */
@Composable
internal fun UpdatedAndRefresh(updatedAt: Long, showTime: Boolean = true) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        if (showTime) {
            Text(
                text = updatedLabel(LocalContext.current, updatedAt),
                maxLines = 1,
                style = TextStyle(color = WidgetStyle.textSecondary, fontSize = 12.sp),
            )
            Spacer(GlanceModifier.width(6.dp))
        }
        Image(
            provider = ImageProvider(R.drawable.ic_refresh),
            contentDescription = "Refresh",
            colorFilter = ColorFilter.tint(WidgetStyle.textSecondary),
            modifier = GlanceModifier.size(18.dp).clickable(actionRunCallback<RefreshAction>()),
        )
    }
}

/** A thin full-width line. */
@Composable
internal fun HorizontalLine() {
    Box(GlanceModifier.fillMaxWidth().height(1.dp).background(WidgetStyle.divider)) {}
}

/** The bottom row under a thin line: [left] text (e.g. the period's dates), the update time and refresh on the right. */
@Composable
internal fun WidgetFooter(left: String, updatedAt: Long) {
    Spacer(GlanceModifier.height(4.dp))
    HorizontalLine()
    Spacer(GlanceModifier.height(4.dp))
    Row(modifier = GlanceModifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(
            text = left,
            maxLines = 1,
            style = TextStyle(color = WidgetStyle.textSecondary, fontSize = 12.sp),
            modifier = GlanceModifier.defaultWeight(),
        )
        UpdatedAndRefresh(updatedAt)
    }
}

/** "As of Mon, May 18, 2026", or "As of May 18" on a narrow widget; empty when no as-of date was applied. */
internal fun asOfText(asOfIso: String, narrow: Boolean): String {
    if (asOfIso.isEmpty()) return ""
    val label = if (narrow) AsOf.shortLabel(asOfIso) else AsOf.label(asOfIso)
    return if (label.isEmpty()) "" else "As of $label"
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
