package app.gymrelay.shared.routine

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

private fun item(
    id: String,
    name: String = id,
    section: ShopSection = ShopSection.OTHER,
    cadence: Cadence = Cadence.WEEKLY,
    oneOff: Boolean = false,
    state: TripState = TripState.NOT_NEEDED,
    quantity: String = "",
    note: String? = null,
) = ShoppingItem(id, name, quantity, section, cadence, note, oneOff, state)

class ShoppingTest {
    private fun states(items: List<ShoppingItem>) = items.associate { it.id to it.state }

    @Test
    fun toggleOnTripAddsAndRemoves() {
        val start = listOf(item("a"), item("b"))
        val added = start.toggleOnTrip("a")
        assertEquals(TripState.TO_BUY, states(added)["a"])
        assertEquals(TripState.NOT_NEEDED, states(added)["b"])
        assertEquals(TripState.NOT_NEEDED, states(added.toggleOnTrip("a"))["a"])
    }

    @Test
    fun takingAnItemInTheBasketOffTheTripClearsItCompletely() {
        val list = listOf(item("a", state = TripState.IN_BASKET))
        assertEquals(TripState.NOT_NEEDED, list.toggleOnTrip("a").single().state)
    }

    @Test
    fun basketToggleOnlyWorksForItemsOnTheTrip() {
        val list = listOf(item("a", state = TripState.TO_BUY), item("b", state = TripState.NOT_NEEDED))
        val result = list.toggleInBasket("a").toggleInBasket("b")
        assertEquals(TripState.IN_BASKET, states(result)["a"])
        assertEquals(TripState.NOT_NEEDED, states(result)["b"], "an item that is not needed cannot be put in the basket")
        assertEquals(TripState.TO_BUY, states(result.toggleInBasket("a"))["a"])
    }

    @Test
    fun unknownIdChangesNothing() {
        val list = listOf(item("a"))
        assertEquals(list, list.toggleOnTrip("zzz"))
        assertEquals(list, list.toggleInBasket("zzz"))
    }

    @Test
    fun selectingACadenceAddsOnlyThatGroupAndLeavesOneOffsAlone() {
        val list =
            listOf(
                item("w1", cadence = Cadence.WEEKLY),
                item("w2", cadence = Cadence.WEEKLY, state = TripState.IN_BASKET),
                item("m1", cadence = Cadence.MONTHLY),
                item("x", cadence = Cadence.WEEKLY, oneOff = true),
            )
        val picked = states(list.selectCadence(Cadence.WEEKLY, selected = true))
        assertEquals(TripState.TO_BUY, picked["w1"])
        assertEquals(TripState.IN_BASKET, picked["w2"], "an item already in the basket keeps its state")
        assertEquals(TripState.NOT_NEEDED, picked["m1"])
        assertEquals(TripState.NOT_NEEDED, picked["x"])
    }

    @Test
    fun deselectingACadenceTakesItsItemsOffTheTrip() {
        val list =
            listOf(
                item("w1", state = TripState.TO_BUY),
                item("w2", state = TripState.IN_BASKET),
                item("m1", cadence = Cadence.MONTHLY, state = TripState.TO_BUY),
            )
        val result = states(list.selectCadence(Cadence.WEEKLY, selected = false))
        assertEquals(TripState.NOT_NEEDED, result["w1"])
        assertEquals(TripState.NOT_NEEDED, result["w2"])
        assertEquals(TripState.TO_BUY, result["m1"])
    }

    @Test
    fun finishingTheTripRemovesExtrasResetsTheRestAndCounts() {
        val list =
            listOf(
                item("bought", state = TripState.IN_BASKET),
                item("left", state = TripState.TO_BUY),
                item("idle"),
                item("extra-bought", oneOff = true, state = TripState.IN_BASKET),
                item("extra-left", oneOff = true, state = TripState.TO_BUY),
            )
        val result = list.finishTrip()
        assertEquals(listOf("bought", "left", "idle"), result.items.map { it.id })
        assertTrue(result.items.all { it.state == TripState.NOT_NEEDED })
        assertEquals(2, result.bought)
        assertEquals(2, result.notBought)
    }

    @Test
    fun finishingAnEmptyTripIsHarmless() {
        val result = listOf(item("a")).finishTrip()
        assertEquals(0, result.bought)
        assertEquals(0, result.notBought)
        assertEquals(1, result.items.size)
    }

    @Test
    fun tripListShowsOnlyTripItemsToBuyFirstThenBasketBySectionAndName() {
        val list =
            listOf(
                item("1", "Yogurt", ShopSection.DAIRY_AND_EGGS, state = TripState.TO_BUY),
                item("2", "apples", ShopSection.PRODUCE, state = TripState.IN_BASKET),
                item("3", "Bananas", ShopSection.PRODUCE, state = TripState.TO_BUY),
                item("4", "Oats", ShopSection.GRAINS_AND_BAKERY, state = TripState.NOT_NEEDED),
                item("5", "carrots", ShopSection.PRODUCE, state = TripState.TO_BUY),
            )
        assertEquals(listOf("Bananas", "carrots", "Yogurt", "apples"), list.tripList().map { it.name })
    }

    @Test
    fun bySectionFollowsShopOrderAndSortsNamesIgnoringCase() {
        val list =
            listOf(
                item("1", "Salt", ShopSection.PANTRY),
                item("2", "banana", ShopSection.PRODUCE),
                item("3", "Apple", ShopSection.PRODUCE),
            )
        val sections = list.bySection()
        assertEquals(listOf(ShopSection.PRODUCE, ShopSection.PANTRY), sections.map { it.first })
        assertEquals(listOf("Apple", "banana"), sections.first().second.map { it.name })
    }

    @Test
    fun duplicateNamesAreDetectedForRememberedItemsOnly() {
        val list = listOf(item("1", "Oats"), item("2", "Parcel tape", oneOff = true))
        assertTrue(list.hasRegularItemNamed("  oats "))
        assertFalse(list.hasRegularItemNamed("Rice"))
        assertFalse(list.hasRegularItemNamed("parcel tape"), "a one-off extra does not block a remembered item of the same name")
    }

    @Test
    fun problemsCoverNameQuantityAndNote() {
        assertTrue(item("a", "Oats").problems().isEmpty())
        assertEquals(listOf(ItemProblem.BLANK_NAME), item("a", "  ").problems())
        assertEquals(listOf(ItemProblem.NAME_TOO_LONG), item("a", "n".repeat(61)).problems())
        assertEquals(listOf(ItemProblem.QUANTITY_TOO_LONG), item("a", "x", quantity = "q".repeat(41)).problems())
        assertEquals(listOf(ItemProblem.NOTE_TOO_LONG), item("a", "x", note = "n".repeat(121)).problems())
    }
}
