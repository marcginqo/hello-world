package app.nextrace.widget

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import androidx.core.net.toUri
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.LocalContext
import androidx.glance.LocalSize
import androidx.glance.action.ActionParameters
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.action.ActionCallback
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.appWidgetBackground
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.provideContent
import androidx.glance.appwidget.state.updateAppWidgetState
import androidx.glance.background
import androidx.glance.currentState
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextAlign
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import app.nextrace.MainActivity
import app.nextrace.f1.Driver
import app.nextrace.f1.NewsItem
import app.nextrace.f1.RaceResult
import app.nextrace.f1.ResultRow
import app.nextrace.f1.Standings
import app.nextrace.f1.Team
import app.nextrace.f1.Teams
import app.nextrace.data.F1Repository
import app.nextrace.data.PhotoStore
import app.nextrace.data.RefreshWorker
import java.time.format.DateTimeFormatter
import java.util.Locale

private fun c(color: Color) = ColorProvider(color)
private fun style(color: Color, size: TextUnit, bold: Boolean = false, align: TextAlign = TextAlign.Start) =
    TextStyle(color = c(color), fontSize = size, fontWeight = if (bold) FontWeight.Bold else FontWeight.Normal, textAlign = align)

private fun teamColor(team: Team) = Color(Teams.color(team))

/** "442" or "12.5". */
fun formatPoints(p: Double): String = if (p % 1.0 == 0.0) p.toLong().toString() else p.toString()

/** "Abu Dhabi GP" */
fun shortRaceName(name: String) = name.replace("Grand Prix", "GP")

private val DAY = DateTimeFormatter.ofPattern("d MMM", Locale.ENGLISH)

@Composable
private fun Frame(open: Int, content: @Composable () -> Unit) {
    val context = LocalContext.current
    Box(
        modifier = GlanceModifier.fillMaxSize().appWidgetBackground().cornerRadius(24.dp)
            .background(c(Colors.Asphalt)).padding(14.dp)
            .clickable(actionStartActivity(MainActivity.openTab(context, open))),
    ) { content() }
}

/** The driver's photo, or a disc in the team colour with their code when there's no photo. */
@Composable
private fun Face(driver: Driver, team: Team, photo: Bitmap?, size: Dp) {
    if (photo != null) {
        Image(ImageProvider(photo), contentDescription = driver.name, modifier = GlanceModifier.size(size))
    } else {
        Box(
            modifier = GlanceModifier.size(size).cornerRadius(size / 2).background(c(teamColor(team))),
            contentAlignment = Alignment.Center,
        ) {
            Text(driver.shortCode, style = style(Colors.Asphalt, (size.value / 3.4f).sp, bold = true))
        }
    }
}

@Composable
private fun TeamBar(team: Team, width: Dp = 4.dp, height: Dp = 18.dp) {
    Spacer(GlanceModifier.width(width).height(height).cornerRadius(2.dp).background(c(teamColor(team))))
}

// ─── Results & news ───────────────────────────────────────────────────────────────────────────

class ResultsWidget : GlanceAppWidget() {
    override val sizeMode = SizeMode.Responsive(setOf(SMALL, WIDE, TALL, TALLER))

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val state = F1Repository.cached(context)
        val photos = state.results?.podium?.associate { it.driver.id to PhotoStore.bitmap(context, it.driver.id) }.orEmpty()
        provideContent { ResultsContent(state.results, state.news, photos) }
    }

    companion object {
        val SMALL = DpSize(110.dp, 110.dp)
        val WIDE = DpSize(250.dp, 110.dp)
        val TALL = DpSize(250.dp, 220.dp)
        val TALLER = DpSize(250.dp, 320.dp)
    }
}

class ResultsWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = ResultsWidget()

    override fun onEnabled(context: Context) {
        super.onEnabled(context)
        RefreshWorker.schedule(context)
    }
}

@Composable
private fun ResultsContent(result: RaceResult?, news: List<NewsItem>, photos: Map<String, Bitmap?>) {
    val size = LocalSize.current
    Frame(open = MainActivity.TAB_RESULTS) {
        when {
            result == null && news.isEmpty() -> Column {
                Text("Results & news", style = style(Colors.Soft, 13.sp))
                Text("Open the app to load them", style = style(Colors.White, 17.sp, bold = true))
            }
            size.width < ResultsWidget.WIDE.width -> if (result != null) Winner(result, photos) else Headlines(news, 3)
            else -> Column(modifier = GlanceModifier.fillMaxSize()) {
                if (result != null) Podium(result, photos)
                val room = when {
                    size.height >= ResultsWidget.TALLER.height -> 5
                    size.height >= ResultsWidget.TALL.height -> 3
                    result == null -> 3
                    else -> 0
                }
                if (room > 0 && news.isNotEmpty()) {
                    Spacer(GlanceModifier.height(10.dp))
                    Headlines(news, room)
                }
            }
        }
    }
}

@Composable
private fun Winner(result: RaceResult, photos: Map<String, Bitmap?>) {
    val win = result.podium.firstOrNull() ?: return
    Column(modifier = GlanceModifier.fillMaxSize()) {
        Text(shortRaceName(result.raceName), style = style(Colors.Soft, 12.sp), maxLines = 1)
        Spacer(GlanceModifier.height(6.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Face(win.driver, win.team, photos[win.driver.id], 40.dp)
            Spacer(GlanceModifier.width(8.dp))
            Column {
                Text("Winner", style = style(Colors.Red, 12.sp, bold = true))
                Text(win.driver.shortCode, style = style(Colors.White, 18.sp, bold = true))
            }
        }
        Spacer(GlanceModifier.defaultWeight())
        Text(win.driver.familyName, style = style(Colors.White, 14.sp, bold = true), maxLines = 1)
        Text(win.team.name, style = style(Colors.Soft, 12.sp), maxLines = 1)
    }
}

@Composable
private fun Podium(result: RaceResult, photos: Map<String, Bitmap?>) {
    Text(
        "${shortRaceName(result.raceName)} · Round ${result.round} · ${DAY.format(result.date)}",
        style = style(Colors.Soft, 13.sp), maxLines = 1,
    )
    Spacer(GlanceModifier.height(6.dp))
    Row(modifier = GlanceModifier.fillMaxWidth()) {
        result.podium.forEachIndexed { i, r ->
            if (i > 0) Spacer(GlanceModifier.width(6.dp))
            PodiumPlace(r, photos[r.driver.id], GlanceModifier.defaultWeight())
        }
    }
}

@Composable
private fun PodiumPlace(r: ResultRow, photo: Bitmap?, modifier: GlanceModifier) {
    Column(
        modifier = modifier.cornerRadius(14.dp).background(c(Colors.Panel)).padding(vertical = 6.dp, horizontal = 4.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("${r.position}", style = style(if (r.position == 1) Colors.Red else Colors.White, 15.sp, bold = true))
            Spacer(GlanceModifier.width(5.dp))
            Face(r.driver, r.team, photo, 34.dp)
        }
        Spacer(GlanceModifier.height(3.dp))
        Text(r.driver.shortCode, style = style(Colors.White, 14.sp, bold = true, align = TextAlign.Center))
        Spacer(GlanceModifier.width(28.dp).height(3.dp).cornerRadius(2.dp).background(c(teamColor(r.team))))
        Text(
            if (r.position == 1) "Winner" else r.gap,
            style = style(Colors.Soft, 11.sp, align = TextAlign.Center), maxLines = 1,
        )
    }
}

@Composable
private fun Headlines(news: List<NewsItem>, count: Int) {
    Column(modifier = GlanceModifier.fillMaxWidth()) {
        Text("F1 news", style = style(Colors.Soft, 12.sp, bold = true))
        news.take(count).forEach { item ->
            Row(
                modifier = GlanceModifier.fillMaxWidth().padding(top = 5.dp)
                    .clickable(actionStartActivity(Intent(Intent.ACTION_VIEW, item.link.toUri()))),
            ) {
                Spacer(GlanceModifier.width(3.dp).height(30.dp).background(c(Colors.Red)))
                Spacer(GlanceModifier.width(7.dp))
                Text(item.title, style = style(Colors.White, 13.sp), maxLines = 2)
            }
        }
    }
}

// ─── Standings ────────────────────────────────────────────────────────────────────────────────

private val SHOW_TEAMS = booleanPreferencesKey("show_teams")

class StandingsWidget : GlanceAppWidget() {
    override val sizeMode = SizeMode.Responsive(setOf(SMALL, WIDE, TALL, TALLER))

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val standings = F1Repository.cached(context).standings
        val photos = standings?.drivers?.take(12)?.associate { it.driver.id to PhotoStore.bitmap(context, it.driver.id) }.orEmpty()
        provideContent {
            val teams = currentState<Preferences>()[SHOW_TEAMS] ?: false
            StandingsContent(standings, photos, teams)
        }
    }

    companion object {
        val SMALL = DpSize(110.dp, 110.dp)
        val WIDE = DpSize(250.dp, 110.dp)
        val TALL = DpSize(250.dp, 220.dp)
        val TALLER = DpSize(250.dp, 330.dp)
    }
}

class StandingsWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = StandingsWidget()

    override fun onEnabled(context: Context) {
        super.onEnabled(context)
        RefreshWorker.schedule(context)
    }
}

/** Switches the standings widget between drivers and teams. */
class ToggleStandings : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        updateAppWidgetState(context, glanceId) { it[SHOW_TEAMS] = !(it[SHOW_TEAMS] ?: false) }
        StandingsWidget().update(context, glanceId)
    }
}

@Composable
private fun StandingsContent(standings: Standings?, photos: Map<String, Bitmap?>, showTeams: Boolean) {
    val size = LocalSize.current
    Frame(open = MainActivity.TAB_STANDINGS) {
        if (standings == null) {
            Column {
                Text("Standings", style = style(Colors.Soft, 13.sp))
                Text("Open the app to load them", style = style(Colors.White, 17.sp, bold = true))
            }
            return@Frame
        }
        val small = size.width < StandingsWidget.WIDE.width
        // 28dp of padding and a 42dp header, then rows of 26dp (with a photo) or 24dp.
        val rows = ((size.height.value - 28 - 42) / if (showTeams || small) 24f else 26f).toInt().coerceIn(1, 12)
        Column(modifier = GlanceModifier.fillMaxSize()) {
            Row(modifier = GlanceModifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Column(modifier = GlanceModifier.defaultWeight()) {
                    Text(if (showTeams) "Teams" else "Drivers", style = style(Colors.White, 15.sp, bold = true))
                    if (!small) {
                        Text("${standings.season} · after round ${standings.round}", style = style(Colors.Soft, 11.sp))
                    }
                }
                Box(
                    modifier = GlanceModifier.cornerRadius(12.dp).background(c(Colors.Panel))
                        .padding(horizontal = 10.dp, vertical = 5.dp)
                        .clickable(actionRunCallback<ToggleStandings>()),
                ) {
                    Text(if (showTeams) "Drivers" else "Teams", style = style(Colors.Red, 12.sp, bold = true))
                }
            }
            Spacer(GlanceModifier.height(6.dp))
            if (showTeams) {
                standings.teams.take(rows).forEach { t ->
                    StandingRow(t.position, null, t.team, if (small) Teams.look(t.team).short else t.team.name, t.points, small)
                }
            } else {
                standings.drivers.take(rows).forEach { d ->
                    StandingRow(
                        d.position, if (small) null else ({ Face(d.driver, d.team, photos[d.driver.id], 22.dp) }),
                        d.team, if (small) d.driver.shortCode else d.driver.name, d.points, small,
                    )
                }
            }
        }
    }
}

@Composable
private fun StandingRow(
    position: Int,
    face: (@Composable () -> Unit)?,
    team: Team,
    name: String,
    points: Double,
    small: Boolean,
) {
    Row(
        modifier = GlanceModifier.fillMaxWidth().padding(vertical = if (face != null) 2.dp else 3.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text("$position", style = style(if (position == 1) Colors.Red else Colors.Soft, 13.sp, bold = true),
            modifier = GlanceModifier.width(if (small) 18.dp else 22.dp))
        TeamBar(team, height = 16.dp)
        Spacer(GlanceModifier.width(6.dp))
        if (face != null) {
            face()
            Spacer(GlanceModifier.width(6.dp))
        }
        Text(name, style = style(Colors.White, 13.sp, bold = position == 1), maxLines = 1,
            modifier = GlanceModifier.defaultWeight())
        Text(formatPoints(points), style = style(Colors.White, 13.sp, bold = true))
    }
}
