package com.ginqo.opsstaffing.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import com.ginqo.opsstaffing.widget.WidgetStyle

/** The widgets' colours, for the app. */
object Brand {
    val navyTop = Color(0xFF16396A)
    val navyBottom = Color(0xFF0A1C38)
    /** The whole screen: the same diagonal navy gradient as the widget card. */
    val background = Brush.linearGradient(listOf(navyTop, navyBottom), start = Offset.Zero, end = Offset.Infinite)
    /** Cards: a light veil over the navy, with a faint edge. */
    val card = Color(0x14FFFFFF)
    val cardBorder = Color(0x24FFFFFF)
    val heroCard = Brush.linearGradient(listOf(Color(0xFF1D4A86), Color(0xFF0E2A52)), start = Offset.Zero, end = Offset.Infinite)
    val navBar = Color(0xFF0B1F3D)
    val textPrimary = Color.White
    val textSecondary = Color(0xFFB4C2D9)
    val divider = Color(0x33FFFFFF)
    val pillSelected = Color(0xFF8EC5FF)
    val onPillSelected = Color(0xFF0B1E3A)
    val pillUnselected = Color(0x24FFFFFF)
    val onPillUnselected = Color(0xFFC9D3E3)
    val error = Color(0xFFFF9C8F)

    /** KPI [index]'s colour, the same as on the widget. */
    fun accent(index: Int) = Color(WidgetStyle.accent(index))
}

private val colors = darkColorScheme(
    primary = Brand.pillSelected,
    onPrimary = Brand.onPillSelected,
    primaryContainer = Color(0xFF1F4A80),
    onPrimaryContainer = Color.White,
    secondary = Brand.pillSelected,
    onSecondary = Brand.onPillSelected,
    secondaryContainer = Color(0xFF2A5288),
    onSecondaryContainer = Color.White,
    tertiary = Color(0xFF4FD1B5),
    onTertiary = Color(0xFF00382D),
    background = Brand.navyBottom,
    onBackground = Brand.textPrimary,
    surface = Color(0xFF0E2747),
    onSurface = Brand.textPrimary,
    surfaceVariant = Color(0xFF1B3A66),
    onSurfaceVariant = Brand.textSecondary,
    surfaceContainerLowest = Color(0xFF0A1C38),
    surfaceContainerLow = Color(0xFF0E2747),
    surfaceContainer = Color(0xFF132E54),
    surfaceContainerHigh = Color(0xFF17345D),
    surfaceContainerHighest = Color(0xFF1B3A66),
    outline = Color(0xFF6A81A8),
    outlineVariant = Color(0xFF2C4A75),
    error = Brand.error,
    onError = Color(0xFF3A0B05),
    inverseSurface = Color(0xFFE3ECF8),
    inverseOnSurface = Brand.onPillSelected,
    inversePrimary = Color(0xFF1F5FA8),
)

@Composable
fun OpsTheme(content: @Composable () -> Unit) = MaterialTheme(colorScheme = colors, content = content)
