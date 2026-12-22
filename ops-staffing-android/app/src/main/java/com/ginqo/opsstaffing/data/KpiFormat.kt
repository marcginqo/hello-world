package com.ginqo.opsstaffing.data

import kotlinx.serialization.Serializable
import java.math.BigDecimal
import java.math.RoundingMode
import java.text.DecimalFormat
import java.text.DecimalFormatSymbols
import java.util.Locale
import kotlin.math.abs
import kotlin.math.round

/**
 * How a KPI's number is shown. [MODEL] keeps the model's own format string (the value comes back as text);
 * every other choice asks the model for the plain number and formats it in the app, in the device's language.
 */
@Serializable
enum class KpiFormat(val label: String, private val sample: Double) {
    MODEL("As in the model", 0.0),
    WHOLE("Whole number", 15977.4),
    ONE_DECIMAL("1 decimal", 15977.4),
    TWO_DECIMALS("2 decimals", 15977.4),
    PERCENT("Percent", 0.042),
    PERCENT_1("Percent, 1 decimal", 0.042),
    COMPACT("Short: K, M, B", 1_214_300.0);

    /** What this format makes of a typical value, e.g. "1.21M", for the picker. Empty for [MODEL]. */
    fun example(locale: Locale = Locale.getDefault()): String = if (this == MODEL) "" else format(sample, locale)

    fun format(value: Double, locale: Locale = Locale.getDefault()): String = Numbers.noNegativeZero(
        when (this) {
            MODEL, ONE_DECIMAL -> Numbers.pattern("#,##0.0", locale).format(Numbers.decimal(value))
            WHOLE -> Numbers.pattern("#,##0", locale).format(Numbers.decimal(value))
            TWO_DECIMALS -> Numbers.pattern("#,##0.00", locale).format(Numbers.decimal(value))
            PERCENT -> Numbers.pattern("#,##0%", locale).format(Numbers.decimal(value))
            PERCENT_1 -> Numbers.pattern("#,##0.0%", locale).format(Numbers.decimal(value))
            COMPACT -> Numbers.compact(value, locale)
        },
    )

}

/** Number formatting for [KpiFormat] (kept out of the enum: a serializable enum has its own companion). */
private object Numbers {
    val UNITS = listOf(1e9 to "B", 1e6 to "M", 1e3 to "K")

    fun pattern(p: String, locale: Locale) =
        DecimalFormat(p, DecimalFormatSymbols.getInstance(locale)).apply { roundingMode = RoundingMode.HALF_UP }

    /** 1,214,300 → "1.21M", 3,500 → "3.5K", 812 → "812": at most two decimals, no trailing zeros. */
    fun compact(value: Double, locale: Locale): String {
        val f = pattern("#,##0.##", locale)
        val a = abs(value)
        UNITS.forEachIndexed { i, (size, suffix) ->
            if (a >= size) {
                // 999,999 would round to "1,000K": show it in the next unit up ("1M").
                if (i > 0 && round(a / size * 100) / 100 >= 1000) {
                    val (bigger, biggerSuffix) = UNITS[i - 1]
                    return f.format(decimal(value / bigger)) + biggerSuffix
                }
                return f.format(decimal(value / size)) + suffix
            }
        }
        if (round(a * 100) / 100 >= 1000) return f.format(decimal(value / 1e3)) + "K"
        return f.format(decimal(value))
    }

    /**
     * The double as the decimal it was written as (1.005, not 1.00499999…), so HALF_UP rounds ties up the way
     * Power BI's format strings do.
     */
    fun decimal(value: Double): BigDecimal = BigDecimal.valueOf(value)

    /** Rounding a tiny negative number gives "-0" or "-0.0"; show it without the minus. Any script's digits count. */
    fun noNegativeZero(s: String) = if (s.startsWith("-") && s.none { Character.digit(it, 10) in 1..9 }) s.substring(1) else s
}
