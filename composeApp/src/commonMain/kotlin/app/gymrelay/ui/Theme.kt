package app.gymrelay.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import app.gymrelay.shared.branding.BrandColor
import app.gymrelay.shared.branding.HexColor

/** `#RRGGBB` to a Compose colour. Anything unreadable gives the app's own colour. */
fun parseColor(hex: String): Color {
    val parsed = HexColor.parse(hex) ?: HexColor.parse(BrandColor.DEFAULT) ?: return Color(0xFF4FD1C5)
    return Color(red = parsed.red / 255f, green = parsed.green / 255f, blue = parsed.blue / 255f)
}

private val Background = Color(0xFF0B0F14)
private val Surface = Color(0xFF121820)
private val SurfaceHigh = Color(0xFF19212B)
private val TextPrimary = Color(0xFFF1F5F9)
private val TextMuted = Color(0xFFB6C2CF)
private val Danger = Color(0xFFF87171)

/**
 * The app in the gym's colours. A gym colour that would make text hard to read is replaced by the app's own, so the screens
 * stay legible whatever a gym chooses (the dashboard refuses such colours too; this is the second line of defence).
 */
@Composable
fun GymRelayTheme(
    brandHex: String?,
    content: @Composable () -> Unit,
) {
    val safe = BrandColor.safe(brandHex ?: BrandColor.DEFAULT)
    val label = BrandColor.check(safe)?.labelColor ?: BrandColor.APP_BACKGROUND
    val colors =
        darkColorScheme(
            primary = parseColor(safe),
            onPrimary = parseColor(label),
            background = Background,
            onBackground = TextPrimary,
            surface = Surface,
            onSurface = TextPrimary,
            surfaceVariant = SurfaceHigh,
            onSurfaceVariant = TextMuted,
            error = Danger,
            onError = Background,
            outline = Color(0xFF3B4A5C),
        )
    MaterialTheme(colorScheme = colors, content = content)
}
