package com.ginqo.opsstaffing.data

import kotlinx.serialization.Serializable

/** One KPI tile on the KPI widget: a label and a DAX scalar expression, usually a measure reference such as `[Open Roles]`. */
@Serializable
data class KpiDef(
    val label: String,
    val expression: String,
    /**
     * Whether the WTD/MTD/QTD/YTD switch applies. Null means "not chosen": then periods apply unless the expression
     * uses @AsOfDate, because such an expression already sets its own date window and would ignore the period range.
     */
    val usePeriods: Boolean? = null,
    /** How the value is shown on the widgets and in the app. */
    val numberFormat: KpiFormat = KpiFormat.MODEL,
) {
    val periodsApply: Boolean get() = usePeriods ?: !Dax.containsAsOf(expression)

    /**
     * The expression sent to the model: as typed for [KpiFormat.MODEL], otherwise without an outer FORMAT(),
     * so the model returns the plain number and the app formats it.
     */
    val queryExpression: String get() = if (numberFormat == KpiFormat.MODEL) expression else Dax.unformatted(expression)
}

/** Settings the user can change in the app. They're stored as JSON in DataStore. */
@Serializable
data class AppConfig(
    /** Application (client) ID of the Entra ID app registration. */
    val clientId: String = "",
    /** Entra tenant: a GUID, a verified domain such as contoso.com, or "organizations". */
    val tenant: String = "",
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
    /** Whether and how a "current date" is passed to the model. */
    val asOfMode: AsOfMode = AsOfMode.OFF,
    /** For [AsOfMode.ROLLING]: how many months to go back from today. */
    val asOfMonthsBack: Int = 7,
    /** For [AsOfMode.FIXED]: an ISO date, e.g. 2026-05-18. */
    val asOfFixedDate: String = "",
    /**
     * Optional column that carries the date into the model, e.g. 'Reference Date'[Date].
     * When set, every KPI is evaluated with that column filtered to the as-of date.
     */
    val asOfColumn: String = "",
    /** The date column the to-date periods filter, usually the date table's date, e.g. 'Date'[Date]. Empty turns periods off. */
    val periodColumn: String = "",
    /** The first day of the week for WTD: MONDAY or SUNDAY. */
    val weekStart: String = "MONDAY",
    /** The period a newly placed KPI widget shows. */
    val defaultPeriod: Period = Period.YTD,
    /** Optional scope filter for every KPI, like the web app's scope: a column, e.g. 'Scope'[Name] ... */
    val scopeColumn: String = "",
    /** ... and the values to keep, as DAX literals, e.g. "EMS Operations" (with quotes) or 42. */
    val scopeValues: List<String> = emptyList(),
    /** Draw a trend line of the last [Dax.TREND_WEEKS] weeks under each KPI on the widget. Needs [periodColumn]. */
    val showTrends: Boolean = true,
) {
    val scopeEnabled: Boolean get() = scopeColumn.isNotBlank() && scopeValues.isNotEmpty()

    /** "EMS Operations" (or "A, B") for display, or null when no scope is set. */
    val scopeLabel: String? get() = if (scopeEnabled) scopeValues.joinToString(", ") { Dax.literalDisplay(it) } else null

    val periodsEnabled: Boolean get() = periodColumn.isNotBlank()

    /** True when trend lines are wanted and can be computed (they filter the period column by week). */
    val trendsEnabled: Boolean get() = showTrends && periodsEnabled

    val hasWidgetContent: Boolean get() = kpis.isNotEmpty() || tableQuery.isNotBlank()

    /** The settings that change query results without changing the KPI list or the table query. */
    val asOfSettings: List<Any> get() = listOf(
        asOfMode, asOfMonthsBack, asOfFixedDate.trim(), asOfColumn.trim(), periodColumn.trim(), weekStart,
        scopeColumn.trim(), scopeValues,
    )

    companion object {
        const val MAX_KPIS = 4
        val REFRESH_CHOICES = listOf(15, 30, 60, 120, 240)
    }
}

@Serializable
data class KpiValue(
    val label: String,
    /** The value without a period switch, or for the default period. */
    val display: String,
    /** The value for each to-date period. Empty when periods are off or don't apply to this KPI. */
    val periods: Map<Period, String> = emptyMap(),
    /**
     * Weekly values for the widget's trend line, oldest first, ending with the week of the as-of date
     * (see [Dax.trendQuery]). Empty when trends are off or couldn't be loaded; null entries are blank weeks.
     */
    val trend: List<Double?> = emptyList(),
) {
    fun valueFor(period: Period): String = periods[period] ?: display
}

@Serializable
data class TableData(
    val columns: List<String>,
    val rows: List<List<String>>,
    /** Columns left out because the widget can't show them (Glance allows at most 10 children per row). */
    val droppedColumns: Int = 0,
) {
    companion object {
        val EMPTY = TableData(emptyList(), emptyList())
        /** The most columns a widget row can show. */
        const val MAX_WIDGET_COLUMNS = 6
    }
}

/** What the widgets show. The background refresh writes it and the widgets read it. */
@Serializable
data class WidgetSnapshot(
    val kpis: List<KpiValue> = emptyList(),
    /** The KPI definitions [kpis] were computed from, so stale values are never shown under new definitions. */
    val kpiSource: List<KpiDef> = emptyList(),
    val kpiError: String? = null,
    /** Epoch millis when [kpis] were last fetched successfully, or 0. */
    val kpisUpdatedAt: Long = 0L,
    /** The as-of date (ISO) [kpis] were computed for, or empty if none was passed. */
    val kpiAsOf: String = "",
    /** The day the to-date periods ended on (ISO), with each period's first day. Empty when periods are off. */
    val kpiPeriodEnd: String = "",
    val kpiPeriodStarts: Map<Period, String> = emptyMap(),
    val table: TableData? = null,
    /** The DAX query [table] came from. */
    val tableSource: String = "",
    val tableError: String? = null,
    /** Epoch millis when [table] was last fetched successfully, or 0. */
    val tableUpdatedAt: Long = 0L,
    /** The as-of date (ISO) [table] was computed for, or empty if none was passed. */
    val tableAsOf: String = "",
    /** The last refresh attempt failed as a whole: signed out, network down, and so on. */
    val status: Status = Status.NOT_CONFIGURED,
    val statusMessage: String? = null,
) {
    @Serializable
    enum class Status { OK, NOT_CONFIGURED, SIGN_IN_REQUIRED, ERROR }
}

/** A measure in the semantic model, as listed by INFO.VIEW.MEASURES(). */
data class MeasureInfo(
    val table: String,
    val name: String,
    val displayFolder: String = "",
    /** The measure's static format string, e.g. "0.0%" or "\$#,0". Blank for dynamic or default formats. */
    val formatString: String = "",
)

/** A column in the model, as a DAX reference such as 'Reference Date'[Date]. */
data class DateColumn(val table: String, val column: String) {
    val reference: String get() = Dax.columnRef(table, column)
}

/** A semantic model (dataset) in a workspace. */
@Serializable
data class SemanticModel(val id: String, val name: String)
