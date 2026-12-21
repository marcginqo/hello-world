package com.ginqo.opsstaffing.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.DayOfWeek
import java.time.LocalDate
import java.util.Locale

class PeriodsTest {
    private val may18 = LocalDate.of(2026, 5, 18) // a Monday

    @Test fun periodStartsForMay18() {
        assertEquals(LocalDate.of(2026, 5, 18), Periods.start(Period.WTD, may18, DayOfWeek.MONDAY))
        assertEquals(LocalDate.of(2026, 5, 17), Periods.start(Period.WTD, may18, DayOfWeek.SUNDAY))
        assertEquals(LocalDate.of(2026, 5, 1), Periods.start(Period.MTD, may18, DayOfWeek.MONDAY))
        assertEquals(LocalDate.of(2026, 4, 1), Periods.start(Period.QTD, may18, DayOfWeek.MONDAY))
        assertEquals(LocalDate.of(2026, 1, 1), Periods.start(Period.YTD, may18, DayOfWeek.MONDAY))
    }

    @Test fun quarterStartsAreJanAprJulOct() {
        val expected = mapOf(1 to 1, 2 to 1, 3 to 1, 4 to 4, 5 to 4, 6 to 4, 7 to 7, 8 to 7, 9 to 7, 10 to 10, 11 to 10, 12 to 10)
        expected.forEach { (month, qStart) ->
            assertEquals(LocalDate.of(2026, qStart, 1), Periods.start(Period.QTD, LocalDate.of(2026, month, 15), DayOfWeek.MONDAY))
        }
    }

    @Test fun wtdNeverStartsInTheFutureOrMoreThanSixDaysBack() {
        var d = LocalDate.of(2026, 1, 1)
        repeat(30) {
            for (ws in listOf(DayOfWeek.MONDAY, DayOfWeek.SUNDAY)) {
                val s = Periods.start(Period.WTD, d, ws)
                assertEquals(ws, s.dayOfWeek)
                assertFalse(s.isAfter(d))
                assertTrue(!s.isBefore(d.minusDays(6)))
            }
            d = d.plusDays(1)
        }
    }

    @Test fun weekStartParsing() {
        assertEquals(DayOfWeek.SUNDAY, Periods.parseWeekStart("sunday"))
        assertEquals(DayOfWeek.MONDAY, Periods.parseWeekStart("nonsense"))
    }

    @Test fun rangeLabel() {
        assertEquals("Jan 1 – May 18", Periods.rangeLabel(LocalDate.of(2026, 1, 1), may18, withYear = false, locale = Locale.US))
        assertEquals("Jan 1 – May 18, 2026", Periods.rangeLabel(LocalDate.of(2026, 1, 1), may18, withYear = true, locale = Locale.US))
    }

    @Test fun periodExpressionNestsInsideTheAsOfFilter() {
        val ctx = DaxContext(asOf = may18, asOfColumn = "'Ref'[Date]", periodColumn = "'Date'[Date]")
        assertEquals(
            "CALCULATE(\nCALCULATE(\n[Hours]\n, 'Date'[Date] >= DATE(2026, 1, 1) && 'Date'[Date] < DATE(2026, 5, 19))\n" +
                ", TREATAS({DATE(2026, 5, 18)}, 'Ref'[Date]))",
            Dax.kpiExpression("[Hours]", ctx, Period.YTD),
        )
    }

    @Test fun periodsEndTodayWhenAsOfIsOff() {
        val ctx = DaxContext(periodColumn = "'Date'[Date]", today = LocalDate.of(2026, 12, 21))
        assertEquals(
            "CALCULATE(\n[Hours]\n, 'Date'[Date] >= DATE(2026, 12, 1) && 'Date'[Date] < DATE(2026, 12, 22))",
            Dax.kpiExpression("[Hours]", ctx, Period.MTD),
        )
    }

    @Test fun kpiQueryHasOneColumnPerPeriodOnlyForKpisThatUseThem() {
        val ctx = DaxContext(asOf = may18, periodColumn = "'Date'[Date]")
        val q = Dax.kpiQuery(listOf(KpiDef("Hours", "[Hours]"), KpiDef("Headcount", "[Headcount]", usePeriods = false)), ctx)
        val names = Regex("\"(k[^\"]*)\"").findAll(q).map { it.groupValues[1] }.toList()
        assertEquals(listOf("k0_WTD", "k0_MTD", "k0_QTD", "k0_YTD", "k1"), names)
    }

    @Test fun noPeriodColumnMeansOneColumnPerKpi() {
        val q = Dax.kpiQuery(listOf(KpiDef("Hours", "[Hours]")), DaxContext(asOf = may18))
        assertEquals("EVALUATE ROW(\"k0\", (\n[Hours]\n))", q)
    }

    @Test fun kpiValueFallsBackToDisplay() {
        val v = KpiValue("Hours", "10", mapOf(Period.YTD to "100", Period.MTD to "20"))
        assertEquals("100", v.valueFor(Period.YTD))
        assertEquals("10", v.valueFor(Period.WTD))
        assertEquals("5", KpiValue("Headcount", "5").valueFor(Period.QTD))
    }

    @Test fun periodRangeEndsAtTheStartOfTheNextDayAcrossYearEnd() {
        val ctx = DaxContext(asOf = LocalDate.of(2026, 12, 31), periodColumn = "'Date'[Date]")
        assertTrue(Dax.kpiExpression("[H]", ctx, Period.YTD).contains("< DATE(2027, 1, 1)"))
    }

    @Test fun kpisUsingAsOfPlaceholderDefaultToNoPeriods() {
        assertTrue(KpiDef("Hours", "[Hours]").periodsApply)
        assertFalse(KpiDef("Cum", "CALCULATE([H], 'Date'[Date] <= @AsOfDate)").periodsApply)
        assertTrue(KpiDef("Cum", "CALCULATE([H], 'Date'[Date] <= @AsOfDate)", usePeriods = true).periodsApply)
        assertFalse(KpiDef("Hours", "[Hours]", usePeriods = false).periodsApply)
    }

    @Test fun sameColumnIgnoresQuotesCaseAndSpaces() {
        assertTrue(Dax.sameColumn("'Date'[Date]", " Date[date] "))
        assertTrue(Dax.sameColumn("'Reference Date'[Date]", "'reference date' [Date]"))
        assertFalse(Dax.sameColumn("'Date'[Date]", "'Reference Date'[Date]"))
        assertFalse(Dax.sameColumn("", ""))
    }

    @Test fun nameFallbackSkipsSurrogateKeys() {
        val body = """{"results":[{"tables":[{"rows":[
            {"[Table Name]":"Date","[Column Name]":"Date"},
            {"[Table Name]":"Date","[Column Name]":"DateKey"},
            {"[Table Name]":"Fact","[Column Name]":"StartDateID"}
        ]}]}]}"""
        assertEquals(listOf("'Date'[Date]"), QueryResults.dateColumnsByName(QueryResults.parse(body)).map { it.reference })
    }

    @Test fun contextFromConfig() {
        val cfg = AppConfig(
            asOfMode = AsOfMode.ROLLING, asOfMonthsBack = 7, periodColumn = " 'Date'[Date] ", weekStart = "SUNDAY",
        )
        val ctx = DaxContext.from(cfg, LocalDate.of(2026, 12, 21))
        assertEquals(may18, ctx.periodEnd)
        assertEquals("'Date'[Date]", ctx.periodColumn)
        assertEquals(DayOfWeek.SUNDAY, ctx.weekStart)
    }
}
