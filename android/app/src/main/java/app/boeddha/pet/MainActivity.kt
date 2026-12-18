package app.boeddha.pet

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import androidx.core.net.toUri
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.appwidget.updateAll
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.boeddha.pet.data.PetState
import app.boeddha.pet.data.PetStore
import app.boeddha.pet.data.RefreshWorker
import app.boeddha.pet.data.ScreenTime
import app.boeddha.pet.data.StepsReader
import app.boeddha.pet.data.refreshPet
import app.boeddha.pet.mood.Palette
import app.boeddha.pet.mood.drawable
import app.boeddha.pet.mood.sky
import app.boeddha.pet.widget.BoeddhaWidget
import app.boeddha.pet.widget.BoeddhaWidgetReceiver
import kotlinx.coroutines.launch
import java.text.NumberFormat

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        RefreshWorker.schedule(this)
        setContent {
            MaterialTheme(
                colorScheme = lightColorScheme(
                    primary = Palette.Pink,
                    onPrimary = Color.White,
                    background = Palette.Card,
                    surface = Color.White,
                    onSurface = Palette.Ink,
                ),
            ) { HomeScreen() }
        }
    }
}

@Composable
private fun HomeScreen() {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val flow = remember { PetStore.flow(context) }
    val state by flow.collectAsStateWithLifecycle(initialValue = null)

    var hasSteps by remember { mutableStateOf(false) }
    var hasScreen by remember { mutableStateOf(false) }
    var tick by remember { mutableStateOf(0) }

    fun refresh() = scope.launch {
        hasSteps = StepsReader.hasPermission(context)
        hasScreen = ScreenTime.hasAccess(context)
        refreshPet(context)
        tick++
    }

    val askHealth = rememberLauncherForActivityResult(
        PermissionController.createRequestPermissionResultContract()
    ) { refresh() }

    // Re-read steps and screen time every time the app comes to the front.
    LifecycleResumeEffect(Unit) {
        refresh()
        onPauseOrDispose { }
    }

    val s = state ?: return
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Palette.Card)
            .verticalScroll(rememberScrollState()),
    ) {
        Hero(s, tick) {
            scope.launch {
                PetStore.markPetted(context)
                BoeddhaWidget().updateAll(context)
            }
        }
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            TodayCard(
                s, hasSteps, hasScreen,
                onConnectSteps = {
                    scope.launch {
                        when (StepsReader.status(context)) {
                            HealthConnectClient.SDK_AVAILABLE ->
                                askHealth.launch(StepsReader.permissionsToRequest(context))
                            HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED ->
                                openHealthConnectInStore(context)
                            else -> {}
                        }
                    }
                },
                onAllowUsage = { context.startActivity(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS)) },
                healthConnectMissing = StepsReader.status(context) == HealthConnectClient.SDK_UNAVAILABLE,
            )
            SettingsCard(s) { name, goal, bed, wake ->
                scope.launch {
                    PetStore.saveSettings(context, name, goal, bed, wake)
                    BoeddhaWidget().updateAll(context)
                }
            }
            Button(
                onClick = { pinWidget(context) },
                modifier = Modifier.fillMaxWidth().height(52.dp),
            ) { Text("Add Boeddha to the home screen", fontSize = 16.sp) }
            Text(
                "Or long-press your home screen, choose Widgets and look for Boeddha.",
                color = Palette.Soft, fontSize = 14.sp,
            )
            Spacer(Modifier.navigationBarsPadding())
        }
    }
}

@Composable
private fun Hero(s: PetState, tick: Int, onPet: () -> Unit) {
    // tick makes the mood re-evaluate after each refresh (the time of day moves on).
    val mood = remember(s, tick) { s.mood() }
    val night = remember(s, tick) { s.isNight() }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(if (night) Palette.NightSky else mood.sky)
            .statusBarsPadding()
            .padding(top = 24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(contentAlignment = Alignment.TopEnd) {
            Image(
                painter = painterResource(mood.drawable),
                contentDescription = "Boeddha, ${mood.label.lowercase()}. Tap to pet.",
                modifier = Modifier.size(240.dp).clip(RoundedCornerShape(24.dp)).clickable(onClick = onPet),
            )
            Text(mood.fx, fontSize = 26.sp, fontWeight = FontWeight.Bold, color = if (night) Color.White else Palette.Ink)
        }
        Column(
            modifier = Modifier.fillMaxWidth().background(if (night) Palette.NightGrass else Palette.Grass).padding(16.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text(s.name, fontSize = 30.sp, fontWeight = FontWeight.Bold, color = Palette.Ink.takeUnless { night } ?: Color.White)
            Text(mood.message, fontSize = 17.sp, color = Palette.Ink.takeUnless { night } ?: Color.White)
            Text("${mood.label} · tap Boeddha to pet", fontSize = 14.sp, color = Palette.Ink.copy(alpha = .7f).takeUnless { night } ?: Color.White.copy(alpha = .8f))
        }
    }
}

@Composable
private fun TodayCard(
    s: PetState,
    hasSteps: Boolean,
    hasScreen: Boolean,
    onConnectSteps: () -> Unit,
    onAllowUsage: () -> Unit,
    healthConnectMissing: Boolean,
) {
    val fmt = NumberFormat.getIntegerInstance()
    Section("Today") {
        val steps = s.stepsToday
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("Steps", color = Palette.Soft, fontSize = 14.sp)
                Text(
                    if (steps != null) "${fmt.format(steps)} of ${fmt.format(s.stepGoal)}" else "Not connected",
                    fontSize = 20.sp, fontWeight = FontWeight.Bold,
                )
            }
            if (!hasSteps && !healthConnectMissing) OutlinedButton(onClick = onConnectSteps) { Text("Connect") }
        }
        if (healthConnectMissing) {
            Text("Health Connect isn't available on this phone, so Boeddha can't see your steps.", color = Palette.Soft, fontSize = 14.sp)
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("Screen time", color = Palette.Soft, fontSize = 14.sp)
                val m = s.screenToday
                Text(
                    if (m != null) "${m / 60} h ${m % 60} min" else "Not allowed yet",
                    fontSize = 20.sp, fontWeight = FontWeight.Bold,
                )
            }
            if (!hasScreen) OutlinedButton(onClick = onAllowUsage) { Text("Allow") }
        }
        if (!hasScreen) {
            Text(
                "Optional. Find Boeddha under Usage access and switch it on. Without it, Boeddha never gets bored.",
                color = Palette.Soft, fontSize = 14.sp,
            )
        }
    }
}

@Composable
private fun SettingsCard(s: PetState, onSave: (String, Int, Int, Int) -> Unit) {
    var name by remember { mutableStateOf(s.name) }
    var goal by remember { mutableFloatStateOf(s.stepGoal.toFloat()) }
    // Bedtime runs 20:00 → 02:00, stored as minutes after midnight.
    var bed by remember { mutableFloatStateOf(((s.bedtimeMinute + 24 * 60 - 20 * 60) % (24 * 60)).toFloat()) }
    var wake by remember { mutableFloatStateOf(s.wakeMinute.toFloat()) }
    LaunchedEffect(name, goal, bed, wake) {
        kotlinx.coroutines.delay(400)
        onSave(name, goal.toInt(), ((bed.toInt() + 20 * 60) % (24 * 60)), wake.toInt())
    }
    val sliderColors = SliderDefaults.colors(thumbColor = Palette.Pink, activeTrackColor = Palette.Pink)
    Section("Settings") {
        OutlinedTextField(value = name, onValueChange = { name = it.take(14) }, label = { Text("Name") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        Label("Daily step goal", NumberFormat.getIntegerInstance().format(goal.toInt()))
        Slider(value = goal, onValueChange = { goal = it }, valueRange = 2000f..20000f, steps = 35, colors = sliderColors)
        Label("Bedtime", clock(((bed.toInt() + 20 * 60) % (24 * 60))))
        Slider(value = bed, onValueChange = { bed = it }, valueRange = 0f..360f, steps = 11, colors = sliderColors)
        Label("Wakes up", clock(wake.toInt()))
        Slider(value = wake, onValueChange = { wake = it }, valueRange = 300f..660f, steps = 11, colors = sliderColors)
        Text("Changes save automatically and show on the widget straight away.", color = Palette.Soft, fontSize = 14.sp)
    }
}

@Composable
private fun Section(title: String, content: @Composable () -> Unit) {
    Card(
        colors = CardDefaults.cardColors(containerColor = Color.White),
        shape = RoundedCornerShape(20.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(title, fontSize = 22.sp, fontWeight = FontWeight.Bold, color = Palette.Ink)
            content()
        }
    }
}

@Composable
private fun Label(name: String, value: String) {
    Row(Modifier.fillMaxWidth()) {
        Text(name, Modifier.weight(1f), fontWeight = FontWeight.Medium)
        Text(value, fontWeight = FontWeight.Bold)
    }
}

private fun clock(minute: Int) = "%02d:%02d".format(minute / 60, minute % 60)

private fun pinWidget(context: Context) {
    val manager = AppWidgetManager.getInstance(context)
    if (manager.isRequestPinAppWidgetSupported) {
        manager.requestPinAppWidget(ComponentName(context, BoeddhaWidgetReceiver::class.java), null, null)
    }
}

private fun openHealthConnectInStore(context: Context) {
    val uri = "market://details?id=com.google.android.apps.healthdata&url=healthconnect%3A%2F%2Fonboarding".toUri()
    context.startActivity(Intent(Intent.ACTION_VIEW, uri).setPackage("com.android.vending"))
}
