package app.gymrelay.shared.branding

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

// The same cases as the dashboard's tests (platform/packages/contracts/test/contrast.test.ts): the two must agree.
class BrandColorTest {
    private fun check(hex: String) = assertNotNull(BrandColor.check(hex), hex)

    @Test
    fun acceptsTheDefaultTealAndAWarmAmber() {
        assertTrue(check("#4FD1C5").ok)
        assertTrue(check("#FFB020").ok)
    }

    @Test
    fun picksAReadableLabelColour() {
        assertEquals("#0B0F14", check("#4FD1C5").labelColor)
        assertEquals("#FFFFFF", check("#7C3AED").labelColor)
    }

    @Test
    fun refusesAColourThatVanishesOnTheDarkBackground() {
        assertFalse(check("#0B0F14").ok)
        assertFalse(check("#101820").ok)
    }

    @Test
    fun refusesAMidColourWhereNeitherLabelReachesFourPointFive() {
        val mid = check("#787878")
        assertFalse(mid.ok)
        assertTrue(mid.bestLabelContrast < 4.5)
    }

    @Test
    fun acceptsMidGreyEightyWhichADarkLabelCanStillCarry() {
        assertTrue(check("#808080").ok)
    }

    @Test
    fun returnsNullForAMalformedColour() {
        assertNull(BrandColor.check("nope"))
    }

    @Test
    fun safeFallsBackToTheAppsOwnColourForABadOne() {
        assertEquals("#FFB020", BrandColor.safe("#ffb020"))
        assertEquals(BrandColor.DEFAULT, BrandColor.safe("#101820"))
        assertEquals(BrandColor.DEFAULT, BrandColor.safe("garbage"))
    }
}
