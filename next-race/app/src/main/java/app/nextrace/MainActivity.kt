package app.nextrace

import android.Manifest
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.provider.Settings as AndroidSettings
import androidx.core.net.toUri
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.PrimaryScrollableTabRow
import androidx.compose.material3.Tab
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.nextrace.calendar.Race
import app.nextrace.calendar.ReminderGroup
import app.nextrace.calendar.Schedule
import app.nextrace.data.CalendarRepository
import app.nextrace.data.CalendarState
import app.nextrace.data.F1Repository
import app.nextrace.data.F1State
import app.nextrace.data.RefreshWorker
import app.nextrace.data.ReminderSettings
import app.nextrace.data.Settings
import app.nextrace.data.refreshAll
import app.nextrace.data.refreshF1
import app.nextrace.reminders.ReminderScheduler
import app.nextrace.widget.Colors
import app.nextrace.widget.NextRaceWidgetReceiver
import app.nextrace.widget.formatSession
import app.nextrace.widget.formatWeekend
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.time.Duration
import java.time.Instant

class MainActivity : ComponentActivity() {
    private var tab by mutableIntStateOf(TAB_NEXT)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        ReminderScheduler.createChannel(this)
        RefreshWorker.schedule(this)
        tab = savedInstanceState?.getInt(TAB) ?: intent.getIntExtra(TAB, TAB_NEXT)
        setContent {
            MaterialTheme(
                colorScheme = darkColorScheme(
                    primary = Colors.Red,
                    onPrimary = Color.White,
                    background = Colors.Asphalt,
                    surface = Colors.Panel,
                    onSurface = Color.White,
                ),
            ) { Home(tab) { tab = it } }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (intent.hasExtra(TAB)) tab = intent.getIntExtra(TAB, TAB_NEXT)
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putInt(TAB, tab)
    }

    companion object {
        private const val TAB = "tab"
        const val TAB_NEXT = 0
        const val TAB_RESULTS = 1
        const val TAB_STANDINGS = 2
        const val TAB_NEWS = 3

        /** Opens the app on one of its tabs; each tab gets its own address so widget taps don't mix. */
        fun openTab(context: Context, tab: Int): Intent =
            Intent(context, MainActivity::class.java)
                .setData("nextrace://tab/$tab".toUri())
                .putExtra(TAB, tab)
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    }
}

private val TABS = listOf("Next race", "Results", "Standings", "News")

@Composable
private fun Home(tab: Int, onTab: (Int) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var f1 by remember { mutableStateOf<F1State?>(null) }
    var photos by remember { mutableStateOf<Map<String, ImageBitmap>>(emptyMap()) }
    var f1Loading by remember { mutableStateOf(false) }

    fun loadF1(force: Boolean) = scope.launch {
        f1Loading = true
        if (f1 == null) f1 = withContext(Dispatchers.IO) { F1Repository.cached(context) }
        val fresh = refreshF1(context, force)
        f1 = fresh
        photos = withContext(Dispatchers.IO) { loadPhotos(context, fresh) }
        f1Loading = false
    }

    LifecycleResumeEffect(Unit) {
        loadF1(force = false)
        onPauseOrDispose { }
    }

    Column(Modifier.fillMaxSize().background(Colors.Asphalt).statusBarsPadding()) {
        PrimaryScrollableTabRow(
            selectedTabIndex = tab,
            containerColor = Colors.Asphalt,
            contentColor = Color.White,
            edgePadding = 8.dp,
        ) {
            TABS.forEachIndexed { i, title ->
                Tab(
                    selected = tab == i,
                    onClick = { onTab(i) },
                    text = { Text(title, fontSize = 15.sp, fontWeight = if (tab == i) FontWeight.Bold else FontWeight.Normal) },
                    selectedContentColor = Color.White,
                    unselectedContentColor = Colors.Soft,
                )
            }
        }
        val state = f1
        when (tab) {
            MainActivity.TAB_NEXT -> NextRaceTab()
            MainActivity.TAB_RESULTS -> ResultsTab(state, photos, f1Loading) { loadF1(force = true) }
            MainActivity.TAB_STANDINGS -> StandingsTab(state, photos, f1Loading) { loadF1(force = true) }
            else -> NewsTab(state, f1Loading) { loadF1(force = true) }
        }
    }
}

@Composable
private fun NextRaceTab() {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var calendar by remember { mutableStateOf(CalendarRepository.cached(context)) }
    var loading by remember { mutableStateOf(false) }
    var now by remember { mutableStateOf(Instant.now()) }
    var canNotify by remember { mutableStateOf(ReminderScheduler.canNotify(context)) }
    var exactAlarms by remember { mutableStateOf(ReminderScheduler.canUseExactAlarms(context)) }
    val settingsFlow = remember { Settings.flow(context) }
    val settings by settingsFlow.collectAsStateWithLifecycle(initialValue = null)

    fun load(force: Boolean) = scope.launch {
        loading = true
        calendar = refreshAll(context, fetch = true, force = force)
        now = Instant.now()
        loading = false
    }

    val askNotifications = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
        canNotify = ReminderScheduler.canNotify(context)
    }

    LifecycleResumeEffect(Unit) {
        canNotify = ReminderScheduler.canNotify(context)
        exactAlarms = ReminderScheduler.canUseExactAlarms(context)
        load(force = false)
        onPauseOrDispose { }
    }

    val next = Schedule.nextRace(calendar.races, now)
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Colors.Asphalt)
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        if (next != null) NextRaceCard(next, now)
        else if (calendar.updatedAt == null) {
            Text("Loading the calendar…", color = Color.White, fontSize = 22.sp, fontWeight = FontWeight.Bold)
        } else {
            Panel {
                Text("Next season's calendar is coming", color = Color.White, fontSize = 22.sp, fontWeight = FontWeight.Bold)
                Text(
                    "The free calendar service this app uses hasn't added the new season yet. " +
                        "The app checks twice a day; the widget and reminders start as soon as the dates are in.",
                    color = Colors.Soft, fontSize = 15.sp,
                )
            }
        }
        CalendarStatus(calendar, loading, now) { load(force = true) }

        settings?.let { s ->
            RemindersCard(
                s,
                canNotify = canNotify,
                exactAlarms = exactAlarms,
                onAskNotifications = {
                    if (Build.VERSION.SDK_INT >= 33) askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS)
                },
                onAskExactAlarms = {
                    if (Build.VERSION.SDK_INT >= 31) {
                        context.startActivity(Intent(AndroidSettings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM))
                    }
                },
                onChange = { updated ->
                    scope.launch {
                        Settings.save(context, updated)
                        ReminderScheduler.reschedule(context)
                    }
                },
            )
        }

        Button(onClick = { pinWidget(context, NextRaceWidgetReceiver::class.java) }, modifier = Modifier.fillMaxWidth().height(52.dp)) {
            Text("Add the widget to the home screen", fontSize = 16.sp)
        }
        Text(
            "Or long-press your home screen, choose Widgets and look for Next Race. " +
                "Make it 4×3 or taller to see the whole weekend.",
            color = Colors.Soft, fontSize = 14.sp,
        )

        val later = Schedule.upcoming(calendar.races, now).drop(1)
        if (later.isNotEmpty()) LaterRaces(later)
        Spacer(Modifier.navigationBarsPadding())
    }
}

@Composable
private fun NextRaceCard(race: Race, now: Instant) {
    val next = Schedule.currentOrNextSession(race, now)
    Panel {
        Text(
            "Round ${race.round} · ${race.circuit}, ${race.locality.ifEmpty { race.country }} · ${formatWeekend(race)}",
            color = Colors.Soft, fontSize = 14.sp,
        )
        Text(race.name, color = Color.White, fontSize = 28.sp, fontWeight = FontWeight.Bold, lineHeight = 32.sp)
        if (next != null) {
            val text = when {
                Schedule.isLive(next, now) -> "${next.kind.label} is live now"
                next.timeKnown -> "${next.kind.label} ${Schedule.countdown(now, next.start)}"
                Schedule.dayCountdown(now, next.start) != "Time TBC" ->
                    "${next.kind.label} ${Schedule.dayCountdown(now, next.start)}"
                else -> "${next.kind.label}: time not announced yet"
            }
            Text(text, color = Colors.Red, fontSize = 20.sp, fontWeight = FontWeight.Bold)
        }
        Spacer(Modifier.height(4.dp))
        race.sessions.forEach { s ->
            val isNext = s == next
            val done = !s.end.isAfter(now)
            val color = if (isNext) Colors.Red else if (done) Colors.Dim else Color.White
            Row(Modifier.fillMaxWidth().padding(vertical = 3.dp)) {
                Text(s.kind.label, Modifier.weight(1f), color = color, fontSize = 16.sp,
                    fontWeight = if (isNext) FontWeight.Bold else FontWeight.Normal)
                Text(formatSession(s), color = color, fontSize = 16.sp,
                    fontWeight = if (isNext) FontWeight.Bold else FontWeight.Normal)
            }
        }
        if (race.isSprintWeekend) Text("Sprint weekend", color = Color.White, fontSize = 15.sp, fontWeight = FontWeight.Bold)
        Text(
            if (race.provisional) {
                "Race date from the announced calendar. Session times aren't published yet; " +
                    "they appear here, with reminders, as soon as they are."
            } else "Times are in your phone's time zone.",
            color = Colors.Soft, fontSize = 13.sp,
        )
    }
}

@Composable
private fun CalendarStatus(state: CalendarState, loading: Boolean, now: Instant, onRefresh: () -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        val text = when {
            loading -> "Updating the calendar…"
            state.error != null -> state.error
            state.updatedAt != null -> "Calendar updated ${ago(state.updatedAt, now)}"
            else -> "Calendar not loaded yet"
        }
        Text(text, Modifier.weight(1f), color = if (state.error != null) Colors.Red else Colors.Soft, fontSize = 14.sp)
        TextButton(onClick = onRefresh, enabled = !loading) { Text("Refresh") }
    }
}

@Composable
private fun RemindersCard(
    s: ReminderSettings,
    canNotify: Boolean,
    exactAlarms: Boolean,
    onAskNotifications: () -> Unit,
    onAskExactAlarms: () -> Unit,
    onChange: (ReminderSettings) -> Unit,
) {
    Panel {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Session reminders", Modifier.weight(1f), color = Color.White, fontSize = 22.sp, fontWeight = FontWeight.Bold)
            Switch(
                checked = s.enabled,
                onCheckedChange = { onChange(s.copy(enabled = it)) },
                colors = SwitchDefaults.colors(checkedTrackColor = Colors.Red),
            )
        }
        if (s.enabled) {
            if (!canNotify) {
                Warning("Notifications are off for this app, so reminders can't show.", "Allow", onAskNotifications)
            } else if (!exactAlarms) {
                Warning(
                    "Reminders may arrive a few minutes late. Allow alarms for exact timing.",
                    "Allow", onAskExactAlarms,
                )
            }
            Text("How long before", color = Colors.Soft, fontSize = 14.sp)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Settings.LEAD_TIMES.forEach { m ->
                    FilterChip(
                        selected = s.minutesBefore == m,
                        onClick = { onChange(s.copy(minutesBefore = m)) },
                        label = { Text(if (m == 60) "1 h" else "$m min") },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = Colors.Red, selectedLabelColor = Color.White,
                        ),
                    )
                }
            }
            Text("Remind me for", color = Colors.Soft, fontSize = 14.sp)
            ReminderGroup.entries.forEach { g ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(
                        checked = g in s.groups,
                        onCheckedChange = { on -> onChange(s.copy(groups = if (on) s.groups + g else s.groups - g)) },
                        colors = CheckboxDefaults.colors(checkedColor = Colors.Red),
                    )
                    Text(g.label, color = Color.White, fontSize = 16.sp)
                }
            }
        }
    }
}

@Composable
private fun Warning(text: String, action: String, onClick: () -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(text, Modifier.weight(1f), color = Colors.Red, fontSize = 14.sp)
        OutlinedButton(onClick = onClick) { Text(action) }
    }
}

@Composable
private fun LaterRaces(races: List<Race>) {
    Panel {
        Text("Later this season", color = Color.White, fontSize = 22.sp, fontWeight = FontWeight.Bold)
        races.forEach { r ->
            Row(Modifier.fillMaxWidth().padding(vertical = 3.dp)) {
                Text("${r.round}", Modifier.padding(end = 12.dp), color = Colors.Soft, fontSize = 15.sp)
                Text(r.name + if (r.isSprintWeekend) " · Sprint" else "", Modifier.weight(1f), color = Color.White, fontSize = 15.sp)
                Text(formatWeekend(r), color = Colors.Soft, fontSize = 15.sp)
            }
        }
    }
}

@Composable
internal fun Panel(content: @Composable () -> Unit) {
    Card(
        colors = CardDefaults.cardColors(containerColor = Colors.Panel),
        shape = RoundedCornerShape(20.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { content() }
    }
}

internal fun ago(t: Instant, now: Instant): String {
    val m = Duration.between(t, now).toMinutes().coerceAtLeast(0)
    return when {
        m < 1 -> "just now"
        m < 60 -> "$m min ago"
        m < 48 * 60 -> "${m / 60} h ago"
        else -> "${m / (24 * 60)} days ago"
    }
}

internal fun pinWidget(context: Context, receiver: Class<*>) {
    val manager = AppWidgetManager.getInstance(context)
    if (manager.isRequestPinAppWidgetSupported) {
        manager.requestPinAppWidget(ComponentName(context, receiver), null, null)
    }
}
