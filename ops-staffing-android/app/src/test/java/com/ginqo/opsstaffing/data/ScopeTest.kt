package com.ginqo.opsstaffing.data

import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate

class ScopeTest {

    @Test fun scopeIsTheOutermostFilter() {
        val ctx = DaxContext(
            asOf = LocalDate.of(2026, 5, 18), periodColumn = "'Date'[Date]",
            scopeColumn = "'Scope'[Name]", scopeValues = listOf("\"EMS Operations\""),
        )
        assertEquals(
            "CALCULATE(\nCALCULATE(\n[OT Hours]\n, 'Date'[Date] >= DATE(2026, 1, 1) && 'Date'[Date] < DATE(2026, 5, 19))\n" +
                ", TREATAS({\"EMS Operations\"}, 'Scope'[Name]))",
            Dax.kpiExpression("[OT Hours]", ctx, Period.YTD),
        )
    }

    @Test fun severalScopeValues() {
        val ctx = DaxContext(scopeColumn = "'Scope'[Name]", scopeValues = listOf("\"A\"", "\"B\""))
        assertTrue(Dax.kpiExpression("[X]", ctx, null).endsWith("TREATAS({\"A\", \"B\"}, 'Scope'[Name]))"))
    }

    @Test fun scopeIsOnlyAppliedWhenColumnAndValuesAreSet() {
        val noValues = AppConfig(scopeColumn = "'Scope'[Name]")
        assertEquals("[X]", Dax.kpiExpression("[X]", DaxContext.from(noValues), null))
        assertNull(noValues.scopeLabel)
        val set = AppConfig(scopeColumn = "'Scope'[Name]", scopeValues = listOf("\"EMS Operations\""))
        assertEquals("EMS Operations", set.scopeLabel)
        assertTrue(Dax.kpiExpression("[X]", DaxContext.from(set), null).contains("TREATAS({\"EMS Operations\"}, 'Scope'[Name])"))
    }

    @Test fun literalsForQueryValues() {
        assertEquals("\"EMS \"\"Ops\"\"\"", Dax.literalFor(JsonPrimitive("EMS \"Ops\"")))
        assertEquals("42", Dax.literalFor(JsonPrimitive(42)))
        assertEquals("TRUE()", Dax.literalFor(JsonPrimitive(true)))
        assertNull(Dax.literalFor(JsonNull))
        assertEquals("EMS \"Ops\"", Dax.literalDisplay("\"EMS \"\"Ops\"\"\""))
        assertEquals("42", Dax.literalDisplay("42"))
        // Date/time cells arrive as ISO strings and must stay dates in DAX.
        assertEquals("DATE(2026, 5, 18)", Dax.literalFor(JsonPrimitive("2026-05-18T00:00:00")))
        assertEquals("DATE(2026, 5, 18) + TIME(7, 30, 0)", Dax.literalFor(JsonPrimitive("2026-05-18T07:30:00.000")))
        assertEquals("2026-05-18", Dax.literalDisplay("DATE(2026, 5, 18)"))
        assertEquals("2026-05-18 07:30:00", Dax.literalDisplay("DATE(2026, 5, 18) + TIME(7, 30, 0)"))
        assertEquals("\"2026-05-18\"", Dax.literalFor(JsonPrimitive("2026-05-18")))
    }

    @Test fun distinctValuesAreReadAsLiteralsWithoutBlanks() {
        val body = """{"results":[{"tables":[{"rows":[
            {"Scope[Name]":"Fleet"},{"Scope[Name]":"EMS Operations"},{"Scope[Name]":null}
        ]}]}]}"""
        assertEquals(listOf("\"EMS Operations\"", "\"Fleet\""), QueryResults.distinctLiterals(QueryResults.parse(body)))
    }

    @Test fun textColumnsFromInfoView() {
        val body = """{"results":[{"tables":[{"rows":[
            {"[Table]":"Scope","[Name]":"Name","[DataType]":"String"},
            {"[Table]":"Overtime","[Name]":"OTHours","[DataType]":"Double"}
        ]}]}]}"""
        assertEquals(listOf("'Scope'[Name]"), QueryResults.textColumns(QueryResults.parse(body)).map { it.reference })
    }

    @Test fun distinctValuesQuery() {
        assertEquals("EVALUATE TOPN(500, DISTINCT('Scope'[Name]), 'Scope'[Name], ASC)", Dax.distinctValuesQuery(" 'Scope'[Name] "))
    }
}
