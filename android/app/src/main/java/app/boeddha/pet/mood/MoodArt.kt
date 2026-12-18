package app.boeddha.pet.mood

import androidx.annotation.DrawableRes
import androidx.compose.ui.graphics.Color
import app.boeddha.pet.R

/** The drawing and background colour for each mood, shared by the widget and the app. */
@get:DrawableRes
val Mood.drawable: Int
    get() = when (this) {
        Mood.SLEEPY -> R.drawable.boeddha_sleepy
        Mood.LOVED -> R.drawable.boeddha_loved
        Mood.HAPPY -> R.drawable.boeddha_happy
        Mood.BORED -> R.drawable.boeddha_bored
        Mood.RESTLESS -> R.drawable.boeddha_restless
        Mood.CONTENT -> R.drawable.boeddha_content
    }

val Mood.sky: Color
    get() = when (this) {
        Mood.SLEEPY -> Color(0xFF2B2A63)
        Mood.LOVED -> Color(0xFFFFD6E4)
        Mood.HAPPY, Mood.CONTENT -> Color(0xFFBFE9FF)
        Mood.BORED -> Color(0xFFD9D3E8)
        Mood.RESTLESS -> Color(0xFFC6D8E6)
    }

object Palette {
    val Ink = Color(0xFF1B1530)
    val Soft = Color(0xFF5B5470)
    val Card = Color(0xFFFFFAF0)
    val Pink = Color(0xFFFF4F8B)
    val Track = Color(0xFFE8DFD0)
    val Grass = Color(0xFF8FD07F)
    val NightSky = Color(0xFF2B2A63)
    val NightGrass = Color(0xFF35594A)
}
