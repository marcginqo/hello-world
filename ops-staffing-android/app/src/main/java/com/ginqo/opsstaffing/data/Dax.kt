package com.ginqo.opsstaffing.data

/** Builds the DAX the app sends to the executeQueries endpoint. */
object Dax {

    /** Column names in the ROW() query that fetches every KPI in one round trip. */
    fun kpiColumn(index: Int) = "k$index"

    /**
     * One query for every KPI: `EVALUATE ROW("k0", <expr0>, "k1", <expr1>, ...)`.
     * Each expression is wrapped in parentheses so an expression with operators can't change the query's structure,
     * and sits on its own lines so a trailing `//` or `--` comment can't swallow the closing parenthesis.
     */
    fun kpiQuery(kpis: List<KpiDef>): String {
        require(kpis.isNotEmpty()) { "No KPIs configured" }
        val args = kpis.mapIndexed { i, k ->
            "\"${kpiColumn(i)}\", (\n${k.expression.trim()}\n)"
        }
        return "EVALUATE ROW(" + args.joinToString(", ") + ")"
    }

    /** The KPI expression for a measure: wrapped in FORMAT when it has a static format string (raw query results ignore format strings). */
    fun measureKpiExpression(name: String, formatString: String): String =
        if (formatString.isBlank()) measureRef(name) else "FORMAT(${measureRef(name)}, ${stringLiteral(formatString)})"

    /** The KPI query with a single expression, used to work out which KPI broke the combined query. */
    fun singleKpiQuery(kpi: KpiDef): String = kpiQuery(listOf(kpi))

    /** A DAX reference to a measure. Measure names are unique in a model, so no table prefix is needed. */
    fun measureRef(name: String): String = "[" + name.replace("]", "]]") + "]"

    /** Quotes a DAX string literal. */
    fun stringLiteral(s: String): String = "\"" + s.replace("\"", "\"\"") + "\""

    /** Lists the model's measures. This needs read access to the model. */
    const val LIST_MEASURES = "EVALUATE INFO.VIEW.MEASURES()"

    /** Lists tables and columns. This needs read access only. */
    const val LIST_COLUMNS = "EVALUATE COLUMNSTATISTICS()"
}
