package com.ginqo.opsstaffing.widget

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class WidgetLayoutTest {

    @Test fun sparklinePointsSpanTheBoxOldestLeftHighestTop() {
        val pts = Sparkline.points(listOf(1.0, 3.0, 2.0), width = 100f, height = 20f, inset = 2f)
        assertEquals(3, pts.size)
        assertEquals(2f, pts[0]!!.x, 0.001f)
        assertEquals(98f, pts[2]!!.x, 0.001f)
        assertEquals(18f, pts[0]!!.y, 0.001f) // lowest value at the bottom
        assertEquals(2f, pts[1]!!.y, 0.001f) // highest at the top
        assertEquals(10f, pts[2]!!.y, 0.001f)
    }

    @Test fun sparklineGapsFlatLinesAndTooLittleData() {
        val gap = Sparkline.points(listOf(1.0, null, 2.0), 100f, 20f, 0f)
        assertNull(gap[1])
        val flat = Sparkline.points(listOf(5.0, 5.0), 100f, 20f, 0f)
        assertEquals(10f, flat[0]!!.y, 0.001f) // a flat line sits in the middle
        assertTrue(Sparkline.points(listOf(null, 4.0, null), 100f, 20f, 0f).isEmpty())
        assertTrue(Sparkline.points(listOf(1.0, Double.NaN), 100f, 20f, 0f).isEmpty())
    }

    @Test fun wideWidgetPutsThreeKpisInOneRowWithEverything() {
        // About a 4×2 home-screen widget.
        val l = KpiLayout.of(width = 340f, height = 200f, count = 3, hasPeriods = true, hasTrends = true)
        assertEquals(3, l.perRow)
        assertTrue(l.showPills)
        assertTrue(l.showFooter)
        assertTrue(l.showTrend)
    }

    @Test fun typicalFourByTwoKeepsTrendLinesWithASlightlySmallerValue() {
        // Measured on an emulator: a 4×2 widget's content area is about 344×168dp (the host adds padding).
        val l = KpiLayout.of(width = 344f, height = 168f, count = 3, hasPeriods = true, hasTrends = true)
        assertTrue(l.showTrend && l.showPills && l.showFooter)
        assertEquals(25f, l.valueSp)
    }

    @Test fun smallWidgetDropsTrendsThenFooterThenButtons() {
        val square = KpiLayout.of(width = 170f, height = 170f, count = 4, hasPeriods = true, hasTrends = true)
        assertEquals(2, square.perRow)
        assertFalse(square.showTrend)
        val short = KpiLayout.of(width = 340f, height = 80f, count = 3, hasPeriods = true, hasTrends = true)
        assertFalse(short.showTrend)
        assertFalse(short.showFooter)
        assertFalse(short.showPills) // the header then shows "YTD ▸" instead
    }

    @Test fun shortWideWidgetWithFourKpisUsesOneRow() {
        for (h in listOf(110f, 80f)) {
            val l = KpiLayout.of(width = 250f, height = h, count = 4, hasPeriods = true, hasTrends = true)
            assertEquals(4, l.perRow)
            assertTrue(l.valueSp <= 20f)
        }
    }

    @Test fun largerFontsAndAnErrorLineLeaveLessRoom() {
        val normal = KpiLayout.of(340f, 200f, 3, hasPeriods = true, hasTrends = true)
        val big = KpiLayout.of(340f, 200f, 3, hasPeriods = true, hasTrends = true, fontScale = 1.3f, hasStatus = true)
        assertTrue(normal.showTrend)
        assertFalse(big.showTrend && big.valueSp == normal.valueSp)
    }

    @Test fun oneRowHighWidgetIsCompactSoLabelsFit() {
        // A 4×1 widget: about 344×74dp of content.
        val l = KpiLayout.of(width = 344f, height = 74f, count = 3, hasPeriods = true, hasTrends = true)
        assertTrue(l.compact)
        assertEquals(3, l.perRow)
        assertFalse(l.showPills || l.showFooter || l.showTrend)
    }

    @Test fun tableAlignsNumberColumnsRight() {
        val rows = listOf(listOf("1", "A. Jansen", "18.4%", "$1,210"), listOf("2", "M. de Vries", "–", "(3.5K)"))
        assertEquals(listOf(false, false, true, true), numericColumns(4, rows))
    }

    @Test fun narrowWidgetUsesTwoColumns() {
        val l = KpiLayout.of(width = 140f, height = 300f, count = 4, hasPeriods = false, hasTrends = false)
        assertEquals(2, l.perRow)
    }

    @Test fun accentsAreFixedPerKpiPosition() {
        assertEquals(WidgetStyle.accent(0), WidgetStyle.accent(4))
        assertEquals(4, WidgetStyle.accents.toSet().size)
    }
}
