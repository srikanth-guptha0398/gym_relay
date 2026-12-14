package app.gymrelay.shared.routine

import app.gymrelay.shared.time.LocalMoment
import app.gymrelay.shared.time.TimeOfDay
import app.gymrelay.shared.time.Weekday
import app.gymrelay.shared.time.weekdayOf

/**
 * Personal reminders: small habits a member wants a nudge for (drink water, stretch, wind down). They belong to the
 * member and live only on their device. They are never sent to the gym, to staff or to a backup the gym can read, and
 * the app suggests no supplement, medicine or diet (ADR-012).
 */
enum class ReminderCategory {
    HYDRATION,
    MOVEMENT,
    RECOVERY,
    GENERAL,
}

/** How a reminder gets attention: an ordinary notification, or an alarm that keeps ringing until it is answered. */
enum class AlertStyle {
    NOTIFICATION,
    ALARM,
}

/** When a reminder comes round again. */
sealed interface Repeat {
    data object Daily : Repeat

    data class OnWeekdays(
        val days: Set<Weekday>,
    ) : Repeat

    /** Every [interval] days, counted from the reminder's start day. */
    data class EveryNDays(
        val interval: Int,
    ) : Repeat

    /** Once, on the start day. */
    data object Once : Repeat
}

const val MAX_REMINDER_TIMES_PER_DAY = 24
const val MAX_REMINDER_TITLE_LENGTH = 60
const val MAX_REMINDER_NOTE_LENGTH = 200
const val SNOOZE_MINUTES = 10

data class Reminder(
    val id: String,
    val title: String,
    val note: String?,
    val category: ReminderCategory,
    /** Times of day it fires on each day it occurs. */
    val times: List<TimeOfDay>,
    val repeat: Repeat,
    /** The first day. Also the anchor of [Repeat.EveryNDays] and the day of a [Repeat.Once] reminder. */
    val startDay: Long,
    /** The last day it may occur, or null for no end. */
    val endDay: Long?,
    val alert: AlertStyle,
    val enabled: Boolean,
) {
    /** Whether the reminder is due on [day]: within its dates and matching its repeat rule. */
    fun occursOn(day: Long): Boolean {
        if (day < startDay || (endDay != null && day > endDay)) return false
        return when (repeat) {
            Repeat.Daily -> true
            is Repeat.OnWeekdays -> weekdayOf(day) in repeat.days
            is Repeat.EveryNDays -> repeat.interval > 0 && (day - startDay) % repeat.interval == 0L
            Repeat.Once -> day == startDay
        }
    }

    /**
     * The first day on or after [day] on which the reminder occurs, or null if it never does again. Computed directly
     * from the rule, so a reminder that comes round every 500 days is found as easily as a daily one.
     */
    fun nextDayOnOrAfter(day: Long): Long? {
        val from = maxOf(day, startDay)
        if (endDay != null && from > endDay) return null
        val candidate: Long? =
            when (repeat) {
                Repeat.Daily -> from
                Repeat.Once -> startDay.takeIf { it >= day }
                is Repeat.EveryNDays -> {
                    val interval = repeat.interval.toLong()
                    if (interval <= 0) {
                        null
                    } else {
                        val steps = (from - startDay + interval - 1) / interval
                        startDay + steps * interval
                    }
                }
                is Repeat.OnWeekdays -> if (repeat.days.isEmpty()) null else (from..from + 6).firstOrNull { weekdayOf(it) in repeat.days }
            }
        return candidate?.takeIf { endDay == null || it <= endDay }
    }
}

/** One reminder at one time on one day. */
data class Occurrence(
    val reminderId: String,
    val epochDay: Long,
    val time: TimeOfDay,
)

/** Every occurrence of the enabled [reminders] on [day], earliest first (ties broken by reminder id, so the order is stable). */
fun occurrencesOn(
    reminders: List<Reminder>,
    day: Long,
): List<Occurrence> =
    reminders
        .filter { it.enabled && it.occursOn(day) }
        .flatMap { reminder -> reminder.times.distinct().map { Occurrence(reminder.id, day, it) } }
        .sortedWith(compareBy({ it.time }, { it.reminderId }))

/**
 * The next moment strictly after [after] at which an enabled reminder with the given alert style is due, with every
 * occurrence that falls on that exact moment; null when nothing is due again. The platform layer schedules one alarm
 * per style for this moment and calls this again when it fires, so edits, reboots and clock changes only need a
 * reschedule.
 */
fun nextDue(
    reminders: List<Reminder>,
    style: AlertStyle,
    after: LocalMoment,
): List<Occurrence>? {
    val firsts =
        reminders
            .filter { it.enabled && it.alert == style }
            .mapNotNull { reminder -> firstOccurrenceAfter(reminder, after)?.let { reminder to it } }
    val earliest = firsts.minOfOrNull { it.second } ?: return null
    return firsts
        .filter { it.second == earliest }
        .map { (reminder, moment) -> Occurrence(reminder.id, moment.epochDay, moment.time) }
        .sortedBy { it.reminderId }
}

private fun firstOccurrenceAfter(
    reminder: Reminder,
    after: LocalMoment,
): LocalMoment? {
    val times = reminder.times.distinct().sorted()
    if (times.isEmpty()) return null
    val today = reminder.nextDayOnOrAfter(after.epochDay)
    if (today == after.epochDay) {
        times.firstOrNull { it > after.time }?.let { return LocalMoment(today, it) }
    }
    // Nothing later on [after]'s own day: take the first time on the next day it occurs.
    val nextDay = reminder.nextDayOnOrAfter(after.epochDay + 1) ?: return null
    return LocalMoment(nextDay, times.first())
}

/** When a snoozed reminder rings again, [SNOOZE_MINUTES] after [now], rolling over midnight if needed. */
fun snoozeUntil(now: LocalMoment): LocalMoment = now.plusMinutes(SNOOZE_MINUTES)

enum class ReminderProblem {
    BLANK_TITLE,
    TITLE_TOO_LONG,
    NOTE_TOO_LONG,
    NO_TIMES,
    TOO_MANY_TIMES,
    DUPLICATE_TIMES,
    NO_WEEKDAYS,
    INTERVAL_TOO_SMALL,
    ENDS_BEFORE_START,
}

/** Everything wrong with a reminder a person is about to save, so the form can show all of it at once. Empty means valid. */
fun Reminder.problems(): List<ReminderProblem> =
    buildList {
        if (title.isBlank()) add(ReminderProblem.BLANK_TITLE)
        if (title.trim().length > MAX_REMINDER_TITLE_LENGTH) add(ReminderProblem.TITLE_TOO_LONG)
        if ((note?.trim()?.length ?: 0) > MAX_REMINDER_NOTE_LENGTH) add(ReminderProblem.NOTE_TOO_LONG)
        if (times.isEmpty()) add(ReminderProblem.NO_TIMES)
        if (times.size > MAX_REMINDER_TIMES_PER_DAY) add(ReminderProblem.TOO_MANY_TIMES)
        if (times.size != times.distinct().size) add(ReminderProblem.DUPLICATE_TIMES)
        if (repeat is Repeat.OnWeekdays && repeat.days.isEmpty()) add(ReminderProblem.NO_WEEKDAYS)
        // An interval of 1 is "every day" and has its own choice; anything below 1 would never come round.
        if (repeat is Repeat.EveryNDays && repeat.interval < 2) add(ReminderProblem.INTERVAL_TOO_SMALL)
        if (endDay != null && endDay < startDay) add(ReminderProblem.ENDS_BEFORE_START)
    }

/** Quick-pick names for the reminder form. Suggestions only; the person can type anything. */
val reminderSuggestions: List<Pair<ReminderCategory, String>> =
    listOf(
        ReminderCategory.HYDRATION to "Drink water",
        ReminderCategory.MOVEMENT to "Stretch",
        ReminderCategory.MOVEMENT to "Walk",
        ReminderCategory.RECOVERY to "Foam roll",
        ReminderCategory.RECOVERY to "Wind down for sleep",
    )
