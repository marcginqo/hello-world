package com.ginqo.opsstaffing.data

import kotlinx.serialization.Serializable
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.temporal.TemporalAdjusters
import java.util.Locale

/** The to-date periods a KPI widget can switch between. Each ends on the as-of date (or today). */
@Serializable
enum class Period(val short: String) {
    WTD("WTD"), MTD("MTD"), QTD("QTD"), YTD("YTD");

    companion object {
        fun parse(name: String?): Period? = entries.firstOrNull { it.name == name }
    }
}

object Periods {

    /** The first day of [period] containing [end]. Weeks start on [weekStart]. The year is January–December. */
    fun start(period: Period, end: LocalDate, weekStart: DayOfWeek): LocalDate = when (period) {
        Period.WTD -> end.with(TemporalAdjusters.previousOrSame(weekStart))
        Period.MTD -> end.withDayOfMonth(1)
        Period.QTD -> end.withMonth((end.monthValue - 1) / 3 * 3 + 1).withDayOfMonth(1)
        Period.YTD -> end.withDayOfYear(1)
    }

    fun parseWeekStart(name: String): DayOfWeek =
        runCatching { DayOfWeek.valueOf(name.trim().uppercase()) }.getOrDefault(DayOfWeek.MONDAY)

    /** "Jan 1 – May 18" (short) or "Jan 1 – May 18, 2026" (with year), in the device's language. */
    fun rangeLabel(start: LocalDate, end: LocalDate, withYear: Boolean, locale: Locale = Locale.getDefault()): String {
        val md = DateTimeFormatter.ofPattern("MMM d", locale)
        val endText = if (withYear) DateTimeFormatter.ofPattern("MMM d, yyyy", locale).format(end) else md.format(end)
        return md.format(start) + " – " + endText
    }
}
