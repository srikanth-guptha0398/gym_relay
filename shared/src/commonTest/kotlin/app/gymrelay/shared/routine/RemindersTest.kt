package app.gymrelay.shared.routine

import app.gymrelay.shared.time.LocalMoment
import app.gymrelay.shared.time.TimeOfDay
import app.gymrelay.shared.time.Weekday
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

private const val MON = 20773L // 2026-11-16
private const val TUE = MON + 1
private const val WED = MON + 2
private const val THU = MON + 3
private const val SUN = MON + 6
private const val NEXT_MON = MON + 7

internal fun reminder(
    id: String = "r1",
    times: List<TimeOfDay> = listOf(TimeOfDay(8, 0)),
    repeat: Repeat = Repeat.Daily,
    start: Long = MON,
    end: Long? = null,
    alert: AlertStyle = AlertStyle.NOTIFICATION,
    enabled: Boolean = true,
    title: String = "Drink water",
    category: ReminderCategory = ReminderCategory.HYDRATION,
    note: String? = null,
) = Reminder(id, title, note, category, times, repeat, start, end, alert, enabled)

private fun at(
    day: Long,
    h: Int,
    m: Int,
) = LocalMoment(day, TimeOfDay(h, m))

class RemindersTest {
    @Test
    fun dailyRespectsStartAndInclusiveEnd() {
        val r = reminder(start = MON, end = WED)
        assertEquals(listOf(false, true, true, true, false), listOf(MON - 1, MON, TUE, WED, THU).map { r.occursOn(it) })
    }

    @Test
    fun weekdaysOnlyOnChosenDays() {
        val r = reminder(repeat = Repeat.OnWeekdays(setOf(Weekday.MONDAY, Weekday.WEDNESDAY)))
        assertEquals(listOf(true, false, true, false, false, false, false, true), (MON..NEXT_MON).map { r.occursOn(it) })
    }

    @Test
    fun everyNDaysCountsFromTheStartDay() {
        val r = reminder(repeat = Repeat.EveryNDays(3))
        assertEquals(listOf(false, true, false, false, true, false, false, true), (MON - 1..MON + 6).map { r.occursOn(it) })
    }

    @Test
    fun onceOnlyOnTheStartDay() {
        val r = reminder(repeat = Repeat.Once, start = TUE)
        assertEquals(listOf(false, true, false), listOf(MON, TUE, WED).map { r.occursOn(it) })
    }

    @Test
    fun nextDayOnOrAfterFollowsEachRule() {
        data class Case(val name: String, val r: Reminder, val from: Long, val expected: Long?)
        val weekdays = reminder(repeat = Repeat.OnWeekdays(setOf(Weekday.MONDAY, Weekday.WEDNESDAY)))
        val cases =
            listOf(
                Case("daily before start", reminder(start = MON), MON - 10, MON),
                Case("daily inside", reminder(start = MON), TUE, TUE),
                Case("daily after end", reminder(start = MON, end = WED), THU, null),
                Case("every 3 days, on a hit", reminder(repeat = Repeat.EveryNDays(3)), MON + 3, MON + 3),
                Case("every 3 days, between hits", reminder(repeat = Repeat.EveryNDays(3)), MON + 4, MON + 6),
                Case("every 500 days", reminder(repeat = Repeat.EveryNDays(500)), MON + 1, MON + 500),
                Case("every N days but ends first", reminder(repeat = Repeat.EveryNDays(3), end = MON + 4), MON + 4, null),
                Case("weekdays from Tuesday", weekdays, TUE, WED),
                Case("weekdays from Thursday", weekdays, THU, NEXT_MON),
                Case("weekdays cut off by end date", weekdays.copy(endDay = TUE), TUE, null),
                Case("weekdays none chosen", reminder(repeat = Repeat.OnWeekdays(emptySet())), MON, null),
                Case("once, before it", reminder(repeat = Repeat.Once, start = WED), MON, WED),
                Case("once, on it", reminder(repeat = Repeat.Once, start = WED), WED, WED),
                Case("once, after it", reminder(repeat = Repeat.Once, start = WED), THU, null),
            )
        cases.forEach { assertEquals(it.expected, it.r.nextDayOnOrAfter(it.from), it.name) }
    }

    @Test
    fun occurrencesAreSortedStableAndSkipDisabledAndDuplicates() {
        val a = reminder(id = "a", times = listOf(TimeOfDay(9, 0), TimeOfDay(9, 0), TimeOfDay(7, 30)))
        val b = reminder(id = "b", times = listOf(TimeOfDay(9, 0)))
        val off = reminder(id = "c", times = listOf(TimeOfDay(6, 0)), enabled = false)
        val result = occurrencesOn(listOf(b, off, a), MON)
        assertEquals(
            listOf("a" to TimeOfDay(7, 30), "a" to TimeOfDay(9, 0), "b" to TimeOfDay(9, 0)),
            result.map { it.reminderId to it.time },
        )
    }

    @Test
    fun nextDueIsStrictlyAfterAndRollsToTomorrow() {
        val r = reminder(times = listOf(TimeOfDay(8, 0), TimeOfDay(20, 30)))
        fun next(m: LocalMoment) = nextDue(listOf(r), AlertStyle.NOTIFICATION, m)?.map { it.epochDay to it.time }
        assertEquals(listOf(MON to TimeOfDay(8, 0)), next(at(MON, 7, 59)))
        assertEquals(listOf(MON to TimeOfDay(20, 30)), next(at(MON, 8, 0)))
        assertEquals(listOf(TUE to TimeOfDay(8, 0)), next(at(MON, 20, 30)))
        assertEquals(listOf(TUE to TimeOfDay(8, 0)), next(at(MON, 23, 59)))
    }

    @Test
    fun nextDueOnlyConsidersTheRequestedStyle() {
        val note = reminder(id = "n", times = listOf(TimeOfDay(9, 0)), alert = AlertStyle.NOTIFICATION)
        val alarm = reminder(id = "a", times = listOf(TimeOfDay(8, 0)), alert = AlertStyle.ALARM)
        assertEquals(listOf("n"), nextDue(listOf(note, alarm), AlertStyle.NOTIFICATION, at(MON, 0, 0))?.map { it.reminderId })
        assertEquals(listOf("a"), nextDue(listOf(note, alarm), AlertStyle.ALARM, at(MON, 0, 0))?.map { it.reminderId })
    }

    @Test
    fun nextDueReturnsEveryReminderAtTheSameMoment() {
        val one = reminder(id = "b", times = listOf(TimeOfDay(8, 0)))
        val two = reminder(id = "a", times = listOf(TimeOfDay(8, 0)))
        val later = reminder(id = "c", times = listOf(TimeOfDay(9, 0)))
        assertEquals(listOf("a", "b"), nextDue(listOf(one, later, two), AlertStyle.NOTIFICATION, at(MON, 0, 0))?.map { it.reminderId })
    }

    @Test
    fun nextDueSkipsDisabledAndFinishedReminders() {
        assertNull(nextDue(listOf(reminder(enabled = false)), AlertStyle.NOTIFICATION, at(MON, 0, 0)))
        assertNull(nextDue(listOf(reminder(repeat = Repeat.Once, start = MON)), AlertStyle.NOTIFICATION, at(MON, 8, 0)))
        assertNull(nextDue(listOf(reminder(end = MON)), AlertStyle.NOTIFICATION, at(MON, 8, 0)))
        assertNull(nextDue(emptyList(), AlertStyle.ALARM, at(MON, 0, 0)))
        assertNull(nextDue(listOf(reminder(times = emptyList())), AlertStyle.NOTIFICATION, at(MON, 0, 0)))
    }

    @Test
    fun nextDueFindsReminderThatRepeatsLessOftenThanAYear() {
        val rare = reminder(repeat = Repeat.EveryNDays(500), start = MON)
        val due = nextDue(listOf(rare), AlertStyle.NOTIFICATION, at(MON, 8, 0))
        assertEquals(MON + 500, due?.single()?.epochDay)
    }

    @Test
    fun nextDueAcrossAWeekBoundary() {
        val r = reminder(repeat = Repeat.OnWeekdays(setOf(Weekday.MONDAY)), times = listOf(TimeOfDay(7, 0)))
        assertEquals(NEXT_MON, nextDue(listOf(r), AlertStyle.NOTIFICATION, at(SUN, 12, 0))?.single()?.epochDay)
        assertEquals(NEXT_MON, nextDue(listOf(r), AlertStyle.NOTIFICATION, at(MON, 7, 0))?.single()?.epochDay)
    }

    @Test
    fun snoozeAddsTenMinutesAcrossMidnight() {
        assertEquals(at(MON, 8, 10), snoozeUntil(at(MON, 8, 0)))
        assertEquals(at(TUE, 0, 5), snoozeUntil(at(MON, 23, 55)))
    }

    @Test
    fun validReminderHasNoProblems() {
        assertTrue(reminder().problems().isEmpty())
        assertTrue(reminder(repeat = Repeat.EveryNDays(2), end = MON + 30, note = "x".repeat(200)).problems().isEmpty())
    }

    @Test
    fun problemsAreAllReportedTogether() {
        val bad =
            reminder(
                title = "   ",
                times = emptyList(),
                repeat = Repeat.OnWeekdays(emptySet()),
                start = TUE,
                end = MON,
            )
        assertEquals(
            setOf(ReminderProblem.BLANK_TITLE, ReminderProblem.NO_TIMES, ReminderProblem.NO_WEEKDAYS, ReminderProblem.ENDS_BEFORE_START),
            bad.problems().toSet(),
        )
    }

    @Test
    fun eachLimitIsEnforced() {
        assertEquals(listOf(ReminderProblem.TITLE_TOO_LONG), reminder(title = "t".repeat(61)).problems())
        assertEquals(listOf(ReminderProblem.NOTE_TOO_LONG), reminder(note = "n".repeat(201)).problems())
        assertEquals(listOf(ReminderProblem.DUPLICATE_TIMES), reminder(times = listOf(TimeOfDay(8, 0), TimeOfDay(8, 0))).problems())
        assertEquals(listOf(ReminderProblem.INTERVAL_TOO_SMALL), reminder(repeat = Repeat.EveryNDays(1)).problems())
        assertEquals(listOf(ReminderProblem.INTERVAL_TOO_SMALL), reminder(repeat = Repeat.EveryNDays(0)).problems())
        val tooMany = (0..24).map { TimeOfDay(it % 24, if (it == 24) 30 else 0) } // 25 distinct times
        assertEquals(listOf(ReminderProblem.TOO_MANY_TIMES), reminder(times = tooMany).problems())
        val exactlyTheLimit = (0 until 24).map { TimeOfDay(it, 0) }
        assertTrue(reminder(times = exactlyTheLimit).problems().isEmpty(), "24 times a day is allowed")
    }

    @Test
    fun suggestionsAreNeutralHabits() {
        val text = reminderSuggestions.joinToString(" ") { it.second.lowercase() }
        listOf("supplement", "vitamin", "medicine", "creatine", "protein", "diet", "calorie").forEach {
            assertTrue(it !in text, "suggestions must not give health or diet advice: found '$it'")
        }
    }
}
