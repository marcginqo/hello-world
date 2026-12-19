package com.ginqo.opsstaffing.work

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.ginqo.opsstaffing.graph
import com.ginqo.opsstaffing.widget.hasAnyWidget
import java.util.concurrent.TimeUnit

class RefreshWorker(appContext: Context, params: WorkerParameters) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result =
        when (applicationContext.graph.refresher.refresh().outcome) {
            Refresher.Outcome.SUCCESS, Refresher.Outcome.NOT_CONFIGURED -> Result.success()
            Refresher.Outcome.FAILED -> Result.failure()
            Refresher.Outcome.RETRY -> if (runAttemptCount < MAX_RETRIES) Result.retry() else Result.failure()
        }

    companion object {
        private const val PERIODIC = "ops-staffing-refresh"
        private const val ONE_OFF = "ops-staffing-refresh-now"
        private const val MAX_RETRIES = 3

        private val networkConstraint = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build()

        /**
         * Schedules the periodic refresh, but only while at least one widget is on the home screen.
         * Pass [replace] = true when the interval changes.
         */
        fun schedule(context: Context, minutes: Int, replace: Boolean = false) {
            if (!hasAnyWidget(context)) return
            val request = PeriodicWorkRequestBuilder<RefreshWorker>(
                minutes.coerceAtLeast(15).toLong(), TimeUnit.MINUTES
            ).setConstraints(networkConstraint).build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                PERIODIC,
                if (replace) ExistingPeriodicWorkPolicy.UPDATE else ExistingPeriodicWorkPolicy.KEEP,
                request,
            )
        }

        /** Refreshes once, as soon as possible. The widget's refresh button and settings changes use this. */
        fun refreshNow(context: Context) {
            if (!hasAnyWidget(context)) return
            val request = OneTimeWorkRequestBuilder<RefreshWorker>()
                .setConstraints(networkConstraint)
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork(ONE_OFF, ExistingWorkPolicy.REPLACE, request)
        }

        fun cancelAll(context: Context) {
            WorkManager.getInstance(context).apply {
                cancelUniqueWork(PERIODIC)
                cancelUniqueWork(ONE_OFF)
            }
        }
    }
}
