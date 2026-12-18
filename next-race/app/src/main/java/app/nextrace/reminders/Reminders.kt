package app.nextrace.reminders

import android.Manifest
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import app.nextrace.MainActivity
import app.nextrace.R
import app.nextrace.calendar.Schedule
import app.nextrace.data.CalendarRepository
import app.nextrace.data.Settings
import app.nextrace.data.refreshAll
import app.nextrace.widget.formatSessionTime
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import java.time.Instant

/** Sets one alarm per upcoming session the person wants a reminder for. */
object ReminderScheduler {
    const val CHANNEL = "session_reminders"
    private const val EXTRA_TITLE = "title"
    private const val EXTRA_TEXT = "text"

    fun canNotify(context: Context): Boolean =
        Build.VERSION.SDK_INT < 33 ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    /** Exact alarms need a special permission from Android 12; without it reminders may be up to ~10 min late. */
    fun canUseExactAlarms(context: Context): Boolean =
        Build.VERSION.SDK_INT < 31 || context.getSystemService(AlarmManager::class.java).canScheduleExactAlarms()

    /** Cancels the old alarms and sets new ones from the saved calendar and settings. */
    suspend fun reschedule(context: Context, now: Instant = Instant.now()) {
        val alarms = context.getSystemService(AlarmManager::class.java)
        Settings.scheduledIds(context).forEach { id ->
            pendingIntent(context, id, null)?.let { alarms.cancel(it) }
        }
        val settings = Settings.read(context)
        if (!settings.enabled) {
            Settings.setScheduledIds(context, emptyList())
            return
        }
        val reminders = Schedule.reminders(
            CalendarRepository.cached(context, now).races, now, settings.minutesBefore, settings.groups,
        )
        val exact = canUseExactAlarms(context)
        for (r in reminders) {
            val intent = Intent(context, ReminderReceiver::class.java)
                .putExtra(EXTRA_TITLE, "${r.session.kind.label} in ${settings.minutesBefore} min")
                .putExtra(EXTRA_TEXT, "${r.race.name} · ${formatSessionTime(r.session.start)}")
            val pi = pendingIntent(context, r.id, intent)!!
            val at = r.at.toEpochMilli()
            if (exact) {
                alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
            } else {
                alarms.setWindow(AlarmManager.RTC_WAKEUP, at, 10 * 60_000L, pi)
            }
        }
        Settings.setScheduledIds(context, reminders.map { it.id })
    }

    /** With [intent] null, only looks up an existing alarm (to cancel it). */
    private fun pendingIntent(context: Context, id: Int, intent: Intent?): PendingIntent? {
        val flags = PendingIntent.FLAG_IMMUTABLE or
            if (intent == null) PendingIntent.FLAG_NO_CREATE else PendingIntent.FLAG_UPDATE_CURRENT
        return PendingIntent.getBroadcast(context, id, intent ?: Intent(context, ReminderReceiver::class.java), flags)
    }

    fun createChannel(context: Context) {
        val channel = NotificationChannel(CHANNEL, "Session reminders", NotificationManager.IMPORTANCE_HIGH)
            .apply { description = "A heads-up before practice, qualifying, sprint and race sessions" }
        context.getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
    }

    internal fun show(context: Context, id: Int, title: String, text: String) {
        if (!canNotify(context)) return
        createChannel(context)
        val open = PendingIntent.getActivity(
            context, 0, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE,
        )
        val n = NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_flag)
            .setContentTitle(title)
            .setContentText(text)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setContentIntent(open)
            .setAutoCancel(true)
            .build()
        try {
            NotificationManagerCompat.from(context).notify(id, n)
        } catch (_: SecurityException) {
            // Notification permission was withdrawn after the check.
        }
    }

    internal fun extras(intent: Intent) = intent.getStringExtra(EXTRA_TITLE) to intent.getStringExtra(EXTRA_TEXT)
}

/** Fires at reminder time and shows the notification. */
class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val (title, text) = ReminderScheduler.extras(intent)
        if (title != null && text != null) {
            ReminderScheduler.show(context, (title + text).hashCode(), title, text)
        }
        // Also redraw the widget so it highlights the session that's about to start.
        val pending = goAsync()
        CoroutineScope(Dispatchers.Default).launch {
            try { refreshAll(context, fetch = false) } finally { pending.finish() }
        }
    }
}

/** Alarms are cleared when the phone restarts or the app is updated; set them again. */
class RescheduleReceiver : BroadcastReceiver() {
    private val actions = setOf(
        Intent.ACTION_BOOT_COMPLETED,
        Intent.ACTION_MY_PACKAGE_REPLACED,
        Intent.ACTION_TIMEZONE_CHANGED,
        AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED,
    )

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action !in actions) return
        val pending = goAsync()
        CoroutineScope(Dispatchers.Default).launch {
            try { refreshAll(context, fetch = false) } finally { pending.finish() }
        }
    }
}
