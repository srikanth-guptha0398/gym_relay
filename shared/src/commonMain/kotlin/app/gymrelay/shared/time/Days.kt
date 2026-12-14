package app.gymrelay.shared.time

/**
 * Calendar days are plain numbers of days since 1970-01-01 in the person's own time zone ("epoch days"), and times of
 * day are wall-clock minutes. Reminders and schedules are habits of the person, so they follow the local clock: 08:00
 * stays 08:00 after a time zone or daylight-saving change. Turning a (day, time) into a moment in time is the job of
 * the platform layer, which knows the zone.
 */
enum class Weekday {
    MONDAY,
    TUESDAY,
    WEDNESDAY,
    THURSDAY,
    FRIDAY,
    SATURDAY,
    SUNDAY,
}

private const val DAYS_PER_WEEK = 7L

// 1970-01-01, epoch day 0, was a Thursday, which is index 3 when the week starts on Monday.
private const val THURSDAY_INDEX = 3L

fun weekdayOf(epochDay: Long): Weekday = Weekday.entries[((epochDay + THURSDAY_INDEX).mod(DAYS_PER_WEEK)).toInt()]

const val MINUTES_PER_DAY = 24 * 60

/** A wall-clock time, 00:00 to 23:59. */
data class TimeOfDay(
    val hour: Int,
    val minute: Int,
) : Comparable<TimeOfDay> {
    init {
        require(hour in 0..23) { "hour must be 0..23, was $hour" }
        require(minute in 0..59) { "minute must be 0..59, was $minute" }
    }

    val minutesSinceMidnight: Int get() = hour * 60 + minute

    override fun compareTo(other: TimeOfDay): Int = minutesSinceMidnight.compareTo(other.minutesSinceMidnight)

    /** "08:05" */
    fun format(): String = "${hour.toString().padStart(2, '0')}:${minute.toString().padStart(2, '0')}"

    companion object {
        fun ofMinutes(minutesSinceMidnight: Int): TimeOfDay {
            require(minutesSinceMidnight in 0 until MINUTES_PER_DAY) { "minutes must be 0..1439, was $minutesSinceMidnight" }
            return TimeOfDay(minutesSinceMidnight / 60, minutesSinceMidnight % 60)
        }
    }
}

/** A day and a time on it, in the person's local clock. */
data class LocalMoment(
    val epochDay: Long,
    val time: TimeOfDay,
) : Comparable<LocalMoment> {
    override fun compareTo(other: LocalMoment): Int =
        compareValuesBy(this, other, { it.epochDay }, { it.time })

    /** The moment [minutes] later (or earlier when negative), rolling over midnight in either direction. */
    fun plusMinutes(minutes: Int): LocalMoment {
        val total = time.minutesSinceMidnight.toLong() + minutes
        val dayShift = total.floorDiv(MINUTES_PER_DAY.toLong())
        return LocalMoment(epochDay + dayShift, TimeOfDay.ofMinutes(total.mod(MINUTES_PER_DAY.toLong()).toInt()))
    }
}
