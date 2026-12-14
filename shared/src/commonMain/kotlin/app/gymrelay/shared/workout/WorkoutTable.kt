package app.gymrelay.shared.workout

/**
 * The kind of a logged set. The final list is settled with the workout-logging milestone; the table below only needs
 * to know which sets are warm-ups.
 */
enum class SetKind {
    WARM_UP,
    WORKING,
    DROP,
    TO_FAILURE,
}

/** A set as the member logged it. [loadKg] null means no external load was recorded (bodyweight, or left blank). */
data class LoggedSet(
    val id: String,
    val kind: SetKind,
    val loadKg: Double?,
    val reps: Int?,
    val rpe: Double?,
    val completed: Boolean,
    val note: String?,
)

/** An exercise of a workout in the order it was done, with all its sets (ticked or not). */
data class LoggedExercise(
    val id: String,
    val exerciseName: String,
    /** The member chose to skip it. */
    val skipped: Boolean,
    val skipReason: String?,
    val note: String?,
    val sets: List<LoggedSet>,
)

/** One row of an exercise's table. [label] is "W1", "W2" for warm-ups and "1", "2", ... for every other set. */
data class TableRow(
    val label: String,
    val kind: SetKind,
    val loadKg: Double?,
    val reps: Int?,
    val rpe: Double?,
    val volumeKg: Double,
    val note: String?,
)

data class ExerciseTable(
    val exerciseName: String,
    val skipped: Boolean,
    val skipReason: String?,
    val note: String?,
    val rows: List<TableRow>,
) {
    val volumeKg: Double get() = rows.sumOf { it.volumeKg }
}

data class WorkoutTable(
    val exercises: List<ExerciseTable>,
) {
    val setsDone: Int get() = exercises.sumOf { it.rows.size }
    val volumeKg: Double get() = exercises.sumOf { it.volumeKg }
    val skippedExercises: Int get() = exercises.count { it.skipped }
}

/**
 * Counting rules, written down so reports and the table always agree:
 * - Only completed sets are shown. An exercise with no completed set is left out unless the member skipped it.
 * - An exercise counts as skipped only if it was marked skipped and has no completed set. A set that was done wins.
 * - Warm-ups are labelled W1, W2, ... and carry no volume. Every other kind (working, drop, to-failure) is numbered
 *   1, 2, ... in order and carries volume = load x reps.
 * - A set with no recorded load, no reps, a negative or non-finite load, or fewer than one rep has volume 0.
 * - Exercise order and set order are kept exactly as logged.
 */
fun buildWorkoutTable(exercises: List<LoggedExercise>): WorkoutTable =
    WorkoutTable(exercises.mapNotNull { exercise -> exercise.toTable() })

private fun LoggedExercise.toTable(): ExerciseTable? {
    val done = sets.filter { it.completed }
    val isSkipped = skipped && done.isEmpty()
    if (done.isEmpty() && !isSkipped) return null

    var warmUps = 0
    var numbered = 0
    val rows =
        done.map { set ->
            val label = if (set.kind == SetKind.WARM_UP) "W${++warmUps}" else "${++numbered}"
            TableRow(
                label = label,
                kind = set.kind,
                loadKg = set.loadKg,
                reps = set.reps,
                rpe = set.rpe,
                volumeKg = set.volumeKg(),
                note = set.note?.trim()?.takeIf { it.isNotEmpty() },
            )
        }
    return ExerciseTable(
        exerciseName = exerciseName,
        skipped = isSkipped,
        skipReason = if (isSkipped) skipReason?.trim()?.takeIf { it.isNotEmpty() } else null,
        note = note?.trim()?.takeIf { it.isNotEmpty() },
        rows = rows,
    )
}

private fun LoggedSet.volumeKg(): Double {
    if (kind == SetKind.WARM_UP) return 0.0
    val load = loadKg
    val count = reps
    if (load == null || count == null || count < 1 || !load.isFinite() || load < 0.0) return 0.0
    return load * count
}
