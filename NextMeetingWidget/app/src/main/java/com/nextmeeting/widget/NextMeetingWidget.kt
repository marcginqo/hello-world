package com.nextmeeting.widget

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.ContentUris
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.provider.CalendarContract
import android.text.format.DateFormat
import android.util.SizeF
import android.view.View
import android.widget.RemoteViews
import java.time.ZoneId

class NextMeetingWidget : AppWidgetProvider() {

    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        refreshAll(context)
    }

    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) {
        refreshAll(context)
    }

    override fun onEnabled(context: Context) {
        CalendarChangeJob.schedule(context)
    }

    override fun onDisabled(context: Context) {
        CalendarChangeJob.cancel(context)
        context.getSystemService(AlarmManager::class.java).cancel(refreshIntent(context))
    }

    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            ACTION_REFRESH,
            Intent.ACTION_TIME_CHANGED,
            Intent.ACTION_TIMEZONE_CHANGED,
            Intent.ACTION_LOCALE_CHANGED,
            Intent.ACTION_BOOT_COMPLETED,
            Intent.ACTION_MY_PACKAGE_REPLACED -> refreshAll(context)
            else -> super.onReceive(context, intent)
        }
    }

    companion object {
        const val ACTION_REFRESH = "com.nextmeeting.widget.REFRESH"

        /** Show a ticking countdown when the meeting is this close. */
        private const val COUNTDOWN_WINDOW_MS = 60 * 60_000L
        /** Refresh at least this often so "in 2h 10m" style labels stay accurate. */
        private const val MAX_STALENESS_MS = 10 * 60_000L

        fun refreshAll(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(ComponentName(context, NextMeetingWidget::class.java))
            if (ids.isEmpty()) return

            val repo = CalendarRepository(context)
            val now = System.currentTimeMillis()
            val meetings = if (repo.hasPermission()) repo.nextMeetings(now) else emptyList()
            val brief = meetings.firstOrNull()?.let {
                MeetingBriefBuilder.build(
                    meeting = it,
                    nowMillis = now,
                    zone = ZoneId.systemDefault(),
                    is24h = DateFormat.is24HourFormat(context),
                    following = meetings.getOrNull(1),
                )
            }

            for (id in ids) {
                val views = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    // The launcher picks whichever fits as the user resizes the widget.
                    RemoteViews(
                        mapOf(
                            SizeF(180f, 80f) to render(context, repo.hasPermission(), meetings.firstOrNull(), brief, now, Size.COMPACT),
                            SizeF(180f, 150f) to render(context, repo.hasPermission(), meetings.firstOrNull(), brief, now, Size.MEDIUM),
                            SizeF(250f, 220f) to render(context, repo.hasPermission(), meetings.firstOrNull(), brief, now, Size.FULL),
                        )
                    )
                } else {
                    val h = manager.getAppWidgetOptions(id).getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 180)
                    val size = when {
                        h < 130 -> Size.COMPACT
                        h < 200 -> Size.MEDIUM
                        else -> Size.FULL
                    }
                    render(context, repo.hasPermission(), meetings.firstOrNull(), brief, now, size)
                }
                manager.updateAppWidget(id, views)
            }

            scheduleNextRefresh(context, meetings.firstOrNull(), now)
            CalendarChangeJob.schedule(context)
        }

        private enum class Size { COMPACT, MEDIUM, FULL }

        private fun render(
            context: Context,
            hasPermission: Boolean,
            meeting: Meeting?,
            brief: MeetingBrief?,
            now: Long,
            size: Size,
        ): RemoteViews {
            val v = RemoteViews(context.packageName, R.layout.widget_meeting)

            if (!hasPermission) {
                v.setTextViewText(R.id.label, context.getString(R.string.app_name))
                v.setTextViewText(R.id.title, context.getString(R.string.needs_permission))
                v.setViewVisibility(R.id.when_line, View.GONE)
                v.setViewVisibility(R.id.notes, View.INVISIBLE)
                v.setViewVisibility(R.id.relative, View.GONE)
                v.setViewVisibility(R.id.countdown, View.GONE)
                v.setTextViewText(R.id.join, context.getString(R.string.grant_access))
                val setup = activityIntent(context, 1, Intent(context, SetupActivity::class.java))
                v.setOnClickPendingIntent(R.id.root, setup)
                v.setOnClickPendingIntent(R.id.join, setup)
                return v
            }

            if (meeting == null || brief == null) {
                v.setTextViewText(R.id.label, context.getString(R.string.label_next))
                v.setTextViewText(R.id.title, context.getString(R.string.no_meetings))
                v.setViewVisibility(R.id.when_line, View.GONE)
                v.setViewVisibility(R.id.notes, View.INVISIBLE)
                v.setViewVisibility(R.id.relative, View.GONE)
                v.setViewVisibility(R.id.countdown, View.GONE)
                v.setViewVisibility(R.id.join, View.GONE)
                val cal = activityIntent(
                    context, 2,
                    Intent(Intent.ACTION_VIEW, CalendarContract.CONTENT_URI.buildUpon().appendPath("time")
                        .appendPath(now.toString()).build()),
                )
                v.setOnClickPendingIntent(R.id.root, cal)
                return v
            }

            // Header: "NOW" / "NEXT MEETING" + countdown or relative label.
            v.setTextViewText(
                R.id.label,
                context.getString(if (brief.isOngoing) R.string.label_now else R.string.label_next),
            )
            meeting.calendarColor?.let { v.setInt(R.id.color_dot, "setColorFilter", it or 0xFF000000.toInt()) }

            val untilStart = meeting.beginMillis - now
            if (untilStart in 1 until COUNTDOWN_WINDOW_MS) {
                v.setViewVisibility(R.id.relative, View.GONE)
                v.setViewVisibility(R.id.countdown, View.VISIBLE)
                v.setChronometer(R.id.countdown, SystemClock.elapsedRealtime() + untilStart, "in %s", true)
                v.setChronometerCountDown(R.id.countdown, true)
            } else {
                v.setViewVisibility(R.id.countdown, View.GONE)
                v.setViewVisibility(R.id.relative, View.VISIBLE)
                v.setTextViewText(R.id.relative, brief.relativeLabel)
            }

            v.setTextViewText(R.id.title, brief.title)
            v.setTextViewText(R.id.when_line, brief.whenLine)
            v.setViewVisibility(R.id.when_line, if (size == Size.COMPACT) View.GONE else View.VISIBLE)

            val maxNotes = when (size) {
                Size.COMPACT -> 0
                Size.MEDIUM -> 2
                Size.FULL -> 5
            }
            val notes = brief.notes.take(maxNotes)
            if (notes.isEmpty()) {
                v.setViewVisibility(R.id.notes, View.INVISIBLE)
            } else {
                v.setViewVisibility(R.id.notes, View.VISIBLE)
                v.setTextViewText(R.id.notes, notes.joinToString("\n") { "•  $it" })
                v.setInt(R.id.notes, "setMaxLines", if (size == Size.FULL) 7 else 3)
            }

            // Tapping the card opens the event in the calendar app.
            val eventUri = ContentUris.withAppendedId(CalendarContract.Events.CONTENT_URI, meeting.eventId)
            val openEvent = activityIntent(
                context, 3,
                Intent(Intent.ACTION_VIEW, eventUri)
                    .putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, meeting.beginMillis)
                    .putExtra(CalendarContract.EXTRA_EVENT_END_TIME, meeting.endMillis),
            )
            v.setOnClickPendingIntent(R.id.root, openEvent)

            // Join button: opens the link; Meet / Zoom / Teams apps claim their URLs if installed.
            val join = brief.join
            if (join != null) {
                v.setViewVisibility(R.id.join, View.VISIBLE)
                v.setTextViewText(
                    R.id.join,
                    if (join.service == "call") context.getString(R.string.join_generic)
                    else context.getString(R.string.join_service, join.service),
                )
                v.setOnClickPendingIntent(
                    R.id.join,
                    activityIntent(context, 4, Intent(Intent.ACTION_VIEW, Uri.parse(join.url))),
                )
            } else {
                v.setViewVisibility(R.id.join, View.VISIBLE)
                v.setTextViewText(R.id.join, context.getString(R.string.open_event))
                v.setOnClickPendingIntent(R.id.join, openEvent)
            }
            return v
        }

        private fun activityIntent(context: Context, requestCode: Int, intent: Intent): PendingIntent =
            PendingIntent.getActivity(
                context, requestCode,
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )

        private fun refreshIntent(context: Context): PendingIntent =
            PendingIntent.getBroadcast(
                context, 0,
                Intent(context, NextMeetingWidget::class.java).setAction(ACTION_REFRESH),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )

        /**
         * Wake the widget at the next moment its content changes: when the countdown should start,
         * when the meeting starts, shortly after (in case the next one should take over) and when it
         * ends. Non-wakeup alarm: if the screen is off it fires when the phone is next used.
         */
        private fun scheduleNextRefresh(context: Context, meeting: Meeting?, now: Long) {
            val points = buildList {
                add(now + MAX_STALENESS_MS)
                meeting?.let {
                    add(it.beginMillis - COUNTDOWN_WINDOW_MS)
                    add(it.beginMillis)
                    add(it.beginMillis + 10 * 60_000L + 1_000L)
                    add(it.endMillis)
                }
            }
            val next = points.filter { it > now + 1_000 }.min()
            val alarms = context.getSystemService(AlarmManager::class.java)
            alarms.set(AlarmManager.RTC, next, refreshIntent(context))
        }
    }
}
