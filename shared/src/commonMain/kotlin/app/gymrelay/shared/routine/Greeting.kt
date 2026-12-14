package app.gymrelay.shared.routine

import app.gymrelay.shared.time.TimeOfDay

private const val MORNING_START_HOUR = 5
private const val MORNING_END_HOUR = 12

/** Whether [time] is in the morning (05:00 to 11:59), the only part of the day the welcome is shown. */
fun isMorning(time: TimeOfDay): Boolean = time.hour in MORNING_START_HOUR until MORNING_END_HOUR

data class Greeting(
    val salutation: String,
    val message: String,
)

private val morningMessages =
    listOf(
        "Welcome back. One good session is all today asks for.",
        "Your next workout is waiting. Make it a good one.",
        "Plans work when you turn up. You are turning up.",
        "Start small, finish strong.",
        "A few focused sets today will do more than a perfect plan tomorrow.",
        "Your future self is glad you are here.",
        "Warm up, settle in, and take it one set at a time.",
        "Steady beats spectacular. Keep your rhythm.",
        "Every session you log is progress you can see.",
        "Look after your joints, your sleep and your streak.",
        "Today is a fresh page in your training log.",
        "Good form first, heavier weights later.",
        "Progress is built in ordinary sessions like today's.",
        "Drink some water, then go and lift something.",
    )

/**
 * The welcome for [epochDay]. The same day always gives the same message and the next day a different one. [name] is the
 * optional name the member chose for the app; blank means no name is used.
 */
fun morningGreeting(
    name: String?,
    epochDay: Long,
): Greeting {
    val who = name?.trim().orEmpty()
    return Greeting(
        salutation = if (who.isEmpty()) "Good morning" else "Good morning, $who",
        message = morningMessages[epochDay.mod(morningMessages.size.toLong()).toInt()],
    )
}
