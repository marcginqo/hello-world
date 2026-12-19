package com.ginqo.opsstaffing.data

import kotlinx.serialization.Serializable

/** One KPI tile on the KPI widget: a label and a DAX scalar expression, usually a measure reference such as `[Open Roles]`. */
@Serializable
data class KpiDef(
    val label: String,
    val expression: String,
)

/** Settings the user can change in the app. They're stored as JSON in DataStore. */
@Serializable
data class AppConfig(
    val workspaceId: String = "",
    val modelName: String = "",
    /** The semantic model ID, looked up from [modelName]. Cleared when the workspace or name changes. */
    val semanticModelId: String = "",
    val kpis: List<KpiDef> = emptyList(),
    val tableTitle: String = "Staffing",
    /** A full DAX query (starting with EVALUATE) whose first rows the table widget shows. */
    val tableQuery: String = "",
    val tableMaxRows: Int = 8,
    val refreshMinutes: Int = 30,
) {
    val hasWidgetContent: Boolean get() = kpis.isNotEmpty() || tableQuery.isNotBlank()

    companion object {
        const val MAX_KPIS = 4
        val REFRESH_CHOICES = listOf(15, 30, 60, 120, 240)
    }
}

@Serializable
data class KpiValue(val label: String, val display: String)

@Serializable
data class TableData(val columns: List<String>, val rows: List<List<String>>) {
    companion object {
        val EMPTY = TableData(emptyList(), emptyList())
    }
}

/** What the widgets show. The background refresh writes it and the widgets read it. */
@Serializable
data class WidgetSnapshot(
    val kpis: List<KpiValue> = emptyList(),
    val kpiError: String? = null,
    val table: TableData? = null,
    val tableError: String? = null,
    /** Epoch millis of the last successful refresh, or 0 if there hasn't been one. */
    val updatedAt: Long = 0L,
    /** The last refresh attempt failed as a whole: signed out, network down, and so on. */
    val status: Status = Status.NOT_CONFIGURED,
    val statusMessage: String? = null,
) {
    @Serializable
    enum class Status { OK, NOT_CONFIGURED, SIGN_IN_REQUIRED, ERROR }
}

/** A measure in the semantic model, as listed by INFO.VIEW.MEASURES(). */
data class MeasureInfo(val table: String, val name: String, val displayFolder: String = "")

/** A semantic model (dataset) in a workspace. */
@Serializable
data class SemanticModel(val id: String, val name: String)
