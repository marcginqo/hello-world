package com.ginqo.opsstaffing.widget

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
import com.ginqo.opsstaffing.data.WidgetSnapshot
import com.ginqo.opsstaffing.work.RefreshWorker

/** Redraws every instance of both widgets. */
suspend fun updateAllWidgets(context: Context) {
    KpiWidget().updateAll(context)
    TableWidget().updateAll(context)
}

/** The widget's refresh button. It queues a one-off refresh, and the widget redraws when that finishes. */
class RefreshAction : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        RefreshWorker.refreshNow(context)
    }
}

/** The title row: title on the left, "updated 5 min ago" and a refresh button on the right. */
@Composable
internal fun WidgetHeader(title: String, snapshot: WidgetSnapshot) {
    Row(modifier = GlanceModifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(
            text = title,
            maxLines = 1,
            style = TextStyle(color = GlanceTheme.colors.onSurface, fontSize = 13.sp, fontWeight = FontWeight.Medium),
            modifier = GlanceModifier.defaultWeight(),
        )
        Text(
            text = updatedLabel(snapshot),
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

internal fun updatedLabel(s: WidgetSnapshot): String = when {
    s.updatedAt <= 0L -> ""
    else -> DateUtils.getRelativeTimeSpanString(
        s.updatedAt, System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS, DateUtils.FORMAT_ABBREV_RELATIVE
    ).toString()
}

/** A one-line status for the bottom of the widget, or null when everything is fine. */
internal fun statusLine(s: WidgetSnapshot): String? = when (s.status) {
    WidgetSnapshot.Status.OK -> null
    WidgetSnapshot.Status.NOT_CONFIGURED -> s.statusMessage ?: "Open the app to set up"
    WidgetSnapshot.Status.SIGN_IN_REQUIRED -> "Signed out. Tap to open the app"
    WidgetSnapshot.Status.ERROR -> s.statusMessage?.lineSequence()?.firstOrNull() ?: "Refresh failed"
}
