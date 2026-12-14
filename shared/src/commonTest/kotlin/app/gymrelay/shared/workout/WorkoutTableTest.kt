package app.gymrelay.shared.workout

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

private fun set(
    kind: SetKind = SetKind.WORKING,
    load: Double? = 100.0,
    reps: Int? = 5,
    rpe: Double? = null,
    done: Boolean = true,
    note: String? = null,
) = LoggedSet("s", kind, load, reps, rpe, done, note)

private fun exercise(
    name: String = "Bench press",
    skipped: Boolean = false,
    reason: String? = null,
    note: String? = null,
    vararg sets: LoggedSet,
) = LoggedExercise("e-$name", name, skipped, reason, note, sets.toList())

class WorkoutTableTest {
    @Test
    fun warmUpsAreLabelledWAndOtherSetsAreNumberedInOrder() {
        val table =
            buildWorkoutTable(
                listOf(
                    exercise(
                        sets =
                            arrayOf(
                                set(SetKind.WARM_UP, 40.0, 8),
                                set(SetKind.WARM_UP, 60.0, 5),
                                set(SetKind.WORKING, 100.0, 5),
                                set(SetKind.WORKING, 100.0, 5),
                                set(SetKind.DROP, 80.0, 8),
                                set(SetKind.TO_FAILURE, 60.0, 12),
                            ),
                    ),
                ),
            )
        assertEquals(listOf("W1", "W2", "1", "2", "3", "4"), table.exercises.single().rows.map { it.label })
        assertEquals(listOf(SetKind.WARM_UP, SetKind.WARM_UP, SetKind.WORKING, SetKind.WORKING, SetKind.DROP, SetKind.TO_FAILURE), table.exercises.single().rows.map { it.kind })
    }

    @Test
    fun onlyCompletedSetsAppearAndNumberingSkipsTheOthers() {
        val table = buildWorkoutTable(listOf(exercise(sets = arrayOf(set(), set(done = false), set(load = 90.0)))))
        assertEquals(listOf("1", "2"), table.exercises.single().rows.map { it.label })
        assertEquals(listOf(100.0, 90.0), table.exercises.single().rows.map { it.loadKg })
    }

    @Test
    fun anExerciseWithNothingDoneIsLeftOutUnlessSkipped() {
        val untouched = exercise(name = "Untouched", sets = arrayOf(set(done = false)))
        val noSets = exercise(name = "No sets")
        val skipped = exercise(name = "Skipped", skipped = true, reason = "  shoulder felt off ", sets = arrayOf(set(done = false)))
        val table = buildWorkoutTable(listOf(untouched, noSets, skipped))
        assertEquals(listOf("Skipped"), table.exercises.map { it.exerciseName })
        assertTrue(table.exercises.single().skipped)
        assertEquals("shoulder felt off", table.exercises.single().skipReason)
        assertTrue(table.exercises.single().rows.isEmpty())
        assertEquals(1, table.skippedExercises)
    }

    @Test
    fun aSetThatWasDoneWinsOverASkipFlag() {
        val both = exercise(skipped = true, reason = "later changed my mind", sets = arrayOf(set()))
        val result = buildWorkoutTable(listOf(both)).exercises.single()
        assertEquals(false, result.skipped)
        assertNull(result.skipReason)
        assertEquals(1, result.rows.size)
    }

    @Test
    fun volumeCountsEveryKindExceptWarmUps() {
        val table =
            buildWorkoutTable(
                listOf(
                    exercise(
                        sets =
                            arrayOf(
                                set(SetKind.WARM_UP, 60.0, 10),
                                set(SetKind.WORKING, 100.0, 5),
                                set(SetKind.DROP, 80.0, 6),
                                set(SetKind.TO_FAILURE, 50.0, 10),
                            ),
                    ),
                ),
            )
        assertEquals(0.0, table.exercises.single().rows[0].volumeKg)
        assertEquals(500.0 + 480.0 + 500.0, table.exercises.single().volumeKg)
        assertEquals(1480.0, table.volumeKg)
        assertEquals(4, table.setsDone)
    }

    @Test
    fun setsWithoutUsableNumbersCarryNoVolume() {
        val values =
            listOf(
                set(load = null, reps = 10), // bodyweight or left blank
                set(load = 50.0, reps = null),
                set(load = 50.0, reps = 0),
                set(load = 50.0, reps = -3),
                set(load = -20.0, reps = 5),
                set(load = Double.NaN, reps = 5),
                set(load = Double.POSITIVE_INFINITY, reps = 5),
            )
        val rows = buildWorkoutTable(listOf(exercise(sets = values.toTypedArray()))).exercises.single().rows
        assertEquals(values.size, rows.size, "the sets are still shown")
        assertTrue(rows.all { it.volumeKg == 0.0 })
    }

    @Test
    fun decimalLoadsMultiplyExactlyEnoughForDisplay() {
        val row = buildWorkoutTable(listOf(exercise(sets = arrayOf(set(load = 72.5, reps = 8))))).exercises.single().rows.single()
        assertEquals(580.0, row.volumeKg)
    }

    @Test
    fun keepsExerciseAndSetOrderAsLogged() {
        val table = buildWorkoutTable(listOf(exercise(name = "B", sets = arrayOf(set())), exercise(name = "A", sets = arrayOf(set()))))
        assertEquals(listOf("B", "A"), table.exercises.map { it.exerciseName })
    }

    @Test
    fun blankNotesBecomeNullAndOthersAreTrimmed() {
        val table =
            buildWorkoutTable(
                listOf(exercise(note = "   ", sets = arrayOf(set(note = "  tough one "), set(note = "")))),
            ).exercises.single()
        assertNull(table.note)
        assertEquals(listOf("tough one", null), table.rows.map { it.note })
    }

    @Test
    fun rpeIsCarriedThroughUnchanged() {
        val row = buildWorkoutTable(listOf(exercise(sets = arrayOf(set(rpe = 8.5))))).exercises.single().rows.single()
        assertEquals(8.5, row.rpe)
    }

    @Test
    fun emptyWorkoutGivesAnEmptyTable() {
        val table = buildWorkoutTable(emptyList())
        assertTrue(table.exercises.isEmpty())
        assertEquals(0, table.setsDone)
        assertEquals(0.0, table.volumeKg)
    }
}
