package app.boeddha.pet.data

import android.content.Context
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.HealthConnectFeatures
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.time.TimeRangeFilter
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

/** Today's step count from Health Connect (Google Fit, Samsung Health, Fitbit, watches…). */
object StepsReader {
    val STEPS = HealthPermission.getReadPermission(StepsRecord::class)
    const val BACKGROUND = HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND

    fun status(context: Context): Int = HealthConnectClient.getSdkStatus(context)

    fun isAvailable(context: Context) = status(context) == HealthConnectClient.SDK_AVAILABLE

    /** The permissions to ask for: steps, plus background reading where the phone supports it. */
    suspend fun permissionsToRequest(context: Context): Set<String> {
        if (!isAvailable(context)) return emptySet()
        val client = HealthConnectClient.getOrCreate(context)
        val background = client.features.getFeatureStatus(
            HealthConnectFeatures.FEATURE_READ_HEALTH_DATA_IN_BACKGROUND
        ) == HealthConnectFeatures.FEATURE_STATUS_AVAILABLE
        return if (background) setOf(STEPS, BACKGROUND) else setOf(STEPS)
    }

    suspend fun hasPermission(context: Context): Boolean {
        if (!isAvailable(context)) return false
        return HealthConnectClient.getOrCreate(context)
            .permissionController.getGrantedPermissions().contains(STEPS)
    }

    /** Null when Health Connect is missing, not allowed, or can't be read right now. */
    suspend fun todaySteps(context: Context): Int? {
        if (!hasPermission(context)) return null
        val start = LocalDate.now().atStartOfDay(ZoneId.systemDefault()).toInstant()
        return try {
            val result = HealthConnectClient.getOrCreate(context).aggregate(
                AggregateRequest(setOf(StepsRecord.COUNT_TOTAL), TimeRangeFilter.between(start, Instant.now()))
            )
            (result[StepsRecord.COUNT_TOTAL] ?: 0L).toInt()
        } catch (e: Exception) {
            // Without background permission, reads fail while the app is closed.
            null
        }
    }
}
