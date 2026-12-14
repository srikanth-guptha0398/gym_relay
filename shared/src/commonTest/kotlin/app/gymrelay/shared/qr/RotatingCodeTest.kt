package app.gymrelay.shared.qr

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue

private fun hex(text: String): ByteArray = ByteArray(text.length / 2) { text.substring(it * 2, it * 2 + 2).toInt(16).toByte() }

class RotatingCodeTest {
    @Test
    fun producesExactlyTheServersCodesForEveryVector() {
        assertTrue(QrVectors.vectors.isNotEmpty())
        QrVectors.vectors.forEach { v ->
            val code = RotatingCode.payload(hex(v.keyHex), RotatingCode.publicIdBytes(v.publicId), v.window)
            assertEquals(v.payload, code, v.name)
        }
    }

    @Test
    fun theWindowAndTheCountdownFollowTheThirtySecondClock() {
        val start = 60_000_000L * 30
        assertEquals(60_000_000L, RotatingCode.windowOf(start))
        assertEquals(60_000_000L, RotatingCode.windowOf(start + 29))
        assertEquals(60_000_001L, RotatingCode.windowOf(start + 30))
        assertEquals(30, RotatingCode.secondsLeft(start))
        assertEquals(1, RotatingCode.secondsLeft(start + 29))
        assertEquals(30, RotatingCode.secondsLeft(start + 30))
    }

    @Test
    fun theCodeChangesEachWindowAndStaysTheSameWithinOne() {
        val v = QrVectors.vectors[1]
        val key = hex(v.keyHex)
        val id = RotatingCode.publicIdBytes(v.publicId)
        assertEquals(RotatingCode.payload(key, id, v.window), RotatingCode.payload(key, id, v.window))
        assertNotEquals(RotatingCode.payload(key, id, v.window), RotatingCode.payload(key, id, v.window + 1))
    }

    @Test
    fun aDifferentKeyGivesADifferentCode() {
        val v = QrVectors.vectors[1]
        val id = RotatingCode.publicIdBytes(v.publicId)
        assertNotEquals(RotatingCode.payload(hex(v.keyHex), id, v.window), RotatingCode.payload(ByteArray(32), id, v.window))
    }

    @Test
    fun aCodeIsFortyOneCharactersOfUrlSafeText() {
        val v = QrVectors.vectors[0]
        val code = RotatingCode.payload(hex(v.keyHex), RotatingCode.publicIdBytes(v.publicId), 0)
        assertEquals(41, code.length)
        assertTrue(Regex("^GR1\\.[A-Za-z0-9_-]{22}\\.[A-Za-z0-9_-]{14}$").matches(code))
    }

    @Test
    fun rejectsInputsThatCouldNotBeRight() {
        val key = ByteArray(32)
        assertFailsWith<IllegalArgumentException> { RotatingCode.publicIdBytes("not-a-uuid") }
        assertFailsWith<IllegalArgumentException> { RotatingCode.publicIdBytes("00112233-4455-6677-8899-aabbccddee") }
        assertFailsWith<IllegalArgumentException> { RotatingCode.payload(key, ByteArray(15), 1) }
        assertFailsWith<IllegalArgumentException> { RotatingCode.payload(key, ByteArray(16), -1) }
    }

    @Test
    fun readsTheServersBase64Key() {
        val key = ByteArray(32) { it.toByte() }
        // Standard base64 with padding, as the API sends it.
        assertEquals(key.toList(), RotatingCode.decodeKey("AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=").toList())
    }
}
