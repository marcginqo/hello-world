package app.boeddha.pet.data

import android.app.AppOpsManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Process
import java.time.LocalDate
import java.time.ZoneId

/** Today's screen time, worked out from app open and close events. */
object ScreenTime {
    // UsageEvents.Event types (stable values; names differ across API levels)
    private const val RESUMED = 1
    private const val PAUSED = 2
    private const val SCREEN_OFF = 16
    private const val STOPPED = 23

    fun hasAccess(context: Context): Boolean {
        val ops = context.getSystemService(AppOpsManager::class.java)
        val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ops.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
        } else {
            @Suppress("DEPRECATION")
            ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
        }
        return mode == AppOpsManager.MODE_ALLOWED
    }

    /** Minutes spent in apps today, not counting the home screen. Null without usage access. */
    fun todayMinutes(context: Context): Int? {
        if (!hasAccess(context)) return null
        val usm = context.getSystemService(UsageStatsManager::class.java)
        val start = LocalDate.now().atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli()
        val now = System.currentTimeMillis()
        val home = homePackage(context)

        val events = usm.queryEvents(start, now)
        val event = UsageEvents.Event()
        val openSince = HashMap<String, Long>()
        var total = 0L
        while (events.hasNextEvent()) {
            events.getNextEvent(event)
            val pkg = event.packageName ?: continue
            when (event.eventType) {
                RESUMED -> if (pkg != home) openSince.putIfAbsent(pkg, event.timeStamp)
                PAUSED, STOPPED -> openSince.remove(pkg)?.let { total += event.timeStamp - it }
                SCREEN_OFF -> {
                    openSince.values.forEach { total += event.timeStamp - it }
                    openSince.clear()
                }
            }
        }
        openSince.values.forEach { total += now - it }
        return (total / 60_000).toInt()
    }

    private fun homePackage(context: Context): String? {
        val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
        return context.packageManager
            .resolveActivity(intent, PackageManager.MATCH_DEFAULT_ONLY)
            ?.activityInfo?.packageName
    }
}
