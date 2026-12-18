package app.nextrace.data

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RectF
import androidx.core.graphics.createBitmap
import app.nextrace.f1.Driver
import app.nextrace.f1.WikiPhotos
import kotlinx.coroutines.delay
import org.json.JSONObject
import java.io.File
import java.net.URLEncoder
import java.time.Duration
import java.time.Instant

/** Where a saved photo came from, for the credits screen. */
data class PhotoCredit(val driverName: String, val fileName: String, val filePage: String)

/**
 * Driver photos: the lead image of each driver's Wikipedia article, when it's a freely licensed
 * file on Wikimedia Commons. Each is downloaded once, cropped to a small circle and kept.
 */
object PhotoStore {
    private const val SIZE = 128
    private val RETRY_MISSING: Duration = Duration.ofDays(7)

    private fun dir(context: Context) = File(context.filesDir, "photos").apply { mkdirs() }
    private fun photo(context: Context, id: String) = File(dir(context), "${safe(id)}.png")
    private fun miss(context: Context, id: String) = File(dir(context), "${safe(id)}.none")
    private fun creditsFile(context: Context) = File(dir(context), "credits.json")
    private fun safe(id: String) = id.filter { it.isLetterOrDigit() || it == '_' || it == '-' }

    fun bitmap(context: Context, driverId: String): Bitmap? {
        val f = photo(context, driverId)
        return if (f.exists()) BitmapFactory.decodeFile(f.path) else null
    }

    fun credits(context: Context): List<PhotoCredit> {
        val f = creditsFile(context)
        if (!f.exists()) return emptyList()
        val o = runCatching { JSONObject(f.readText()) }.getOrNull() ?: return emptyList()
        return o.keys().asSequence().map { id ->
            val c = o.getJSONObject(id)
            PhotoCredit(c.optString("driver"), c.optString("file"), c.optString("page"))
        }.sortedBy { it.driverName }.toList()
    }

    /**
     * Downloads photos the app doesn't have yet, one at a time. Drivers without a usable photo are
     * asked about again after a week. Stops at the first network problem and carries on next time.
     */
    suspend fun fetchMissing(context: Context, drivers: List<Driver>, now: Instant) {
        val credits = runCatching { JSONObject(creditsFile(context).readText()) }.getOrElse { JSONObject() }
        for (d in drivers) {
            if (photo(context, d.id).exists()) continue
            val m = miss(context, d.id)
            if (m.exists() && Duration.between(Instant.ofEpochMilli(m.lastModified()), now) < RETRY_MISSING) continue
            val title = WikiPhotos.articleTitle(d.wikiUrl) ?: continue
            try {
                val summary = Http.text("https://en.wikipedia.org/api/rest_v1/page/summary/" + URLEncoder.encode(title, "UTF-8"))
                val source = summary?.let { WikiPhotos.fromSummary(it) }
                val bytes = source?.let { Http.bytes(it.imageUrl, "image/*") }
                val image = bytes?.let { BitmapFactory.decodeByteArray(it, 0, it.size) }
                if (source == null || image == null) {
                    m.writeText("")
                    m.setLastModified(now.toEpochMilli())
                    continue
                }
                photo(context, d.id).outputStream().use { circle(image).compress(Bitmap.CompressFormat.PNG, 100, it) }
                m.delete()
                credits.put(d.id, JSONObject().put("driver", d.name).put("file", source.fileName).put("page", source.filePage))
                creditsFile(context).writeText(credits.toString())
            } catch (e: Exception) {
                return
            }
            delay(300)
        }
    }

    /** A square from the upper part of the photo (where the face usually is), cut to a circle. */
    private fun circle(src: Bitmap): Bitmap {
        val side = minOf(src.width, src.height)
        val left = (src.width - side) / 2
        val top = ((src.height - side) * 0.2f).toInt()
        val out = createBitmap(SIZE, SIZE)
        val canvas = Canvas(out)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
        canvas.drawOval(RectF(0f, 0f, SIZE.toFloat(), SIZE.toFloat()), paint)
        paint.xfermode = android.graphics.PorterDuffXfermode(android.graphics.PorterDuff.Mode.SRC_IN)
        canvas.drawBitmap(src, Rect(left, top, left + side, top + side), Rect(0, 0, SIZE, SIZE), paint)
        return out
    }
}
