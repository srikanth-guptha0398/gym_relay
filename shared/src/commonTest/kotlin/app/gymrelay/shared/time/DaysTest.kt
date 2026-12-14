package app.gymrelay.shared.time

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

class DaysTest {
    // Hand-checked against a calendar: epoch day 0 is Thursday 1970-01-01; 20773 is Monday 2026-11-16.
    @Test
    fun weekdayOfKnownDates() {
        val cases =
            mapOf(
                0L to Weekday.THURSDAY,
                1L to Weekday.FRIDAY,
                -1L to Weekday.WEDNESDAY, // 1969-12-31
                -7L to Weekday.THURSDAY,
                19782L to Weekday.THURSDAY, // 2024-02-29, a leap day
                20773L to Weekday.MONDAY,
                20779L to Weekday.SUNDAY,
                20780L to Weekday.MONDAY,
            )
        cases.forEach { (day, expected) -> assertEquals(expected, weekdayOf(day), "epoch day $day") }
    }

    @Test
    fun timeOfDayRejectsImpossibleTimes() {
        listOf(24 to 0, 0 to 60, -1 to 0, 12 to -1, 99 to 99).forEach { (h, m) ->
            assertFailsWith<IllegalArgumentException>("$h:$m") { TimeOfDay(h, m) }
        }
        assertFailsWith<IllegalArgumentException> { TimeOfDay.ofMinutes(1440) }
        assertFailsWith<IllegalArgumentException> { TimeOfDay.ofMinutes(-1) }
    }

    @Test
    fun timeOfDayFormatsOrdersAndRoundTrips() {
        assertEquals("08:05", TimeOfDay(8, 5).format())
        assertEquals("00:00", TimeOfDay(0, 0).format())
        assertEquals("23:59", TimeOfDay(23, 59).format())
        assertTrue(TimeOfDay(9, 0) < TimeOfDay(9, 1))
        assertTrue(TimeOfDay(10, 0) > TimeOfDay(9, 59))
        (0 until MINUTES_PER_DAY step 37).forEach { assertEquals(it, TimeOfDay.ofMinutes(it).minutesSinceMidnight) }
    }

    @Test
    fun plusMinutesRollsOverMidnightBothWays() {
        val day = 20773L
        assertEquals(LocalMoment(day + 1, TimeOfDay(0, 5)), LocalMoment(day, TimeOfDay(23, 55)).plusMinutes(10))
        assertEquals(LocalMoment(day - 1, TimeOfDay(23, 55)), LocalMoment(day, TimeOfDay(0, 5)).plusMinutes(-10))
        assertEquals(LocalMoment(day, TimeOfDay(8, 10)), LocalMoment(day, TimeOfDay(8, 0)).plusMinutes(10))
        assertEquals(LocalMoment(day + 1, TimeOfDay(8, 0)), LocalMoment(day, TimeOfDay(8, 0)).plusMinutes(MINUTES_PER_DAY))
        assertEquals(LocalMoment(day - 2, TimeOfDay(8, 0)), LocalMoment(day, TimeOfDay(8, 0)).plusMinutes(-2 * MINUTES_PER_DAY))
        assertEquals(LocalMoment(day + 1, TimeOfDay(23, 59)), LocalMoment(day, TimeOfDay(0, 0)).plusMinutes(2 * MINUTES_PER_DAY - 1))
    }

    @Test
    fun momentsCompareByDayThenTime() {
        assertTrue(LocalMoment(5, TimeOfDay(23, 59)) < LocalMoment(6, TimeOfDay(0, 0)))
        assertTrue(LocalMoment(5, TimeOfDay(8, 0)) < LocalMoment(5, TimeOfDay(8, 1)))
        assertEquals(0, LocalMoment(5, TimeOfDay(8, 0)).compareTo(LocalMoment(5, TimeOfDay(8, 0))))
    }
}
