package app.gymrelay.shared.branding

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ContrastTest {
    private fun color(hex: String): HexColor = assertNotNull(HexColor.parse(hex), "expected $hex to parse")

    private fun assertRatio(
        expected: Double,
        first: String,
        second: String,
    ) {
        val actual = Contrast.ratio(color(first), color(second))
        assertTrue(kotlin.math.abs(actual - expected) < 0.01, "ratio of $first and $second was $actual, expected about $expected")
    }

    @Test
    fun blackOnWhiteIsTheMaximumRatio() = assertRatio(21.0, "#000000", "#FFFFFF")

    @Test
    fun aColourAgainstItselfIsOne() = assertRatio(1.0, "#3366CC", "#3366CC")

    @Test
    fun orderDoesNotMatter() {
        val a = Contrast.ratio(color("#123456"), color("#F0F0F0"))
        val b = Contrast.ratio(color("#F0F0F0"), color("#123456"))
        assertEquals(a, b)
    }

    // Well-known reference points: #767676 is the lightest grey that passes AA on white, #777777 just fails.
    @Test
    fun greyAtTheAaBoundaryOnWhite() {
        assertRatio(4.54, "#767676", "#FFFFFF")
        assertRatio(4.48, "#777777", "#FFFFFF")
        assertTrue(Contrast.meets(color("#767676"), color("#FFFFFF")))
        assertFalse(Contrast.meets(color("#777777"), color("#FFFFFF")))
    }

    @Test
    fun largeTextAndComponentsUseTheLowerThreshold() {
        val mid = color("#949494") // about 3.03:1 on white
        assertFalse(Contrast.meets(mid, color("#FFFFFF")))
        assertTrue(Contrast.meets(mid, color("#FFFFFF"), Contrast.AA_LARGE_OR_COMPONENT))
    }

    @Test
    fun parsesBothSpellingsAndAnyCase() {
        assertEquals("#1A2B3C", color("#1a2b3c").canonical)
        assertEquals("#1A2B3C", color("1A2B3C").canonical)
        assertEquals(color("#1a2b3c"), color("  #1A2B3C "))
    }

    @Test
    fun rejectsAnythingThatIsNotSixHexDigits() {
        listOf("", "#", "#fff", "#12345", "#1234567", "#GG0000", "red", "#12345678", "0x112233", "#11 22 33")
            .forEach { assertNull(HexColor.parse(it), "'$it' must not parse") }
    }
}
