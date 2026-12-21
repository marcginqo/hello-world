package com.ginqo.opsstaffing.data

import kotlinx.serialization.Serializable
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.time.temporal.TemporalAdjusters
import java.util.Locale

/** How the app picks the "current date" it passes to the model. */
@Serializable
enum class AsOfMode {
    /** Don't pass a date: the model's own default applies. */
    OFF,
    /** Today minus N months, moved back to the same weekday as today. It moves forward every day. */
    ROLLING,
    /** A fixed date. */
    FIXED,
}

object AsOf {

    /**
     * Today minus [monthsBack] months, then back to the most recent day with today's weekday (on or before).
     * Example: Monday Dec 21, 2026 minus 7 months is Thursday May 21, 2026, so the result is Monday May 18, 2026.
     * Month ends are clamped (Sep 30 minus 7 months is Feb 28) before the weekday adjustment.
     */
    fun rolling(today: LocalDate, monthsBack: Int): LocalDate =
        today.minusMonths(monthsBack.toLong()).with(TemporalAdjusters.previousOrSame(today.dayOfWeek))

    /** The as-of date the settings give for [today], or null when it's off (or the fixed date is invalid). */
    fun resolve(config: AppConfig, today: LocalDate = LocalDate.now()): LocalDate? = when (config.asOfMode) {
        AsOfMode.OFF -> null
        AsOfMode.ROLLING -> rolling(today, config.asOfMonthsBack)
        AsOfMode.FIXED -> parseOrNull(config.asOfFixedDate)
    }

    fun parseOrNull(iso: String): LocalDate? = runCatching { LocalDate.parse(iso.trim()) }.getOrNull()

    /** For display, e.g. "Mon, May 18, 2026" (in the device's language). */
    fun label(date: LocalDate, locale: Locale = Locale.getDefault()): String =
        DateTimeFormatter.ofPattern("EEE", locale).format(date) + ", " +
            DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM).withLocale(locale).format(date)

    fun label(iso: String, locale: Locale = Locale.getDefault()): String =
        parseOrNull(iso)?.let { label(it, locale) } ?: ""

    /** A short form for small widgets, e.g. "May 18" (in the device's language). */
    fun shortLabel(iso: String, locale: Locale = Locale.getDefault()): String =
        parseOrNull(iso)?.let {
            DateTimeFormatter.ofPattern(android.text.format.DateFormat.getBestDateTimePattern(locale, "MMMd"), locale).format(it)
        } ?: ""
}
