package app.nextrace.data

import android.content.Context
import androidx.glance.appwidget.updateAll
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import app.nextrace.reminders.ReminderScheduler
import app.nextrace.widget.NextRaceWidget
import java.util.concurrent.TimeUnit

/**
 * Updates the calendar when needed ([fetch]), sets the reminders again and redraws the widgets.
 * Returns the calendar state, including any loading error.
 */
suspend fun refreshAll(context: Context, fetch: Boolean = true, force: Boolean = false): CalendarState {
    val state = if (fetch) CalendarRepository.refresh(context, force) else CalendarRepository.cached(context)
    ReminderScheduler.reschedule(context)
    NextRaceWidget().updateAll(context)
    return state
}

/**
 * Every 30 minutes: redraw the countdown, and download the calendar when the saved copy is over
 * 12 hours old. The download itself is skipped while there's no connection.
 */
class RefreshWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        refreshAll(applicationContext, fetch = true)
        return Result.success()
    }

    companion object {
        private const val NAME = "next-race-refresh"

        fun schedule(context: Context) {
            val request = PeriodicWorkRequestBuilder<RefreshWorker>(30, TimeUnit.MINUTES)
                .setConstraints(Constraints.NONE)
                .build()
            WorkManager.getInstance(context)
                .enqueueUniquePeriodicWork(NAME, ExistingPeriodicWorkPolicy.KEEP, request)
        }
    }
}
