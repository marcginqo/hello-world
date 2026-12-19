package com.ginqo.opsstaffing.data

import org.junit.Assert.assertEquals
import org.junit.Test

class DaxTest {
    @Test fun kpiQueryCombinesExpressionsInOneRow() {
        val q = Dax.kpiQuery(listOf(KpiDef("Open", "[Open Roles]"), KpiDef("Util", " [Utilisation] * 100 ")))
        assertEquals("EVALUATE ROW(\"k0\", ([Open Roles]), \"k1\", ([Utilisation] * 100))", q)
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
