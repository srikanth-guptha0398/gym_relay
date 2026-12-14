package app.gymrelay.shared.routine

/**
 * A plain personal checklist for the shop. It is private to the member, lives on their device, starts empty, and gives no
 * food advice: no items, quantities or diets are suggested by the app (ADR-012).
 */
enum class ShopSection {
    PRODUCE,
    DAIRY_AND_EGGS,
    PROTEIN,
    GRAINS_AND_BAKERY,
    PANTRY,
    FROZEN,
    HOUSEHOLD,
    OTHER,
}

/** How often the member usually buys an item, so a whole group can be picked for a trip in one tap. */
enum class Cadence {
    WEEKLY,
    MONTHLY,
    OCCASIONAL,
}

/** Where an item stands on the current trip. One state, so "in the basket but not on the list" cannot exist. */
enum class TripState {
    /** Not needed on this trip. */
    NOT_NEEDED,

    /** Needed, still to buy. */
    TO_BUY,

    /** In the basket. */
    IN_BASKET,
}

const val MAX_ITEM_NAME_LENGTH = 60
const val MAX_ITEM_QUANTITY_LENGTH = 40
const val MAX_ITEM_NOTE_LENGTH = 120

data class ShoppingItem(
    val id: String,
    val name: String,
    val quantity: String,
    val section: ShopSection,
    val cadence: Cadence,
    val note: String?,
    /** An extra for a single trip: removed when the trip is finished. Other items are remembered between trips. */
    val oneOff: Boolean,
    val state: TripState,
) {
    val onTrip: Boolean get() = state != TripState.NOT_NEEDED
}

enum class ItemProblem {
    BLANK_NAME,
    NAME_TOO_LONG,
    QUANTITY_TOO_LONG,
    NOTE_TOO_LONG,
}

fun ShoppingItem.problems(): List<ItemProblem> =
    buildList {
        if (name.isBlank()) add(ItemProblem.BLANK_NAME)
        if (name.trim().length > MAX_ITEM_NAME_LENGTH) add(ItemProblem.NAME_TOO_LONG)
        if (quantity.trim().length > MAX_ITEM_QUANTITY_LENGTH) add(ItemProblem.QUANTITY_TOO_LONG)
        if ((note?.trim()?.length ?: 0) > MAX_ITEM_NOTE_LENGTH) add(ItemProblem.NOTE_TOO_LONG)
    }

/** Whether a remembered (not one-off) item with this name already exists, ignoring case and surrounding spaces. */
fun List<ShoppingItem>.hasRegularItemNamed(name: String): Boolean {
    val wanted = name.trim().lowercase()
    return any { !it.oneOff && it.name.trim().lowercase() == wanted }
}

private val tripOrder = compareBy<ShoppingItem>({ it.state == TripState.IN_BASKET }, { it.section.ordinal }, { it.name.lowercase() }, { it.id })

/** The list used in the shop: what is still to buy first, then what is in the basket; by section and name inside each. */
fun List<ShoppingItem>.tripList(): List<ShoppingItem> = filter { it.onTrip }.sortedWith(tripOrder)

/** The picking screen: every item grouped into sections in shop order, items by name inside each section. */
fun List<ShoppingItem>.bySection(): List<Pair<ShopSection, List<ShoppingItem>>> =
    groupBy { it.section }
        .toList()
        .sortedBy { it.first.ordinal }
        .map { (section, items) -> section to items.sortedWith(compareBy({ it.name.lowercase() }, { it.id })) }

private fun List<ShoppingItem>.update(
    id: String,
    change: (ShoppingItem) -> ShoppingItem,
): List<ShoppingItem> = map { if (it.id == id) change(it) else it }

/** Adds an item to this trip, or takes it off again (also when it was already in the basket). */
fun List<ShoppingItem>.toggleOnTrip(id: String): List<ShoppingItem> =
    update(id) { it.copy(state = if (it.onTrip) TripState.NOT_NEEDED else TripState.TO_BUY) }

/** Moves an item on the trip into the basket, or back out of it. An item that is not on the trip is left alone. */
fun List<ShoppingItem>.toggleInBasket(id: String): List<ShoppingItem> =
    update(id) {
        when (it.state) {
            TripState.TO_BUY -> it.copy(state = TripState.IN_BASKET)
            TripState.IN_BASKET -> it.copy(state = TripState.TO_BUY)
            TripState.NOT_NEEDED -> it
        }
    }

/**
 * Puts every remembered item of [cadence] on the trip ([selected] = true), or takes them off ([selected] = false).
 * Items already in the basket keep their state when selected; one-off extras are never touched.
 */
fun List<ShoppingItem>.selectCadence(
    cadence: Cadence,
    selected: Boolean,
): List<ShoppingItem> =
    map { item ->
        when {
            item.oneOff || item.cadence != cadence -> item
            selected && item.state == TripState.NOT_NEEDED -> item.copy(state = TripState.TO_BUY)
            !selected -> item.copy(state = TripState.NOT_NEEDED)
            else -> item
        }
    }

data class TripResult(
    val items: List<ShoppingItem>,
    val bought: Int,
    val notBought: Int,
)

/**
 * Ends the trip: one-off extras are removed, every remembered item goes back to "not needed", and the result says how
 * many of the items on the trip were in the basket and how many were left.
 */
fun List<ShoppingItem>.finishTrip(): TripResult {
    val onTrip = filter { it.onTrip }
    return TripResult(
        items = filterNot { it.oneOff }.map { it.copy(state = TripState.NOT_NEEDED) },
        bought = onTrip.count { it.state == TripState.IN_BASKET },
        notBought = onTrip.count { it.state == TripState.TO_BUY },
    )
}
