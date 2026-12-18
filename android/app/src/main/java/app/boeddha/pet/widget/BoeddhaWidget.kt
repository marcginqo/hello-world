package app.boeddha.pet.widget

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.LocalSize
import androidx.glance.action.ActionParameters
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.LinearProgressIndicator
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.action.ActionCallback
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.action.actionStartActivity
import androidx.glance.appwidget.appWidgetBackground
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxHeight
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.width
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import app.boeddha.pet.MainActivity
import app.boeddha.pet.data.PetState
import app.boeddha.pet.data.PetStore
import app.boeddha.pet.data.RefreshWorker
import app.boeddha.pet.mood.Mood
import app.boeddha.pet.mood.MoodEngine
import app.boeddha.pet.mood.Palette
import app.boeddha.pet.mood.drawable
import app.boeddha.pet.mood.sky
import java.text.NumberFormat

class BoeddhaWidget : GlanceAppWidget() {

    override val sizeMode = SizeMode.Responsive(setOf(SMALL, WIDE, WIDE_TALL))

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val state = PetStore.read(context)
        val mood = state.mood()
        val night = state.isNight()
        provideContent { Content(state, mood, night) }
    }

    companion object {
        val SMALL = DpSize(110.dp, 110.dp)
        val WIDE = DpSize(250.dp, 110.dp)
        val WIDE_TALL = DpSize(250.dp, 150.dp)
    }
}

class BoeddhaWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = BoeddhaWidget()

    override fun onEnabled(context: Context) {
        super.onEnabled(context)
        RefreshWorker.schedule(context)
    }

    override fun onDisabled(context: Context) {
        super.onDisabled(context)
        RefreshWorker.cancel(context)
    }
}

/** Tapping the widget pets Boeddha: hearts for an hour. */
class PetAction : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        PetStore.markPetted(context)
        BoeddhaWidget().update(context, glanceId)
    }
}

private fun color(c: Color) = ColorProvider(c)

@Composable
private fun Content(state: PetState, mood: Mood, night: Boolean) {
    val wide = LocalSize.current.width >= BoeddhaWidget.WIDE.width
    Box(
        modifier = GlanceModifier
            .fillMaxSize()
            .appWidgetBackground()
            .cornerRadius(26.dp)
            .background(color(Palette.Card))
            .padding(10.dp)
            .clickable(actionRunCallback<PetAction>()),
    ) {
        if (wide) {
            Row(modifier = GlanceModifier.fillMaxSize(), verticalAlignment = Alignment.CenterVertically) {
                Scene(mood, night, GlanceModifier.fillMaxHeight().width(120.dp))
                Spacer(GlanceModifier.width(12.dp))
                Details(state, mood)
            }
        } else {
            Column(modifier = GlanceModifier.fillMaxSize(), horizontalAlignment = Alignment.CenterHorizontally) {
                Scene(mood, night, GlanceModifier.fillMaxWidth().defaultWeight())
                Text(
                    text = mood.label,
                    style = TextStyle(color = color(Palette.Ink), fontSize = 13.sp, fontWeight = FontWeight.Bold),
                    modifier = GlanceModifier.padding(top = 4.dp),
                )
            }
        }
    }
}

/** Sky, grass and Boeddha, with the mood's hearts, Zs or exclamation marks in the corner. */
@Composable
private fun Scene(mood: Mood, night: Boolean, modifier: GlanceModifier) {
    val sky = if (night) Palette.NightSky else mood.sky
    val grass = if (night) Palette.NightGrass else Palette.Grass
    Box(modifier = modifier.cornerRadius(18.dp).background(color(sky))) {
        Column(modifier = GlanceModifier.fillMaxSize()) {
            Spacer(GlanceModifier.defaultWeight())
            Spacer(GlanceModifier.fillMaxWidth().height(26.dp).background(color(grass)))
        }
        Image(
            provider = ImageProvider(mood.drawable),
            contentDescription = "Boeddha, ${mood.label.lowercase()}",
            modifier = GlanceModifier.fillMaxSize().padding(top = 6.dp),
        )
        if (mood.fx.isNotEmpty()) {
            Box(modifier = GlanceModifier.fillMaxSize().padding(6.dp), contentAlignment = Alignment.TopEnd) {
                Text(
                    text = mood.fx,
                    style = TextStyle(
                        color = color(if (night) Color.White else Palette.Ink),
                        fontSize = 16.sp,
                        fontWeight = FontWeight.Bold,
                    ),
                )
            }
        }
    }
}

@Composable
private fun Details(state: PetState, mood: Mood) {
    val steps = state.stepsToday
    val screen = state.screenToday
    // In the shortest wide size the message gets one line, to leave room for screen time.
    val compact = LocalSize.current.height < BoeddhaWidget.WIDE_TALL.height
    Column(modifier = GlanceModifier.fillMaxWidth()) {
        Text(
            text = state.name,
            style = TextStyle(color = color(Palette.Ink), fontSize = 20.sp, fontWeight = FontWeight.Bold),
            // Tapping the name opens the app; tapping anywhere else pets Boeddha.
            modifier = GlanceModifier.clickable(actionStartActivity<MainActivity>()),
        )
        Text(
            text = mood.message,
            style = TextStyle(color = color(Palette.Soft), fontSize = 14.sp),
            maxLines = if (compact) 1 else 2,
            modifier = GlanceModifier.padding(top = 2.dp, bottom = if (compact) 6.dp else 8.dp),
        )
        LinearProgressIndicator(
            progress = ((steps ?: 0).toFloat() / state.stepGoal).coerceIn(0f, 1f),
            modifier = GlanceModifier.fillMaxWidth().height(8.dp),
            color = color(Palette.Pink),
            backgroundColor = color(Palette.Track),
        )
        Text(
            text = if (steps != null) "${NumberFormat.getIntegerInstance().format(steps)} of ${state.stepGoal / 1000}k steps"
            else "Open the app to connect steps",
            style = TextStyle(color = color(Palette.Soft), fontSize = 12.sp),
            modifier = GlanceModifier.padding(top = 4.dp),
        )
        // Shown once usage access is on; pink past the 4 hours that make Boeddha bored.
        if (screen != null) {
            Text(
                text = "Screen time ${screenTimeText(screen)}",
                style = TextStyle(
                    color = color(if (screen > MoodEngine.BORED_SCREEN_MINUTES) Palette.Pink else Palette.Soft),
                    fontSize = 12.sp,
                    fontWeight = if (screen > MoodEngine.BORED_SCREEN_MINUTES) FontWeight.Bold else FontWeight.Normal,
                ),
            )
        }
    }
}

/** "45 min", "2 h", "2 h 15 min". */
internal fun screenTimeText(minutes: Int): String {
    val h = minutes / 60
    val m = minutes % 60
    return when {
        h == 0 -> "$m min"
        m == 0 -> "$h h"
        else -> "$h h $m min"
    }
}
