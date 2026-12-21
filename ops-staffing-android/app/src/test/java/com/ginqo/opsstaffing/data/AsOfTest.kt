package com.ginqo.opsstaffing.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.DayOfWeek
import java.time.LocalDate
import java.util.Locale

class AsOfTest {

    @Test fun mondayDec21MinusSevenMonthsIsMondayMay18() {
        val today = LocalDate.of(2026, 12, 21)
        assertEquals(DayOfWeek.MONDAY, today.dayOfWeek)
        assertEquals(LocalDate.of(2026, 5, 18), AsOf.rolling(today, 7))
    }

    @Test fun alwaysKeepsTodaysWeekdayAndGoesBackNotForward() {
        // Thu Dec 24 -> Sun May 24 -> back to Thu May 21
        assertEquals(LocalDate.of(2026, 5, 21), AsOf.rolling(LocalDate.of(2026, 12, 24), 7))
        // Every day of a year: same weekday, between 0 and 6 days before "today minus 7 months".
        var d = LocalDate.of(2026, 1, 1)
        while (d.year == 2026) {
            val r = AsOf.rolling(d, 7)
            assertEquals(d.dayOfWeek, r.dayOfWeek)
            val base = d.minusMonths(7)
            assert(!r.isAfter(base) && !r.isBefore(base.minusDays(6))) { "$d -> $r" }
            d = d.plusDays(1)
        }
    }

    @Test fun monthEndIsClampedBeforeAdjustingWeekday() {
        // Wed Sep 30 -> Feb 28 (Sat) -> back to Wed Feb 25
        assertEquals(LocalDate.of(2026, 2, 25), AsOf.rolling(LocalDate.of(2026, 9, 30), 7))
    }

    @Test fun zeroMonthsIsToday() {
        val today = LocalDate.of(2026, 12, 21)
        assertEquals(today, AsOf.rolling(today, 0))
    }

    @Test fun resolveFollowsTheMode() {
        val today = LocalDate.of(2026, 12, 21)
        assertNull(AsOf.resolve(AppConfig(asOfMode = AsOfMode.OFF), today))
        assertEquals(LocalDate.of(2026, 5, 18), AsOf.resolve(AppConfig(asOfMode = AsOfMode.ROLLING, asOfMonthsBack = 7), today))
        assertEquals(LocalDate.of(2026, 3, 2), AsOf.resolve(AppConfig(asOfMode = AsOfMode.FIXED, asOfFixedDate = " 2026-03-02 "), today))
        assertNull(AsOf.resolve(AppConfig(asOfMode = AsOfMode.FIXED, asOfFixedDate = "18/05/2026"), today))
    }

    @Test fun labelShowsWeekday() {
        assertEquals("Mon, May 18, 2026", AsOf.label(LocalDate.of(2026, 5, 18), Locale.US))
    }

    @Test fun kpiExpressionFiltersTheDateColumn() {
        val d = LocalDate.of(2026, 5, 18)
        assertEquals(
            "CALCULATE(\n[Open Roles]\n, TREATAS({DATE(2026, 5, 18)}, 'Reference Date'[Date]))",
            Dax.kpiExpression("[Open Roles]", d, "'Reference Date'[Date]"),
        )
        assertEquals("[Open Roles]", Dax.kpiExpression("[Open Roles]", null, "'Reference Date'[Date]"))
        assertEquals("[Open Roles]", Dax.kpiExpression("[Open Roles]", d, ""))
    }

    @Test fun placeholderIsReplaced() {
        val d = LocalDate.of(2026, 5, 18)
        assertEquals("CALCULATE([X], 'Date'[Date] <= DATE(2026, 5, 18))", Dax.substituteAsOf("CALCULATE([X], 'Date'[Date] <= @AsOfDate)", d))
        assertEquals("DATE(2026, 5, 18) + @asofdatex", Dax.substituteAsOf("@asofdate + @asofdatex", d))
        assertEquals("TODAY()", Dax.substituteAsOf("@AsOfDate", null))
    }

    @Test fun kpiQueryAppliesAsOfToEveryKpi() {
        val q = Dax.kpiQuery(listOf(KpiDef("A", "[A]"), KpiDef("B", "[B]")), LocalDate.of(2026, 5, 18), "'D'[Date]")
        assertEquals(2, Regex("TREATAS\\(\\{DATE\\(2026, 5, 18\\)\\}, 'D'\\[Date\\]\\)").findAll(q).count())
    }

    @Test fun columnRefQuotes() {
        assertEquals("'Owner''s Dates'[As [of]]]", Dax.columnRef("Owner's Dates", "As [of]"))
    }

    @Test fun readsDateColumnsFromInfoView() {
        val body = """{"results":[{"tables":[{"rows":[
            {"[Table]":"Reference Date","[Name]":"Date","[DataType]":"DateTime"},
            {"[Table]":"Employee","[Name]":"Name","[DataType]":"String"},
            {"[Table]":"Calendar","[Name]":"Day","[DataType]":"Date"}
        ]}]}]}"""
        val cols = QueryResults.dateColumns(QueryResults.parse(body))
        assertEquals(listOf("'Calendar'[Day]", "'Reference Date'[Date]"), cols.map { it.reference })
    }
}
