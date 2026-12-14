package app.gymrelay.shared.routine

import app.gymrelay.shared.time.TimeOfDay
import kotlin.test.Test
import kotlin.test.assertEquals

private const val DAY = 20773L // 2026-11-16

private fun answer(
    id: String,
    title: String,
    h: Int,
    m: Int = 0,
    a: Answer = Answer.DONE,
    day: Long = DAY,
) = ReminderAnswer(id, title, day, TimeOfDay(h, m), a)

class AgendaTest {
    @Test
    fun listsDueOccurrencesWithTheirAnswers() {
        val water = reminder(id = "w", title = "Drink water", times = listOf(TimeOfDay(8, 0), TimeOfDay(14, 0)))
        val items = agendaFor(DAY, listOf(water), listOf(answer("w", "Drink water", 8)))
        assertEquals(
            listOf(Triple(TimeOfDay(8, 0), Answer.DONE, true), Triple(TimeOfDay(14, 0), null, true)),
            items.map { Triple(it.time, it.answer, it.scheduled) },
        )
    }

    @Test
    fun skippedIsAnAnswerToo() {
        val items = agendaFor(DAY, listOf(reminder(id = "w")), listOf(answer("w", "Drink water", 8, a = Answer.SKIPPED)))
        assertEquals(Answer.SKIPPED, items.single().answer)
    }

    @Test
    fun answersFromOtherDaysAreIgnored() {
        val items = agendaFor(DAY, listOf(reminder(id = "w")), listOf(answer("w", "Drink water", 8, day = DAY - 1)))
        assertEquals(null, items.single().answer)
    }

    @Test
    fun anAnswerSurvivesTheReminderBeingRescheduled() {
        // Ticked at 08:00, then the member moved the reminder to 09:00. The tick must still show, and 09:00 is due and open.
        val moved = reminder(id = "w", title = "Drink water", times = listOf(TimeOfDay(9, 0)))
        val items = agendaFor(DAY, listOf(moved), listOf(answer("w", "Drink water", 8)))
        assertEquals(
            listOf(
                Triple(TimeOfDay(8, 0), Answer.DONE, false),
                Triple(TimeOfDay(9, 0), null, true),
            ),
            items.map { Triple(it.time, it.answer, it.scheduled) },
        )
        assertEquals(ReminderCategory.HYDRATION, items.first().category)
    }

    @Test
    fun anAnswerSurvivesTheReminderBeingDeletedOrDisabled() {
        val deleted = agendaFor(DAY, emptyList(), listOf(answer("gone", "Old name", 7)))
        assertEquals(listOf("Old name"), deleted.map { it.title })
        assertEquals(null, deleted.single().category)
        assertEquals(false, deleted.single().scheduled)

        val disabled = reminder(id = "w", enabled = false)
        val items = agendaFor(DAY, listOf(disabled), listOf(answer("w", "Drink water", 8)))
        assertEquals(listOf(false), items.map { it.scheduled })
        assertEquals(Answer.DONE, items.single().answer)
    }

    @Test
    fun usesTheTitleAtTheTimeOfAnsweringForOrphans() {
        val renamed = reminder(id = "w", title = "New name", times = listOf(TimeOfDay(9, 0)))
        val items = agendaFor(DAY, listOf(renamed), listOf(answer("w", "Old name", 8)))
        assertEquals(listOf("Old name", "New name"), items.map { it.title })
    }

    @Test
    fun ordersByTimeThenTitle() {
        val a = reminder(id = "a", title = "Zebra", times = listOf(TimeOfDay(8, 0)))
        val b = reminder(id = "b", title = "apple", times = listOf(TimeOfDay(8, 0)))
        val c = reminder(id = "c", title = "Mid", times = listOf(TimeOfDay(7, 0)))
        assertEquals(listOf("Mid", "apple", "Zebra"), agendaFor(DAY, listOf(a, b, c), emptyList()).map { it.title })
    }

    @Test
    fun nothingDueAndNothingAnsweredIsEmpty() {
        assertEquals(emptyList(), agendaFor(DAY, listOf(reminder(start = DAY + 5)), emptyList()))
    }
}
