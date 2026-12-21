package com.ginqo.opsstaffing.data

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import java.text.DecimalFormat
import java.text.DecimalFormatSymbols
import java.util.Locale

/** The first table returned by an executeQueries call. Keys look like `[k0]`, `Table[Column]` or `[Column]`. */
data class QueryTable(val columns: List<String>, val rows: List<Map<String, JsonElement>>) {

    fun cell(row: Int, column: String): JsonElement? =
        rows.getOrNull(row)?.let { r -> r[column] ?: r.entries.firstOrNull { shortName(it.key) == column }?.value }

    fun toTableData(
        maxRows: Int,
        maxColumns: Int = Int.MAX_VALUE,
        locale: Locale = Locale.getDefault(),
    ): TableData {
        val shown = columns.take(maxColumns)
        return TableData(
            columns = shown.map(::shortName),
            rows = rows.take(maxRows).map { r -> shown.map { c -> QueryResults.format(r[c], locale) } },
            droppedColumns = columns.size - shown.size,
        )
    }

    companion object {
        /** `Table[Column]` or `[Column]` becomes `Column`. */
        fun shortName(key: String): String {
            val open = key.indexOf('[')
            return if (open >= 0 && key.endsWith("]")) key.substring(open + 1, key.length - 1).replace("]]", "]") else key
        }
    }
}

class PowerBiQueryException(message: String, val httpCode: Int? = null) : Exception(message)

object QueryResults {

    private val json = Json { ignoreUnknownKeys = true }

    /**
     * Parses an executeQueries response body. Throws [PowerBiQueryException] if the response holds an error.
     * Shape: {"results":[{"tables":[{"rows":[{...}]}], "error":{...}}], "error":{...}}
     */
    fun parse(body: String): QueryTable {
        val root = runCatching { json.parseToJsonElement(body).jsonObject }
            .getOrElse { throw PowerBiQueryException("Couldn't read the response from Power BI") }
        errorMessage(root["error"])?.let { throw PowerBiQueryException(it) }
        val result = (root["results"] as? JsonArray)?.firstOrNull() as? JsonObject
            ?: throw PowerBiQueryException("Power BI returned no results")
        errorMessage(result["error"])?.let { throw PowerBiQueryException(it) }
        val table = (result["tables"] as? JsonArray)?.firstOrNull() as? JsonObject
        errorMessage(table?.get("error"))?.let { throw PowerBiQueryException(it) }
        val rows = (table?.get("rows") as? JsonArray)?.map { it.jsonObject.toMap() } ?: emptyList()
        // Columns come from the union of row keys, in first-seen order. A null cell can be missing from a row.
        val columns = LinkedHashSet<String>().apply { rows.forEach { addAll(it.keys) } }.toList()
        return QueryTable(columns, rows)
    }

    /**
     * Pulls a readable message out of a Power BI error object, whichever shape it has:
     *  {"code":"...","message":"..."}
     *  {"code":"DatasetExecuteQueriesError","pbi.error":{"details":[{"code":"DetailsMessage","detail":{"value":"..."}}]}}
     */
    fun errorMessage(error: JsonElement?): String? {
        val obj = error as? JsonObject ?: return null
        val details = (obj["pbi.error"] as? JsonObject)?.get("details") as? JsonArray
        // Keep the readable details. AnalysisServicesErrorCode is just a number, so leave it out.
        val detailText = details?.mapNotNull { d ->
            val dObj = d as? JsonObject ?: return@mapNotNull null
            val code = (dObj["code"] as? JsonPrimitive)?.content
            val value = ((dObj["detail"] as? JsonObject)?.get("value") as? JsonPrimitive)?.content
            if (value.isNullOrBlank() || code == "AnalysisServicesErrorCode") null else value
        }?.distinct()?.joinToString(" ")
        val message = (obj["message"] as? JsonPrimitive)?.content
        val code = (obj["code"] as? JsonPrimitive)?.content
        return when {
            !detailText.isNullOrBlank() -> detailText
            !message.isNullOrBlank() -> message
            !code.isNullOrBlank() -> code
            else -> "Power BI returned an error"
        }
    }

    /**
     * Formats a raw value for display: whole numbers with digit grouping, and text as is.
     * Decimals keep 2 places, or 4 below 1, so small ratios like 0.004 don't show as 0.
     * Measures with a format string are wrapped in FORMAT() when added, so they arrive as text.
     */
    fun format(value: JsonElement?, locale: Locale = Locale.getDefault()): String {
        if (value == null || value is JsonNull) return "–"
        if (value !is JsonPrimitive) return value.toString()
        if (value.isString) return value.content
        value.booleanOrNull?.let { return if (it) "Yes" else "No" }
        value.longOrNull?.let { return DecimalFormat("#,##0", DecimalFormatSymbols.getInstance(locale)).format(it) }
        value.doubleOrNull?.let { d ->
            val abs = kotlin.math.abs(d)
            val pattern = when {
                abs >= 1000 -> "#,##0"
                abs >= 1 || abs == 0.0 -> "#,##0.##"
                else -> "0.####"
            }
            return DecimalFormat(pattern, DecimalFormatSymbols.getInstance(locale)).format(d)
        }
        return value.content
    }

    /**
     * A cell as a number for a trend line, or null for blanks and non-numbers. Text such as "4.2%" or "$1,210"
     * (from a FORMAT the app couldn't strip) is read leniently: only the shape of the line matters, not the unit.
     */
    fun number(value: JsonElement?): Double? {
        val p = value as? JsonPrimitive ?: return null
        if (p is JsonNull) return null
        val d = if (p.isString) parseFormatted(p.content) else if (p.booleanOrNull != null) null else p.doubleOrNull
        return d?.takeIf { it.isFinite() }
    }

    /**
     * Reads a formatted number in any common culture: "1,234.5", "1.234,5", "4,2 %", "(1,234)", "−3".
     * With both separators, the last one is the decimal separator; a lone separator followed by exactly
     * three digits (or repeated) is a thousands separator.
     */
    internal fun parseFormatted(raw: String): Double? {
        val t = raw.trim().replace('\u2212', '-')
        val negative = t.startsWith("-") || (t.startsWith("(") && t.endsWith(")")) || t.endsWith("-")
        var digits = t.filter { it.isDigit() || it == '.' || it == ',' }
        if (digits.none { it.isDigit() }) return null
        val lastDot = digits.lastIndexOf('.')
        val lastComma = digits.lastIndexOf(',')
        val decimal: Char? = when {
            lastDot >= 0 && lastComma >= 0 -> if (lastDot > lastComma) '.' else ','
            lastDot < 0 && lastComma < 0 -> null
            else -> {
                val sep = if (lastDot >= 0) '.' else ','
                val idx = maxOf(lastDot, lastComma)
                val repeated = digits.count { it == sep } > 1
                if (repeated || digits.length - idx - 1 == 3) null else sep
            }
        }
        digits = digits.filter { it.isDigit() || it == decimal }.replace(decimal ?: ' ', '.')
        val value = digits.toDoubleOrNull() ?: return null
        return if (negative) -value else value
    }

    /** Reads INFO.VIEW.MEASURES() output. Column names are matched by their short name, so the table prefix doesn't matter. */
    fun measures(table: QueryTable): List<MeasureInfo> = table.rows.mapNotNull { r ->
        fun col(name: String) = r.entries.firstOrNull { QueryTable.shortName(it.key).equals(name, ignoreCase = true) }
            ?.value?.let { (it as? JsonPrimitive)?.takeIf { p -> p !is JsonNull }?.content }
        val hidden = r.entries.firstOrNull { QueryTable.shortName(it.key).equals("IsHidden", true) }
            ?.value?.let { (it as? JsonPrimitive)?.booleanOrNull } ?: false
        val name = col("Name") ?: return@mapNotNull null
        if (hidden) return@mapNotNull null
        MeasureInfo(
            table = col("Table") ?: "",
            name = name,
            displayFolder = col("DisplayFolder") ?: "",
            formatString = col("FormatString") ?: "",
        )
    }.sortedWith(compareBy({ it.table.lowercase() }, { it.name.lowercase() }))

    /** Reads date columns from INFO.VIEW.COLUMNS() output (columns whose DataType mentions "date"). */
    fun dateColumns(table: QueryTable): List<DateColumn> = table.rows.mapNotNull { r ->
        fun col(name: String) = r.entries.firstOrNull { QueryTable.shortName(it.key).equals(name, ignoreCase = true) }
            ?.value?.let { (it as? JsonPrimitive)?.takeIf { p -> p !is JsonNull }?.content }
        val type = col("DataType") ?: return@mapNotNull null
        if (!type.contains("date", ignoreCase = true)) return@mapNotNull null
        val name = col("Name") ?: col("ExplicitName") ?: return@mapNotNull null
        DateColumn(table = col("Table") ?: return@mapNotNull null, column = name)
    }.distinct().sortedWith(compareBy({ it.table.lowercase() }, { it.column.lowercase() }))

    /** Fallback when INFO.VIEW.COLUMNS() isn't allowed: COLUMNSTATISTICS() columns whose name mentions "date". */
    fun dateColumnsByName(table: QueryTable): List<DateColumn> = table.rows.mapNotNull { r ->
        fun col(name: String) = r.entries.firstOrNull { QueryTable.shortName(it.key).equals(name, ignoreCase = true) }
            ?.value?.let { (it as? JsonPrimitive)?.takeIf { p -> p !is JsonNull }?.content }
        val t = col("Table Name") ?: return@mapNotNull null
        val c = col("Column Name") ?: return@mapNotNull null
        // Name-based guess: skip surrogate keys such as DateKey or DateID, which hold numbers, not dates.
        val lower = c.lowercase()
        if (!lower.contains("date") || c.startsWith("RowNumber") || lower.endsWith("key") || lower.endsWith("id")) null
        else DateColumn(t, c)
    }.distinct().sortedWith(compareBy({ it.table.lowercase() }, { it.column.lowercase() }))

    /** Text columns from INFO.VIEW.COLUMNS() output, for the scope picker. */
    fun textColumns(table: QueryTable): List<DateColumn> = table.rows.mapNotNull { r ->
        fun col(name: String) = r.entries.firstOrNull { QueryTable.shortName(it.key).equals(name, ignoreCase = true) }
            ?.value?.let { (it as? JsonPrimitive)?.takeIf { p -> p !is JsonNull }?.content }
        val type = col("DataType") ?: return@mapNotNull null
        if (!type.equals("String", true) && !type.equals("Text", true)) return@mapNotNull null
        val name = col("Name") ?: col("ExplicitName") ?: return@mapNotNull null
        DateColumn(table = col("Table") ?: return@mapNotNull null, column = name)
    }.distinct().sortedWith(compareBy({ it.table.lowercase() }, { it.column.lowercase() }))

    /** Every column from COLUMNSTATISTICS() output, the fallback when INFO functions aren't allowed. */
    fun allColumns(table: QueryTable): List<DateColumn> = table.rows.mapNotNull { r ->
        fun col(name: String) = r.entries.firstOrNull { QueryTable.shortName(it.key).equals(name, ignoreCase = true) }
            ?.value?.let { (it as? JsonPrimitive)?.takeIf { p -> p !is JsonNull }?.content }
        val t = col("Table Name") ?: return@mapNotNull null
        val c = col("Column Name") ?: return@mapNotNull null
        if (c.startsWith("RowNumber")) null else DateColumn(t, c)
    }.distinct().sortedWith(compareBy({ it.table.lowercase() }, { it.column.lowercase() }))

    /** The values of a one-column query (e.g. DISTINCT), as DAX literals, sorted for display. Blanks are left out. */
    fun distinctLiterals(table: QueryTable): List<String> = table.rows.mapNotNull { r ->
        (r.values.firstOrNull() as? JsonPrimitive)?.let { Dax.literalFor(it) }
    }.distinct().sortedBy { Dax.literalDisplay(it).lowercase() }

    /** Reads the `value` array of a GET datasets response. */
    fun semanticModels(body: String): List<SemanticModel> {
        val root = runCatching { json.parseToJsonElement(body).jsonObject }
            .getOrElse { throw PowerBiQueryException("Couldn't read the list of semantic models") }
        errorMessage(root["error"])?.let { throw PowerBiQueryException(it) }
        return root["value"]?.jsonArray?.mapNotNull { e ->
            val o = e as? JsonObject ?: return@mapNotNull null
            val id = o["id"]?.jsonPrimitive?.content ?: return@mapNotNull null
            val name = o["name"]?.jsonPrimitive?.content ?: return@mapNotNull null
            SemanticModel(id, name)
        } ?: emptyList()
    }
}
