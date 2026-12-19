package com.ginqo.opsstaffing.data

import org.junit.Assert.assertEquals
import org.junit.Test

class DaxTest {
    @Test fun kpiQueryCombinesExpressionsInOneRow() {
        val q = Dax.kpiQuery(listOf(KpiDef("Open", "[Open Roles]"), KpiDef("Util", " [Utilisation] * 100 ")))
        assertEquals("EVALUATE ROW(\"k0\", (\n[Open Roles]\n), \"k1\", (\n[Utilisation] * 100\n))", q)
    }

    @Test fun lineCommentInExpressionCannotSwallowClosingParen() {
        val q = Dax.kpiQuery(listOf(KpiDef("A", "[A] // note"), KpiDef("B", "[B]")))
        // Each expression ends with its own newline, so the comment ends before the ")".
        assertEquals("EVALUATE ROW(\"k0\", (\n[A] // note\n), \"k1\", (\n[B]\n))", q)
    }

    @Test fun measureKpiExpressionAppliesFormatString() {
        assertEquals("[Open Roles]", Dax.measureKpiExpression("Open Roles", ""))
        assertEquals("FORMAT([Utilisation], \"0.0%\")", Dax.measureKpiExpression("Utilisation", "0.0%"))
        assertEquals("FORMAT([Say], \"\"\"x\"\"\")", Dax.measureKpiExpression("Say", "\"x\""))
    }

    @Test fun measureRefEscapesClosingBracket() {
        assertEquals("[Rate [%]]]", Dax.measureRef("Rate [%]"))
    }

    @Test fun stringLiteralDoublesQuotes() {
        assertEquals("\"say \"\"hi\"\"\"", Dax.stringLiteral("say \"hi\""))
    }

    @Test(expected = IllegalArgumentException::class)
    fun kpiQueryRejectsEmptyList() {
        Dax.kpiQuery(emptyList())
    }
}
