package com.ginqo.opsstaffing.data

import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate

class TrendTest {

    private val ctx = DaxContext(
        asOf = LocalDate.of(2026, 5, 18), // a Monday
        periodColumn = "'Date'[Date]",
        scopeColumn = "'Scope'[Name]", scopeValues = listOf("\"EMS Operations\""),
    )

    @Test fun eightCompleteWeeksBeforeTheAsOfWeek() {
        val weeks = Dax.trendWeeks(ctx)
        assertEquals(8, weeks.size)
        // Oldest first, whole Monday–Sunday weeks; the unfinished week of the as-of date is left out.
        assertEquals(LocalDate.of(2026, 3, 23) to LocalDate.of(2026, 3, 29), weeks.first())
        assertEquals(LocalDate.of(2026, 5, 11) to LocalDate.of(2026, 5, 17), weeks.last())
        // Mid-week as-of dates give the same weeks.
        assertEquals(weeks, Dax.trendWeeks(ctx.copy(asOf = LocalDate.of(2026, 5, 21))))
    }

    @Test fun trendQueryHasAColumnPerWeekWithScopeAndUnformattedValues() {
        val kpis = listOf(
            KpiDef("OT Hours", "FORMAT([OT Hours], \"#,0\")"),
            KpiDef("Open", "[Open Roles] + 0 // @AsOfDate", usePeriods = false),
        )
        val q = Dax.trendQuery(kpis, ctx)!!
        assertTrue(q.startsWith("EVALUATE ROW(\"t0_0\", ("))
        assertTrue(q.contains("\"t0_7\""))
        // Only KPIs that use periods get a trend.
        assertTrue(!q.contains("\"t1_"))
        // Numbers, not text: FORMAT is stripped.
        assertTrue(!q.contains("FORMAT("))
        assertTrue(q.contains("'Date'[Date] >= DATE(2026, 3, 23) && 'Date'[Date] < DATE(2026, 3, 30)"))
        assertTrue(q.contains("TREATAS({\"EMS Operations\"}, 'Scope'[Name])"))
        assertEquals(8, Regex("\"t0_\\d\"").findAll(q).count())
    }

    @Test fun failedKpisAreLeftOutButKeepTheirColumnNumbers() {
        val kpis = listOf(KpiDef("Bad", "[Oops]"), KpiDef("Good", "[OT Hours]"))
        val q = Dax.trendQuery(kpis, ctx) { i -> i != 0 }!!
        assertTrue(!q.contains("[Oops]"))
        assertTrue(q.startsWith("EVALUATE ROW(\"t1_0\""))
        assertNull(Dax.trendQuery(kpis.take(1), ctx) { false })
    }

    @Test fun noTrendQueryWithoutPeriods() {
        assertNull(Dax.trendQuery(listOf(KpiDef("A", "[A]")), ctx.copy(periodColumn = "")))
    }

    @Test fun unformattedOnlyStripsAPlainFormatOfAMeasure() {
        assertEquals("[OT Cost]", Dax.unformatted("FORMAT([OT Cost], \"\$#,0\")"))
        assertEquals("'Staff'[Hours]", Dax.unformatted(" FORMAT ( 'Staff'[Hours] , \"0.0\" ) "))
        assertEquals("[A] / [B]", Dax.unformatted("[A] / [B]"))
        // Any first argument: commas in nested calls, strings and names are skipped.
        assertEquals("DIVIDE([A], [B])", Dax.unformatted("FORMAT(DIVIDE([A], [B]), \"0%\")"))
        assertEquals("CALCULATE([X], 'T,1'[C] = \"a, \"\"b)\")", Dax.unformatted("format(CALCULATE([X], 'T,1'[C] = \"a, \"\"b)\"), \"0\")"))
        assertEquals("[a]]b, c]", Dax.unformatted("FORMAT([a]]b, c], \"0\")"))
        // Not a whole-expression FORMAT, or no format argument: kept as it is.
        val sum = "FORMAT([A], \"0\") & \" h\""
        assertEquals(sum, Dax.unformatted(sum))
        assertEquals("FORMAT([A])", Dax.unformatted("FORMAT([A])"))
    }

    @Test fun numbersForTrendLines() {
        assertEquals(1210000.0, QueryResults.number(JsonPrimitive(1210000))!!, 0.0)
        assertEquals(0.042, QueryResults.number(JsonPrimitive(0.042))!!, 1e-12)
        assertEquals(4.2, QueryResults.number(JsonPrimitive("4.2%"))!!, 1e-12)
        assertEquals(1210000.0, QueryResults.number(JsonPrimitive("\$1,210,000"))!!, 0.0)
        // Other cultures, accounting negatives and the Unicode minus.
        assertEquals(1234.5, QueryResults.number(JsonPrimitive("1.234,5"))!!, 1e-9)
        assertEquals(4.2, QueryResults.number(JsonPrimitive("4,2 %"))!!, 1e-9)
        assertEquals(1234567.0, QueryResults.number(JsonPrimitive("1.234.567"))!!, 0.0)
        assertEquals(-1234.0, QueryResults.number(JsonPrimitive("(1,234)"))!!, 0.0)
        assertEquals(-3.5, QueryResults.number(JsonPrimitive("\u22123.5"))!!, 1e-9)
        assertEquals(1.21, QueryResults.number(JsonPrimitive("1.21M"))!!, 1e-9)
        assertNull(QueryResults.number(JsonNull))
        assertNull(QueryResults.number(JsonPrimitive("")))
        assertNull(QueryResults.number(JsonPrimitive(true)))
    }

    @Test fun trendsNeedThePeriodColumn() {
        assertTrue(AppConfig(periodColumn = "'Date'[Date]").trendsEnabled)
        assertTrue(!AppConfig(periodColumn = "").trendsEnabled)
        assertTrue(!AppConfig(periodColumn = "'Date'[Date]", showTrends = false).trendsEnabled)
    }
}
