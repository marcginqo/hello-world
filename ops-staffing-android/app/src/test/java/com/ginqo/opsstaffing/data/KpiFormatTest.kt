package com.ginqo.opsstaffing.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Locale

class KpiFormatTest {
    private val us = Locale.US
    private val nl = Locale.forLanguageTag("nl-NL")

    @Test fun wholeNumberHasNoDecimals() {
        assertEquals("15,977", KpiFormat.WHOLE.format(15977.4, us))
        assertEquals("15,978", KpiFormat.WHOLE.format(15977.5, us))
        assertEquals("15.977", KpiFormat.WHOLE.format(15977.4, nl))
    }

    @Test fun compactUsesKMBWithUpToTwoDecimals() {
        assertEquals("1.21M", KpiFormat.COMPACT.format(1_214_300.0, us))
        assertEquals("1.2M", KpiFormat.COMPACT.format(1_200_000.0, us))
        assertEquals("3.5K", KpiFormat.COMPACT.format(3_500.0, us))
        assertEquals("2.35B", KpiFormat.COMPACT.format(2_345_000_000.0, us))
        assertEquals("812", KpiFormat.COMPACT.format(812.0, us))
        assertEquals("-246.1K", KpiFormat.COMPACT.format(-246_100.0, us))
        assertEquals("1,21M", KpiFormat.COMPACT.format(1_214_300.0, nl))
    }

    @Test fun compactMovesUpAUnitInsteadOfShowingThousandK() {
        assertEquals("1M", KpiFormat.COMPACT.format(999_999.0, us))
        assertEquals("1K", KpiFormat.COMPACT.format(999.999, us))
    }

    @Test fun percentAndDecimals() {
        assertEquals("4.2%", KpiFormat.PERCENT_1.format(0.042, us))
        assertEquals("4%", KpiFormat.PERCENT.format(0.042, us))
        assertEquals("15,977.4", KpiFormat.ONE_DECIMAL.format(15977.44, us))
        assertEquals("15,977.40", KpiFormat.TWO_DECIMALS.format(15977.4, us))
    }

    @Test fun noMinusOnRoundedZero() {
        assertEquals("0", KpiFormat.WHOLE.format(-0.2, us))
        assertEquals("0.0%", KpiFormat.PERCENT_1.format(-0.00001, us))
    }

    @Test fun decimalTiesRoundUpLikePowerBi() {
        assertEquals("1.01", KpiFormat.TWO_DECIMALS.format(1.005, us))
        assertEquals("2.68", KpiFormat.TWO_DECIMALS.format(2.675, us))
    }

    @Test fun keepsTheMinusInLocalesWithTheirOwnDigits() {
        val marathi = Locale.forLanguageTag("mr-IN")
        assertTrue(KpiFormat.WHOLE.format(-123.0, marathi).startsWith("-"))
        assertFalse(KpiFormat.WHOLE.format(-0.2, marathi).startsWith("-"))
    }

    @Test fun examples() {
        assertEquals("", KpiFormat.MODEL.example(us))
        assertEquals("1.21M", KpiFormat.COMPACT.example(us))
    }

    @Test fun anAppFormatAsksTheModelForThePlainNumber() {
        val k = KpiDef("OT Cost", "FORMAT([OT Cost], \"\$#,0\")")
        assertEquals(k.expression, k.queryExpression)
        val compact = k.copy(numberFormat = KpiFormat.COMPACT)
        assertEquals("[OT Cost]", compact.queryExpression)
        val q = Dax.kpiQuery(listOf(compact), DaxContext())
        assertFalse(q.contains("FORMAT"))
        assertTrue(q.contains("[OT Cost]"))
    }
}
