package com.ginqo.opsstaffing.data

import java.time.LocalDate

/** Builds the DAX the app sends to the executeQueries endpoint. */
object Dax {

    /** Column names in the ROW() query that fetches every KPI in one round trip. */
    fun kpiColumn(index: Int) = "k$index"

    /**
     * One query for every KPI: `EVALUATE ROW("k0", <expr0>, "k1", <expr1>, ...)`.
     * Each expression is wrapped in parentheses so an expression with operators can't change the query's structure,
     * and sits on its own lines so a trailing `//` or `--` comment can't swallow the closing parenthesis.
     */
    fun kpiQuery(kpis: List<KpiDef>, asOf: LocalDate? = null, asOfColumn: String = ""): String {
        require(kpis.isNotEmpty()) { "No KPIs configured" }
        val args = kpis.mapIndexed { i, k ->
            "\"${kpiColumn(i)}\", (\n${kpiExpression(k.expression, asOf, asOfColumn)}\n)"
        }
        return "EVALUATE ROW(" + args.joinToString(", ") + ")"
    }

    /** The KPI expression for a measure: wrapped in FORMAT when it has a static format string (raw query results ignore format strings). */
    fun measureKpiExpression(name: String, formatString: String): String =
        if (formatString.isBlank()) measureRef(name) else "FORMAT(${measureRef(name)}, ${stringLiteral(formatString)})"

    /** The KPI query with a single expression, used to work out which KPI broke the combined query. */
    fun singleKpiQuery(kpi: KpiDef, asOf: LocalDate? = null, asOfColumn: String = ""): String =
        kpiQuery(listOf(kpi), asOf, asOfColumn)

    /** The placeholder users can type in KPI expressions and table queries. It's replaced by the as-of date. */
    const val AS_OF_PLACEHOLDER = "@AsOfDate"
    private val placeholderRegex = Regex("@AsOfDate\\b", RegexOption.IGNORE_CASE)

    /** A DAX date literal: DATE(2026, 5, 18). */
    fun dateLiteral(d: LocalDate): String = "DATE(${d.year}, ${d.monthValue}, ${d.dayOfMonth})"

    /** True when [text] uses the @AsOfDate placeholder. */
    fun containsAsOf(text: String): Boolean = placeholderRegex.containsMatchIn(text)

    /** Replaces @AsOfDate with the as-of date, or with TODAY() when no as-of date is set. */
    fun substituteAsOf(text: String, asOf: LocalDate?): String =
        placeholderRegex.replace(text) { asOf?.let(::dateLiteral) ?: "TODAY()" }

    /**
     * One KPI expression with the as-of date applied: placeholders replaced, and, when [asOfColumn] is given,
     * evaluated with that column filtered to the date.
     */
    fun kpiExpression(expression: String, asOf: LocalDate?, asOfColumn: String): String {
        val expr = substituteAsOf(expression.trim(), asOf)
        if (asOf == null || asOfColumn.isBlank()) return expr
        return "CALCULATE(\n$expr\n, TREATAS({${dateLiteral(asOf)}}, ${asOfColumn.trim()}))"
    }

    /** A DAX column reference: 'Table Name'[Column]. */
    fun columnRef(table: String, column: String): String =
        "'" + table.replace("'", "''") + "'" + measureRef(column)

    /** Lists the model's columns with their data types, to find date columns. */
    const val LIST_COLUMNS_INFO = "EVALUATE INFO.VIEW.COLUMNS()"

    /** A DAX reference to a measure. Measure names are unique in a model, so no table prefix is needed. */
    fun measureRef(name: String): String = "[" + name.replace("]", "]]") + "]"

    /** Quotes a DAX string literal. */
    fun stringLiteral(s: String): String = "\"" + s.replace("\"", "\"\"") + "\""

    /** Lists the model's measures. This needs read access to the model. */
    const val LIST_MEASURES = "EVALUATE INFO.VIEW.MEASURES()"

    /** Lists tables and columns. This needs read access only. */
    const val LIST_COLUMNS = "EVALUATE COLUMNSTATISTICS()"
}
