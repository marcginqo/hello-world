package com.ginqo.opsstaffing.data

import java.time.DayOfWeek
import java.time.LocalDate

/**
 * What a KPI query needs to know besides the expressions: the as-of date and how it reaches the model,
 * and the column and week start used for to-date periods.
 */
data class DaxContext(
    val asOf: LocalDate? = null,
    val asOfColumn: String = "",
    val periodColumn: String = "",
    val weekStart: DayOfWeek = DayOfWeek.MONDAY,
    val today: LocalDate = LocalDate.now(),
    val scopeColumn: String = "",
    val scopeValues: List<String> = emptyList(),
) {
    /** Periods end on the as-of date, or today when there is none. */
    val periodEnd: LocalDate get() = asOf ?: today
    val periodsEnabled: Boolean get() = periodColumn.isNotBlank()

    companion object {
        fun from(config: AppConfig, today: LocalDate = LocalDate.now()) = DaxContext(
            asOf = AsOf.resolve(config, today),
            asOfColumn = config.asOfColumn.trim(),
            periodColumn = config.periodColumn.trim(),
            weekStart = Periods.parseWeekStart(config.weekStart),
            today = today,
            scopeColumn = if (config.scopeEnabled) config.scopeColumn.trim() else "",
            scopeValues = if (config.scopeEnabled) config.scopeValues else emptyList(),
        )
    }
}

/** Builds the DAX the app sends to the executeQueries endpoint. */
object Dax {

    /** Column names in the ROW() query that fetches every KPI in one round trip. */
    fun kpiColumn(index: Int) = "k$index"

    /**
     * One query for every KPI: `EVALUATE ROW("k0", <expr0>, "k1", <expr1>, ...)`.
     * Each expression is wrapped in parentheses so an expression with operators can't change the query's structure,
     * and sits on its own lines so a trailing `//` or `--` comment can't swallow the closing parenthesis.
     */
    fun kpiQuery(kpis: List<KpiDef>, asOf: LocalDate? = null, asOfColumn: String = ""): String =
        kpiQuery(kpis, DaxContext(asOf = asOf, asOfColumn = asOfColumn))

    /**
     * Like [kpiQuery] above, with to-date periods: when periods are on, a KPI that uses them gets one column per
     * period ("k0_WTD", "k0_MTD", ...), so switching period on the widget needs no new query.
     */
    fun kpiQuery(kpis: List<KpiDef>, ctx: DaxContext): String {
        require(kpis.isNotEmpty()) { "No KPIs configured" }
        val args = kpis.flatMapIndexed { i, k ->
            kpiColumns(k, ctx).map { p -> "\"${kpiColumn(i, p)}\", (\n${kpiExpression(k.queryExpression, ctx, p)}\n)" }
        }
        return "EVALUATE ROW(" + args.joinToString(", ") + ")"
    }

    /** The periods a KPI is queried for: every period when periods are on and apply to it, otherwise just one (null). */
    fun kpiColumns(kpi: KpiDef, ctx: DaxContext): List<Period?> =
        if (ctx.periodsEnabled && kpi.periodsApply) Period.entries else listOf(null)

    /** The ROW() column name for KPI [index] and [period]: "k0", or "k0_YTD". */
    fun kpiColumn(index: Int, period: Period?): String = if (period == null) kpiColumn(index) else "k${index}_${period.name}"

    /**
     * One KPI expression with everything applied, from the inside out:
     *  1. @AsOfDate placeholders replaced,
     *  2. the period range on the period column (inner CALCULATE, so it overrides the as-of filter when both use the same column),
     *  3. the as-of date on the as-of column,
     *  4. the scope filter (e.g. 'Scope'[Name] = "EMS Operations").
     */
    fun kpiExpression(expression: String, ctx: DaxContext, period: Period?): String =
        rangeExpression(expression, ctx, period?.let { Periods.start(it, ctx.periodEnd, ctx.weekStart) to ctx.periodEnd })

    /** Like [kpiExpression], for any date range on the period column (first and last day, both included), or none. */
    fun rangeExpression(expression: String, ctx: DaxContext, range: Pair<LocalDate, LocalDate>?): String {
        var expr = substituteAsOf(expression.trim(), ctx.asOf)
        if (range != null && ctx.periodsEnabled) {
            val col = ctx.periodColumn.trim()
            // "< the next day" rather than "<= the end day", so a date-and-time column keeps the whole last day.
            expr = "CALCULATE(\n$expr\n, $col >= ${dateLiteral(range.first)} && $col < ${dateLiteral(range.second.plusDays(1))})"
        }
        if (ctx.asOf != null && ctx.asOfColumn.isNotBlank()) {
            expr = "CALCULATE(\n$expr\n, TREATAS({${dateLiteral(ctx.asOf)}}, ${ctx.asOfColumn.trim()}))"
        }
        if (ctx.scopeColumn.isNotBlank() && ctx.scopeValues.isNotEmpty()) {
            expr = "CALCULATE(\n$expr\n, TREATAS({${ctx.scopeValues.joinToString(", ")}}, ${ctx.scopeColumn.trim()}))"
        }
        return expr
    }

    /** How many weeks a trend line covers. */
    const val TREND_WEEKS = 8

    /**
     * The weeks of a trend line, oldest first: the last [TREND_WEEKS] complete weeks (by [DaxContext.weekStart])
     * before the as-of date's week. The current, unfinished week is left out: for totals such as hours or cost
     * it would always look like a sharp drop at the end of the line.
     */
    fun trendWeeks(ctx: DaxContext, weeks: Int = TREND_WEEKS): List<Pair<LocalDate, LocalDate>> {
        val currentWeekStart = Periods.start(Period.WTD, ctx.periodEnd, ctx.weekStart)
        return (weeks downTo 1).map { back ->
            val start = currentWeekStart.minusWeeks(back.toLong())
            start to start.plusDays(6)
        }
    }

    /** The ROW() column name for week [week] of KPI [index]'s trend: "t0_7". */
    fun trendColumn(index: Int, week: Int) = "t${index}_$week"

    /** True when KPI [kpi] gets a trend line: trends need the period column, and KPIs that use periods. */
    fun hasTrend(kpi: KpiDef, ctx: DaxContext) = ctx.periodsEnabled && kpi.periodsApply

    /**
     * One query for the trend lines of every KPI that uses periods: the KPI's unformatted value for each week
     * of [trendWeeks], with the as-of date and scope applied like the KPI itself. Null when no KPI has a trend.
     */
    fun trendQuery(
        kpis: List<KpiDef>, ctx: DaxContext, weeks: Int = TREND_WEEKS, include: (Int) -> Boolean = { true },
    ): String? {
        val ranges = trendWeeks(ctx, weeks)
        val args = kpis.flatMapIndexed { i, k ->
            // [include] leaves out KPIs whose expression already failed: one bad expression would fail the whole query.
            if (!hasTrend(k, ctx) || !include(i)) emptyList()
            else ranges.mapIndexed { w, r -> "\"${trendColumn(i, w)}\", (\n${rangeExpression(unformatted(k.expression), ctx, r)}\n)" }
        }
        return if (args.isEmpty()) null else "EVALUATE ROW(" + args.joinToString(", ") + ")"
    }

    /**
     * FORMAT(<expr>, "...") → <expr>, so a trend gets numbers rather than text formatted in the model's culture.
     * The first argument may be any expression: nested parentheses, strings, 'table' names and [column] names are
     * skipped when looking for the comma between the arguments. Other expressions are kept as they are.
     */
    fun unformatted(expression: String): String {
        val text = expression.trim()
        val open = Regex("""^FORMAT\s*\(""", RegexOption.IGNORE_CASE).find(text) ?: return expression
        var depth = 0
        var firstArgEnd = -1
        var i = open.range.last + 1
        while (i < text.length) {
            when (val c = text[i]) {
                '"', '\'' -> { // string or quoted table name; a doubled quote is an escaped quote
                    i++
                    while (i < text.length && !(text[i] == c && text.getOrNull(i + 1) != c)) i += if (text[i] == c) 2 else 1
                }
                '[' -> { // column or measure name; ]] is an escaped ]
                    i++
                    while (i < text.length && !(text[i] == ']' && text.getOrNull(i + 1) != ']')) i += if (text[i] == ']') 2 else 1
                }
                '(' -> depth++
                ')' -> {
                    if (depth == 0) {
                        // The FORMAT call must be the whole expression, and must have had its second argument.
                        return if (i == text.length - 1 && firstArgEnd > 0) text.substring(open.range.last + 1, firstArgEnd).trim()
                        else expression
                    }
                    depth--
                }
                ',' -> if (depth == 0 && firstArgEnd < 0) firstArgEnd = i
            }
            i++
        }
        return expression
    }

    /** A DAX literal for a value returned by a query: a quoted string, a number, or TRUE()/FALSE(). */
    fun literalFor(value: kotlinx.serialization.json.JsonPrimitive): String? = when {
        value is kotlinx.serialization.json.JsonNull -> null
        value.isString -> isoDateTimeLiteral(value.content) ?: stringLiteral(value.content)
        value.content == "true" -> "TRUE()"
        value.content == "false" -> "FALSE()"
        else -> value.content
    }

    private val ISO_DATE_TIME = Regex("""^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d+)?$""")
    private val DATE_LITERAL = Regex("""^DATE\((\d+), (\d+), (\d+)\)( \+ TIME\((\d+), (\d+), (\d+)\))?$""")

    /**
     * executeQueries returns date/time cells as ISO strings ("2026-05-18T00:00:00"). Comparing those as
     * text against a date column fails, so they become DATE(...) (+ TIME(...)) literals.
     */
    private fun isoDateTimeLiteral(s: String): String? {
        val m = ISO_DATE_TIME.matchEntire(s) ?: return null
        val (y, mo, d, h, mi, se) = m.destructured
        val date = "DATE(${y.toInt()}, ${mo.toInt()}, ${d.toInt()})"
        return if (h.toInt() == 0 && mi.toInt() == 0 && se.toInt() == 0) date
        else "$date + TIME(${h.toInt()}, ${mi.toInt()}, ${se.toInt()})"
    }

    /** The readable form of a literal from [literalFor]: "EMS Operations" without quotes. */
    fun literalDisplay(literal: String): String = when {
        literal.length >= 2 && literal.startsWith("\"") && literal.endsWith("\"") ->
            literal.substring(1, literal.length - 1).replace("\"\"", "\"")
        literal == "TRUE()" -> "True"
        literal == "FALSE()" -> "False"
        DATE_LITERAL.matches(literal) -> DATE_LITERAL.matchEntire(literal)!!.destructured.let { (y, m, d) ->
            val date = "%04d-%02d-%02d".format(y.toInt(), m.toInt(), d.toInt())
            if (literal.contains("TIME(")) {
                val g = DATE_LITERAL.matchEntire(literal)!!.groupValues
                "$date %02d:%02d:%02d".format(g[5].toInt(), g[6].toInt(), g[7].toInt())
            } else date
        }
        else -> literal
    }

    /** Up to 500 distinct values of a column, for the scope picker. */
    fun distinctValuesQuery(column: String): String =
        "EVALUATE TOPN($SCOPE_VALUE_LIMIT, DISTINCT(${column.trim()}), ${column.trim()}, ASC)"

    /** Most values the scope picker loads for one column. */
    const val SCOPE_VALUE_LIMIT = 500

    /** The KPI expression for a measure: wrapped in FORMAT when it has a static format string (raw query results ignore format strings). */
    fun measureKpiExpression(name: String, formatString: String): String =
        if (formatString.isBlank()) measureRef(name) else "FORMAT(${measureRef(name)}, ${stringLiteral(formatString)})"

    /** The KPI query with a single expression, used to work out which KPI broke the combined query. */
    fun singleKpiQuery(kpi: KpiDef, ctx: DaxContext): String = kpiQuery(listOf(kpi), ctx)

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
    fun kpiExpression(expression: String, asOf: LocalDate?, asOfColumn: String): String =
        kpiExpression(expression, DaxContext(asOf = asOf, asOfColumn = asOfColumn), null)

    /** Compares two column references, ignoring whitespace, case and optional quotes around the table name. */
    fun sameColumn(a: String, b: String): Boolean {
        fun norm(s: String) = s.trim().lowercase().replace(Regex("\\s+"), " ").let { r ->
            val i = r.indexOf('[')
            if (i <= 0) r else r.substring(0, i).trim().removeSurrounding("'") + r.substring(i)
        }
        return a.isNotBlank() && b.isNotBlank() && norm(a) == norm(b)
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
