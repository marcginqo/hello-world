package app.boeddha.pet.data

import android.content.Context
import androidx.glance.appwidget.updateAll
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import app.boeddha.pet.widget.BoeddhaWidget
import java.util.concurrent.TimeUnit

/** Reads the latest numbers, saves them and redraws every Boeddha widget. */
suspend fun refreshPet(context: Context) {
    PetStore.saveToday(
        context,
        steps = StepsReader.todaySteps(context),
        screenMinutes = ScreenTime.todayMinutes(context),
    )
    BoeddhaWidget().updateAll(context)
}

/** Runs [refreshPet] about every 30 minutes, the most Android allows for widgets in practice. */
class RefreshWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        refreshPet(applicationContext)
        return Result.success()
    }

    companion object {
        private const val NAME = "boeddha-refresh"

        fun schedule(context: Context) {
            val request = PeriodicWorkRequestBuilder<RefreshWorker>(30, TimeUnit.MINUTES).build()
            WorkManager.getInstance(context)
                .enqueueUniquePeriodicWork(NAME, ExistingPeriodicWorkPolicy.KEEP, request)
        }

        fun cancel(context: Context) {
            WorkManager.getInstance(context).cancelUniqueWork(NAME)
        }
    }
}
