package app.boeddha.pet

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.material3.Text
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.boeddha.pet.mood.Palette

/** Shown by Health Connect when someone asks why Boeddha wants their steps. */
class PrivacyActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            Column(
                modifier = Modifier.fillMaxSize().background(Palette.Card).systemBarsPadding().padding(24.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Text("Why Boeddha reads your steps", fontSize = 26.sp, fontWeight = FontWeight.Bold, color = Palette.Ink)
                Text(
                    "Boeddha gets the zoomies when you reach your step goal and gets restless when you've barely " +
                        "walked by the afternoon. To know which, the app reads today's step count from Health Connect.",
                    fontSize = 17.sp, color = Palette.Ink,
                )
                Text(
                    "Only today's total is read. It's kept on this phone to draw the widget and is never sent anywhere: " +
                        "the app has no account, no server and no internet access.",
                    fontSize = 17.sp, color = Palette.Ink,
                )
                Text(
                    "You can turn this off at any time in Health Connect. Boeddha then simply skips the step moods.",
                    fontSize = 17.sp, color = Palette.Soft,
                )
            }
        }
    }
}
