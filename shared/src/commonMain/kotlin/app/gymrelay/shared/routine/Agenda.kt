package app.gymrelay.shared.routine

import app.gymrelay.shared.time.TimeOfDay

/** What a person said about one occurrence of a reminder. */
enum class Answer {
    DONE,
    SKIPPED,
}

/**
 * An answer as it was stored. The [title] is a snapshot taken at the moment of answering, so the history of a day stays
 * true even if the reminder is renamed, rescheduled or deleted afterwards.
 */
data class ReminderAnswer(
    val reminderId: String,
    val title: String,
    val epochDay: Long,
    val time: TimeOfDay,
    val answer: Answer,
)

/**
 * One line of a day's reminder list, for Today and for a day on the calendar. [scheduled] is false for an answered
 * occurrence that the reminder's current settings no longer produce (it was edited, disabled or deleted since).
 */
data class AgendaItem(
    val reminderId: String,
    val title: String,
    val category: ReminderCategory?,
    val time: TimeOfDay,
    val answer: Answer?,
    val scheduled: Boolean,
)

/**
 * The reminders of [day] with the answers given so far, earliest first. Every due occurrence appears, answered or not.
 * Every answer appears too, even when its reminder no longer produces that occurrence, so nothing a person ticked ever
 * disappears from the day.
 */
fun agendaFor(
    day: Long,
    reminders: List<Reminder>,
    answers: List<ReminderAnswer>,
): List<AgendaItem> {
    val byId = reminders.associateBy { it.id }
    val todaysAnswers = answers.filter { it.epochDay == day }.associateBy { it.reminderId to it.time }

    val due =
        occurrencesOn(reminders, day).map { occurrence ->
            val reminder = byId.getValue(occurrence.reminderId)
            AgendaItem(
                reminderId = reminder.id,
                title = reminder.title,
                category = reminder.category,
                time = occurrence.time,
                answer = todaysAnswers[occurrence.reminderId to occurrence.time]?.answer,
                scheduled = true,
            )
        }
    val dueKeys = due.map { it.reminderId to it.time }.toSet()

    val orphaned =
        todaysAnswers
            .filterKeys { it !in dueKeys }
            .values
            .map { stored ->
                AgendaItem(
                    reminderId = stored.reminderId,
                    title = stored.title,
                    category = byId[stored.reminderId]?.category,
                    time = stored.time,
                    answer = stored.answer,
                    scheduled = false,
                )
            }

    return (due + orphaned).sortedWith(compareBy({ it.time }, { it.title.lowercase() }, { it.reminderId }))
}
