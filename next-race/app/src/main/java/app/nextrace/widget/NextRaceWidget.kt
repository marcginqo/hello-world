package app.nextrace.widget

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.LocalSize
import androidx.glance.action.actionStartActivity
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.appWidgetBackground
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import app.nextrace.MainActivity
import app.nextrace.calendar.Race
import app.nextrace.calendar.Schedule
import app.nextrace.calendar.Session
import app.nextrace.data.CalendarRepository
import app.nextrace.data.RefreshWorker
import java.time.Instant
import java.time.ZoneOffset

object Colors {
    val Asphalt = Color(0xFF16161E)
    val Panel = Color(0xFF22222D)
    val White = Color(0xFFFFFFFF)
    val Soft = Color(0xFFA9A9B8)
    val Dim = Color(0xFF6B6B7A)
    val Red = Color(0xFFFF2B2B)
}

class NextRaceWidget : GlanceAppWidget() {
    override val sizeMode = SizeMode.Responsive(setOf(SMALL, WIDE, TALL))

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val now = Instant.now()
        val calendar = CalendarRepository.cached(context, now)
        val race = Schedule.nextRace(calendar.races, now)
        provideContent { Content(race, now, hasCalendar = calendar.updatedAt != null) }
    }

    companion object {
        val SMALL = DpSize(110.dp, 110.dp)
        val WIDE = DpSize(250.dp, 110.dp)
        val TALL = DpSize(250.dp, 220.dp)
    }
}

class NextRaceWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = NextRaceWidget()

    override fun onEnabled(context: Context) {
        super.onEnabled(context)
        RefreshWorker.schedule(context)
    }
}

private fun c(color: Color) = ColorProvider(color)
private fun style(color: Color, size: TextUnit, bold: Boolean = false) =
    TextStyle(color = c(color), fontSize = size, fontWeight = if (bold) FontWeight.Bold else FontWeight.Normal)

@Composable
private fun Content(race: Race?, now: Instant, hasCalendar: Boolean) {
    val size = LocalSize.current
    Box(
        modifier = GlanceModifier
            .fillMaxSize()
            .appWidgetBackground()
            .cornerRadius(24.dp)
            .background(c(Colors.Asphalt))
            .padding(14.dp)
            .clickable(actionStartActivity<MainActivity>()),
    ) {
        when {
            race == null -> Empty(hasCalendar, now)
            size.width < WIDE_MIN -> Small(race, now)
            else -> Wide(race, now, showSessions = size.height >= NextRaceWidget.TALL.height)
        }
    }
}

private val WIDE_MIN = NextRaceWidget.WIDE.width

@Composable
private fun Empty(hasCalendar: Boolean, now: Instant) {
    val nextYear = now.atZone(ZoneOffset.UTC).year + 1
    Column {
        Text(if (hasCalendar) "Season $nextYear" else "Next race", style = style(Colors.Soft, 13.sp))
        Text(
            if (hasCalendar) "Calendar coming soon" else "Open the app to load the calendar",
            style = style(Colors.White, 17.sp, bold = true),
            modifier = GlanceModifier.padding(top = 4.dp),
        )
        if (hasCalendar) {
            Text(
                "Checked twice a day. The countdown starts once the dates are in.",
                style = style(Colors.Soft, 12.sp),
                modifier = GlanceModifier.padding(top = 4.dp),
            )
        }
    }
}

/** Round, short race name, and the next session with its countdown. */
@Composable
private fun Small(race: Race, now: Instant) {
    val next = Schedule.currentOrNextSession(race, now) ?: race.race
    Column(modifier = GlanceModifier.fillMaxSize()) {
        Text("Round ${race.round}", style = style(Colors.Soft, 12.sp))
        Text(shortName(race.name), style = style(Colors.White, 17.sp, bold = true), maxLines = 2)
        Spacer(GlanceModifier.defaultWeight())
        Text(next.kind.short, style = style(Colors.Soft, 13.sp))
        Text(countdownOrLive(next, now), style = style(Colors.Red, 15.sp, bold = true))
    }
}

@Composable
private fun Wide(race: Race, now: Instant, showSessions: Boolean) {
    val next = Schedule.currentOrNextSession(race, now) ?: race.race
    Column(modifier = GlanceModifier.fillMaxSize()) {
        Text(
            "Round ${race.round} · ${race.locality.ifEmpty { race.country }} · ${formatWeekend(race)}",
            style = style(Colors.Soft, 13.sp),
            maxLines = 1,
        )
        Text(race.name, style = style(Colors.White, 21.sp, bold = true), maxLines = 1)
        Spacer(GlanceModifier.height(8.dp))
        Row(modifier = GlanceModifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Column(modifier = GlanceModifier.defaultWeight()) {
                Text(next.kind.label, style = style(Colors.White, 15.sp, bold = true))
                Text(formatSession(next), style = style(Colors.Soft, 13.sp))
            }
            Text(countdownOrLive(next, now), style = style(Colors.Red, 18.sp, bold = true))
        }
        if (showSessions) {
            Spacer(GlanceModifier.height(10.dp))
            Column(
                modifier = GlanceModifier.fillMaxWidth().cornerRadius(14.dp)
                    .background(c(Colors.Panel)).padding(horizontal = 10.dp, vertical = 6.dp),
            ) {
                race.sessions.forEach { SessionRow(it, now, isNext = it == next) }
                if (race.provisional) {
                    Text(
                        (if (race.isSprintWeekend) "Sprint weekend. " else "") + "Session times not announced yet.",
                        style = style(Colors.Soft, 12.sp),
                        modifier = GlanceModifier.padding(top = 4.dp),
                    )
                }
            }
        }
    }
}

/** One line of the weekend: past sessions dimmed, the next one in red. */
@Composable
private fun SessionRow(s: Session, now: Instant, isNext: Boolean) {
    val done = !s.end.isAfter(now)
    val color = when {
        isNext -> Colors.Red
        done -> Colors.Dim
        else -> Colors.White
    }
    Row(modifier = GlanceModifier.fillMaxWidth().padding(vertical = 2.dp)) {
        Text(s.kind.label, style = style(color, 13.sp, bold = isNext), modifier = GlanceModifier.defaultWeight())
        Text(
            if (Schedule.isLive(s, now)) "Live now" else formatSession(s),
            style = style(color, 13.sp, bold = isNext),
        )
    }
}

private fun countdownOrLive(s: Session, now: Instant) = when {
    Schedule.isLive(s, now) -> "Live now"
    !s.timeKnown -> Schedule.dayCountdown(now, s.start)
    else -> Schedule.countdown(now, s.start)
}
