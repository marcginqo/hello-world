package app.nextrace

import android.content.Context
import android.content.Intent
import androidx.core.net.toUri
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.nextrace.data.F1State
import app.nextrace.data.PhotoStore
import app.nextrace.f1.Driver
import app.nextrace.f1.ResultRow
import app.nextrace.f1.Team
import app.nextrace.f1.Teams
import app.nextrace.widget.Colors
import app.nextrace.widget.ResultsWidgetReceiver
import app.nextrace.widget.StandingsWidgetReceiver
import app.nextrace.widget.formatPoints
import java.time.Instant
import java.time.format.DateTimeFormatter
import java.util.Locale

/** The saved photos of everyone in the results and standings, ready to draw. */
internal fun loadPhotos(context: Context, state: F1State): Map<String, ImageBitmap> {
    val ids = (state.results?.rows?.map { it.driver.id }.orEmpty() +
        state.standings?.drivers?.map { it.driver.id }.orEmpty()).distinct()
    return ids.mapNotNull { id -> PhotoStore.bitmap(context, id)?.let { id to it.asImageBitmap() } }.toMap()
}

private fun open(context: Context, url: String) {
    context.startActivity(Intent(Intent.ACTION_VIEW, url.toUri()))
}

@Composable
private fun TabPage(content: @Composable () -> Unit) {
    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        content()
        Spacer(Modifier.navigationBarsPadding())
    }
}

@Composable
private fun Status(state: F1State?, loading: Boolean, updated: Instant?, what: String, onRefresh: () -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        val text = when {
            loading -> "Updating…"
            state?.error != null -> state.error
            updated != null -> "${what.replaceFirstChar { it.uppercase() }} updated ${ago(updated, Instant.now())}"
            else -> "Not loaded yet"
        }
        Text(text, Modifier.weight(1f), color = if (state?.error != null && !loading) Colors.Red else Colors.Soft, fontSize = 14.sp)
        TextButton(onClick = onRefresh, enabled = !loading) { Text("Refresh") }
    }
}

@Composable
private fun AddWidget(label: String, receiver: Class<*>) {
    val context = LocalContext.current
    Button(onClick = { pinWidget(context, receiver) }, modifier = Modifier.fillMaxWidth().height(52.dp)) {
        Text(label, fontSize = 16.sp)
    }
}

@Composable
private fun Face(driver: Driver, team: Team, photo: ImageBitmap?, size: Dp) {
    if (photo != null) {
        Image(photo, contentDescription = driver.name, modifier = Modifier.size(size).clip(CircleShape))
    } else {
        Box(Modifier.size(size).clip(CircleShape).background(Color(Teams.color(team))), contentAlignment = Alignment.Center) {
            Text(driver.shortCode, color = Colors.Asphalt, fontSize = (size.value / 3.4f).sp, fontWeight = FontWeight.Bold)
        }
    }
}

@Composable
private fun TeamBar(team: Team, height: Dp = 30.dp) {
    Box(Modifier.width(4.dp).height(height).clip(RoundedCornerShape(2.dp)).background(Color(Teams.color(team))))
}

private val DATE = DateTimeFormatter.ofPattern("EEEE d MMMM yyyy", Locale.ENGLISH)

// ─── Results ──────────────────────────────────────────────────────────────────────────────────

@Composable
internal fun ResultsTab(state: F1State?, photos: Map<String, ImageBitmap>, loading: Boolean, onRefresh: () -> Unit) {
    TabPage {
        val result = state?.results
        if (result == null) {
            Text(if (loading || state == null) "Loading the results…" else "No results yet",
                color = Color.White, fontSize = 22.sp, fontWeight = FontWeight.Bold)
        } else {
            Panel {
                Text("Round ${result.round} · ${result.season} · ${DATE.format(result.date)}", color = Colors.Soft, fontSize = 14.sp)
                Text(result.raceName, color = Color.White, fontSize = 28.sp, fontWeight = FontWeight.Bold, lineHeight = 32.sp)
                Row(Modifier.fillMaxWidth().padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    result.podium.forEach { r -> PodiumCard(r, photos[r.driver.id], Modifier.weight(1f)) }
                }
            }
            Panel {
                Text("Classification", color = Color.White, fontSize = 22.sp, fontWeight = FontWeight.Bold)
                result.rows.forEach { r -> ResultLine(r, photos[r.driver.id]) }
            }
        }
        Status(state, loading, state?.resultsUpdatedAt, "results", onRefresh)
        AddWidget("Add the results & news widget", ResultsWidgetReceiver::class.java)
        PhotoCredits()
    }
}

@Composable
private fun PodiumCard(r: ResultRow, photo: ImageBitmap?, modifier: Modifier) {
    Column(
        modifier.clip(RoundedCornerShape(16.dp)).background(Colors.Asphalt).padding(10.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Text(if (r.position == 1) "Winner" else "P${r.position}",
            color = if (r.position == 1) Colors.Red else Colors.Soft, fontSize = 13.sp, fontWeight = FontWeight.Bold)
        Face(r.driver, r.team, photo, 64.dp)
        Text(r.driver.familyName, color = Color.White, fontSize = 15.sp, fontWeight = FontWeight.Bold,
            maxLines = 1, overflow = TextOverflow.Ellipsis)
        Box(Modifier.width(36.dp).height(4.dp).clip(RoundedCornerShape(2.dp)).background(Color(Teams.color(r.team))))
        Text(r.team.name, color = Colors.Soft, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Text(r.gap, color = Colors.Soft, fontSize = 12.sp, maxLines = 1)
    }
}

@Composable
private fun ResultLine(r: ResultRow, photo: ImageBitmap?) {
    val out = r.positionText.toIntOrNull() == null
    Row(Modifier.fillMaxWidth().padding(vertical = 3.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(if (out) "–" else "${r.position}", Modifier.width(28.dp), color = Colors.Soft, fontSize = 15.sp, fontWeight = FontWeight.Bold)
        TeamBar(r.team)
        Spacer(Modifier.width(8.dp))
        Face(r.driver, r.team, photo, 34.dp)
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f)) {
            Text(r.driver.name, color = if (out) Colors.Soft else Color.White, fontSize = 15.sp,
                fontWeight = if (r.position == 1) FontWeight.Bold else FontWeight.Normal, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(r.team.name + if (r.fastestLap) " · Fastest lap" else "", color = Colors.Soft, fontSize = 12.sp, maxLines = 1)
        }
        Column(horizontalAlignment = Alignment.End) {
            Text(r.gap, color = if (out) Colors.Red else Color.White, fontSize = 14.sp)
            if (r.points > 0) Text("+${formatPoints(r.points)} pts", color = Colors.Soft, fontSize = 12.sp)
        }
    }
}

// ─── Standings ────────────────────────────────────────────────────────────────────────────────

@Composable
internal fun StandingsTab(state: F1State?, photos: Map<String, ImageBitmap>, loading: Boolean, onRefresh: () -> Unit) {
    var teams by rememberSaveable { mutableStateOf(false) }
    TabPage {
        val s = state?.standings
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf(false to "Drivers", true to "Teams").forEach { (value, label) ->
                FilterChip(
                    selected = teams == value,
                    onClick = { teams = value },
                    label = { Text(label, fontSize = 15.sp) },
                    colors = FilterChipDefaults.filterChipColors(selectedContainerColor = Colors.Red, selectedLabelColor = Color.White),
                )
            }
        }
        if (s == null) {
            Text(if (loading || state == null) "Loading the standings…" else "No standings yet",
                color = Color.White, fontSize = 22.sp, fontWeight = FontWeight.Bold)
        } else {
            Panel {
                Text("${s.season} championship · after round ${s.round}", color = Colors.Soft, fontSize = 14.sp)
                if (teams) {
                    s.teams.forEach { t ->
                        Row(Modifier.fillMaxWidth().padding(vertical = 5.dp), verticalAlignment = Alignment.CenterVertically) {
                            Text("${t.position}", Modifier.width(28.dp), color = if (t.position == 1) Colors.Red else Colors.Soft,
                                fontSize = 15.sp, fontWeight = FontWeight.Bold)
                            TeamBar(t.team)
                            Spacer(Modifier.width(10.dp))
                            Column(Modifier.weight(1f)) {
                                Text(t.team.name, color = Color.White, fontSize = 16.sp, fontWeight = if (t.position == 1) FontWeight.Bold else FontWeight.Normal)
                                if (t.wins > 0) Text("${t.wins} win" + if (t.wins > 1) "s" else "", color = Colors.Soft, fontSize = 12.sp)
                            }
                            Text(formatPoints(t.points), color = Color.White, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                } else {
                    s.drivers.forEach { d ->
                        Row(Modifier.fillMaxWidth().padding(vertical = 3.dp), verticalAlignment = Alignment.CenterVertically) {
                            Text("${d.position}", Modifier.width(28.dp), color = if (d.position == 1) Colors.Red else Colors.Soft,
                                fontSize = 15.sp, fontWeight = FontWeight.Bold)
                            TeamBar(d.team)
                            Spacer(Modifier.width(8.dp))
                            Face(d.driver, d.team, photos[d.driver.id], 34.dp)
                            Spacer(Modifier.width(10.dp))
                            Column(Modifier.weight(1f)) {
                                Text(d.driver.name, color = Color.White, fontSize = 15.sp,
                                    fontWeight = if (d.position == 1) FontWeight.Bold else FontWeight.Normal,
                                    maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text(d.team.name + if (d.wins > 0) " · ${d.wins} win" + (if (d.wins > 1) "s" else "") else "",
                                    color = Colors.Soft, fontSize = 12.sp, maxLines = 1)
                            }
                            Text(formatPoints(d.points), color = Color.White, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }
        }
        Status(state, loading, state?.resultsUpdatedAt, "standings", onRefresh)
        AddWidget("Add the standings widget", StandingsWidgetReceiver::class.java)
        Text("On the widget, tap Teams or Drivers in the corner to switch.", color = Colors.Soft, fontSize = 14.sp)
        PhotoCredits()
    }
}

// ─── News ─────────────────────────────────────────────────────────────────────────────────────

@Composable
internal fun NewsTab(state: F1State?, loading: Boolean, onRefresh: () -> Unit) {
    val context = LocalContext.current
    TabPage {
        val news = state?.news.orEmpty()
        if (news.isEmpty()) {
            Text(if (loading || state == null) "Loading the news…" else "No news loaded",
                color = Color.White, fontSize = 22.sp, fontWeight = FontWeight.Bold)
        }
        news.forEach { item ->
            Panel {
                Column(Modifier.fillMaxWidth().clickable { open(context, item.link) }, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(item.title, color = Color.White, fontSize = 18.sp, fontWeight = FontWeight.Bold, lineHeight = 23.sp)
                    if (item.summary.isNotEmpty()) {
                        Text(item.summary, color = Colors.Soft, fontSize = 14.sp, maxLines = 3, overflow = TextOverflow.Ellipsis)
                    }
                    Text("Read on formula1.com", color = Colors.Red, fontSize = 13.sp, fontWeight = FontWeight.Bold)
                }
            }
        }
        Status(state, loading, state?.newsUpdatedAt, "news", onRefresh)
        Text("Headlines from the formula1.com news feed. Tap one to read it in your browser.",
            color = Colors.Soft, fontSize = 14.sp)
        AddWidget("Add the results & news widget", ResultsWidgetReceiver::class.java)
    }
}

// ─── Credits ──────────────────────────────────────────────────────────────────────────────────

@Composable
private fun PhotoCredits() {
    val context = LocalContext.current
    var shown by rememberSaveable { mutableStateOf(false) }
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(
            "Results and standings: Jolpica F1 API. Driver photos: Wikimedia Commons, used under their free " +
                "licences. Teams are shown by colour; team logos are trademarks and aren't included.",
            color = Colors.Soft, fontSize = 13.sp,
        )
        TextButton(onClick = { shown = !shown }) { Text(if (shown) "Hide photo credits" else "Photo credits") }
        if (shown) {
            val credits = PhotoStore.credits(context)
            if (credits.isEmpty()) Text("No photos downloaded yet.", color = Colors.Soft, fontSize = 13.sp)
            credits.forEach { c ->
                Column(Modifier.fillMaxWidth().clickable { open(context, c.filePage) }.padding(vertical = 4.dp)) {
                    Text(c.driverName, color = Color.White, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                    Text("${c.fileName} · author and licence on Wikimedia Commons", color = Colors.Soft, fontSize = 12.sp)
                }
            }
        }
    }
}
