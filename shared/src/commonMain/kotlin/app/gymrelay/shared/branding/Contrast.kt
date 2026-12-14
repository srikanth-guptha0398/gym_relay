package app.gymrelay.shared.branding

import kotlin.math.pow

/** An opaque sRGB colour, 8 bits per channel. */
class HexColor private constructor(
    val red: Int,
    val green: Int,
    val blue: Int,
) {
    /** Always upper-case and with a leading `#`, so two spellings of one colour compare equal as text. */
    val canonical: String
        get() = "#" + listOf(red, green, blue).joinToString("") { it.toString(16).padStart(2, '0') }.uppercase()

    override fun equals(other: Any?): Boolean = other is HexColor && other.canonical == canonical

    override fun hashCode(): Int = canonical.hashCode()

    override fun toString(): String = canonical

    companion object {
        /** Accepts `#RRGGBB` or `RRGGBB` in any case. Returns null for anything else (short forms, alpha, names). */
        fun parse(text: String): HexColor? {
            val digits = text.trim().removePrefix("#")
            if (digits.length != 6 || !digits.all { it in '0'..'9' || it in 'a'..'f' || it in 'A'..'F' }) return null
            return HexColor(
                red = digits.substring(0, 2).toInt(16),
                green = digits.substring(2, 4).toInt(16),
                blue = digits.substring(4, 6).toInt(16),
            )
        }
    }
}

/** WCAG 2.x contrast maths, used to reject gym brand colours that would make text unreadable. */
object Contrast {
    /** WCAG AA for normal-size text. */
    const val AA_NORMAL_TEXT = 4.5

    /** WCAG AA for large text and for interface components such as buttons and icons. */
    const val AA_LARGE_OR_COMPONENT = 3.0

    /** Contrast ratio between two colours, from 1.0 (identical) to 21.0 (black on white). Order does not matter. */
    fun ratio(
        first: HexColor,
        second: HexColor,
    ): Double {
        val a = luminance(first)
        val b = luminance(second)
        val lighter = maxOf(a, b)
        val darker = minOf(a, b)
        return (lighter + 0.05) / (darker + 0.05)
    }

    fun meets(
        foreground: HexColor,
        background: HexColor,
        minimum: Double = AA_NORMAL_TEXT,
    ): Boolean = ratio(foreground, background) >= minimum

    /** Relative luminance as defined by WCAG: linearise each sRGB channel, then weight. */
    private fun luminance(color: HexColor): Double =
        0.2126 * linear(color.red) + 0.7152 * linear(color.green) + 0.0722 * linear(color.blue)

    private fun linear(channel: Int): Double {
        val c = channel / 255.0
        return if (c <= 0.04045) c / 12.92 else ((c + 0.055) / 1.055).pow(2.4)
    }
}
