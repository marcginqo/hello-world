package com.ginqo.opsstaffing.widget

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path

/**
 * Draws a KPI's trend line into a bitmap. Widgets can't draw shapes themselves (they are RemoteViews),
 * so the line is rendered here and shown as an image.
 */
object Sparkline {

    /** A point of the line in pixels. */
    data class Point(val x: Float, val y: Float)

    /**
     * Where each value lands in a [width]×[height] box, [inset] pixels from the edges: oldest on the left,
     * the lowest value at the bottom and the highest at the top. Blank values give null (a gap in the line).
     * Returns an empty list when fewer than two values are present, because one point isn't a trend.
     */
    fun points(values: List<Double?>, width: Float, height: Float, inset: Float): List<Point?> {
        val present = values.filterNotNull().filter { it.isFinite() }
        if (present.size < 2) return emptyList()
        val min = present.min()
        val max = present.max()
        val stepX = (width - 2 * inset) / (values.size - 1).coerceAtLeast(1)
        val usable = height - 2 * inset
        return values.mapIndexed { i, v ->
            if (v == null || !v.isFinite()) null
            else {
                // A flat line sits in the middle rather than on the floor.
                val t = if (max == min) 0.5 else (v - min) / (max - min)
                Point(inset + i * stepX, (height - inset - t * usable).toFloat())
            }
        }
    }

    /** The line in [color] (ARGB), with a dot on the latest value, or null when there is no trend to draw. */
    fun bitmap(values: List<Double?>, widthPx: Int, heightPx: Int, color: Int, strokePx: Float): Bitmap? {
        if (widthPx <= 0 || heightPx <= 0) return null
        val dotRadius = strokePx * 1.6f
        val pts = points(values, widthPx.toFloat(), heightPx.toFloat(), inset = dotRadius + 1f)
        if (pts.isEmpty()) return null
        val bitmap = Bitmap.createBitmap(widthPx, heightPx, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        val line = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = strokePx
            strokeCap = Paint.Cap.ROUND
            strokeJoin = Paint.Join.ROUND
            this.color = color
        }
        val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL; this.color = color }
        val path = Path()
        var penDown = false
        pts.forEachIndexed { i, p ->
            if (p == null) {
                penDown = false
                return@forEachIndexed
            }
            if (penDown) path.lineTo(p.x, p.y) else path.moveTo(p.x, p.y)
            penDown = true
            // A value with blanks on both sides has no segment: show it as a small dot.
            val isolated = pts.getOrNull(i - 1) == null && pts.getOrNull(i + 1) == null
            if (isolated) canvas.drawCircle(p.x, p.y, strokePx, fill)
        }
        canvas.drawPath(path, line)
        pts.lastOrNull { it != null }?.let { canvas.drawCircle(it.x, it.y, dotRadius, fill) }
        return bitmap
    }
}
