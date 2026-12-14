package app.gymrelay.shared.qr

import app.gymrelay.shared.crypto.HmacSha256
import kotlin.io.encoding.Base64
import kotlin.io.encoding.ExperimentalEncodingApi

/**
 * The member's rotating entry code, as specified in docs/specs/rotating-qr.md. The phone is given its own key by the server and
 * makes a new code every 30 seconds with no connection. The server's reference implementation produces the same codes; the shared
 * test vectors (QrVectors, generated from it) keep the two identical.
 */
@OptIn(ExperimentalEncodingApi::class)
object RotatingCode {
    const val WINDOW_SECONDS = 30L
    const val PUBLIC_ID_BYTES = 16
    private const val TAG_BYTES = 10
    private val PREFIX = "GRQ1".encodeToByteArray()
    private val UUID = Regex("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")
    private val urlSafeNoPadding = Base64.UrlSafe.withPadding(Base64.PaddingOption.ABSENT)

    /** Which 30-second window a moment (seconds since 1970, in server time) falls in. */
    fun windowOf(unixSeconds: Long): Long = unixSeconds.floorDiv(WINDOW_SECONDS)

    /** Seconds until the current code is replaced by the next one: 30 right after a change, 1 just before it. */
    fun secondsLeft(unixSeconds: Long): Int = (WINDOW_SECONDS - unixSeconds.mod(WINDOW_SECONDS)).toInt()

    /** The 16 bytes of a membership's public id, from its UUID text. */
    fun publicIdBytes(uuid: String): ByteArray {
        require(UUID.matches(uuid)) { "not a UUID" }
        val hex = uuid.replace("-", "")
        return ByteArray(PUBLIC_ID_BYTES) { hex.substring(it * 2, it * 2 + 2).toInt(16).toByte() }
    }

    /** The text inside the QR for one window: "GR1.<public id>.<proof>". */
    fun payload(
        key: ByteArray,
        publicId: ByteArray,
        window: Long,
    ): String {
        require(publicId.size == PUBLIC_ID_BYTES) { "the public id must be 16 bytes" }
        require(window >= 0) { "the window cannot be negative" }
        val counter = ByteArray(8) { i -> (window ushr (8 * (7 - i))).toByte() }
        val tag = HmacSha256.mac(key, PREFIX + publicId + counter).copyOf(TAG_BYTES)
        return "GR1.${urlSafeNoPadding.encode(publicId)}.${urlSafeNoPadding.encode(tag)}"
    }

    /** Decodes the standard base64 the server uses for the member's key. */
    fun decodeKey(base64: String): ByteArray = Base64.Default.decode(base64)
}
