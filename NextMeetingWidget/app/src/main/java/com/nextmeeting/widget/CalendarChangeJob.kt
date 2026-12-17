package com.nextmeeting.widget

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.provider.CalendarContract

/**
 * Re-renders the widget whenever anything in the calendar provider changes (new invite,
 * moved meeting, RSVP, sync). Content-trigger jobs fire once, so it re-arms itself each time.
 *
 * Re-arming has to happen after [jobFinished]: while this job runs, JobScheduler still reports
 * it as pending, so a "schedule if not already scheduled" check would skip it and the
 * watcher would be gone after the first change.
 */
class CalendarChangeJob : JobService() {

    override fun onStartJob(params: JobParameters): Boolean {
        Thread {
            try {
                NextMeetingWidget.refreshAll(applicationContext)
            } finally {
                jobFinished(params, false)
                schedule(applicationContext, force = true)
            }
        }.start()
        return true
    }

    /** If the system interrupts us, keep the job (and its content trigger) instead of dropping it. */
    override fun onStopJob(params: JobParameters): Boolean = true

    companion object {
        private const val JOB_ID = 4242

        /**
         * Arms the calendar watcher. Without [force], an already-armed watcher is left alone so
         * frequent widget refreshes don't keep resetting its debounce window.
         */
        fun schedule(context: Context, force: Boolean = false) {
            val scheduler = context.getSystemService(JobScheduler::class.java)
            if (!force && scheduler.getPendingJob(JOB_ID) != null) return
            val job = JobInfo.Builder(JOB_ID, ComponentName(context, CalendarChangeJob::class.java))
                .addTriggerContentUri(
                    JobInfo.TriggerContentUri(
                        CalendarContract.CONTENT_URI,
                        JobInfo.TriggerContentUri.FLAG_NOTIFY_FOR_DESCENDANTS,
                    )
                )
                .setTriggerContentUpdateDelay(3_000)
                .setTriggerContentMaxDelay(30_000)
                .build()
            scheduler.schedule(job)
        }

        fun cancel(context: Context) {
            context.getSystemService(JobScheduler::class.java).cancel(JOB_ID)
        }
    }
}
