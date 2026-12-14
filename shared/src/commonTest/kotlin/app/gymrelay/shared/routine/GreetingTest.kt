package app.gymrelay.shared.routine

import app.gymrelay.shared.time.TimeOfDay
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue

class GreetingTest {
    @Test
    fun morningIsFiveToElevenFiftyNine() {
        val cases =
            listOf(
                TimeOfDay(0, 0) to false,
                TimeOfDay(4, 59) to false,
                TimeOfDay(5, 0) to true,
                TimeOfDay(8, 30) to true,
                TimeOfDay(11, 59) to true,
                TimeOfDay(12, 0) to false,
                TimeOfDay(23, 59) to false,
            )
        cases.forEach { (time, expected) -> assertEquals(expected, isMorning(time), time.format()) }
    }

    @Test
    fun theSameDayAlwaysGivesTheSameMessage() {
        assertEquals(morningGreeting("Asha", 20773), morningGreeting("Asha", 20773))
    }

    @Test
    fun consecutiveDaysGiveDifferentMessages() {
        (20000L..20100L).forEach { day ->
            assertNotEquals(morningGreeting(null, day).message, morningGreeting(null, day + 1).message, "day $day")
        }
    }

    @Test
    fun theMessagesVaryAndAreNeverBlank() {
        val messages = (20000L..20100L).map { morningGreeting(null, it).message }
        assertTrue(messages.toSet().size >= 10, "expected a good variety of messages")
        assertTrue(messages.all { it.isNotBlank() })
    }

    @Test
    fun worksForDaysBeforeTheEpoch() {
        assertFalse(morningGreeting(null, -1).message.isBlank())
        assertFalse(morningGreeting(null, Long.MIN_VALUE / 2).message.isBlank())
    }

    @Test
    fun usesTheNameWhenThereIsOne() {
        assertEquals("Good morning, Asha", morningGreeting("  Asha ", 1).salutation)
        assertEquals("Good morning", morningGreeting("", 1).salutation)
        assertEquals("Good morning", morningGreeting("   ", 1).salutation)
        assertEquals("Good morning", morningGreeting(null, 1).salutation)
    }
}
