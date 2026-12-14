package app.gymrelay.shared.session

import app.gymrelay.shared.api.MeDto
import app.gymrelay.shared.api.SessionDto
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

@Serializable
data class StoredTokens(
    val accessToken: String,
    val refreshToken: String,
    /** Seconds since 1970 when the access token expires. */
    val expiresAt: Long,
)

/** What the phone needs to make this member's codes without a connection. */
@Serializable
data class CachedQrKey(
    val gymId: String,
    val memberId: String,
    val publicId: String,
    val keyVersion: Int,
    val keyBase64: String,
    /** Server clock minus this phone's clock when the key was fetched, in seconds; added to the phone's clock when making a code. */
    val offsetSeconds: Long,
    val fetchedAtSeconds: Long,
)

/** Typed access to what is stored. Anything unreadable is treated as absent, so a damaged entry can never block signing in. */
class SessionStore(private val storage: SecureStorage) {
    private val json = Json { ignoreUnknownKeys = true }

    private inline fun <reified T> read(key: String): T? = storage.get(key)?.let { runCatching { json.decodeFromString<T>(it) }.getOrNull() }

    private inline fun <reified T> write(
        key: String,
        value: T,
    ) = storage.put(key, json.encodeToString(value))

    fun tokens(): StoredTokens? = read(TOKENS)

    fun saveTokens(session: SessionDto) = write(TOKENS, StoredTokens(session.accessToken, session.refreshToken, session.expiresAt))

    fun clearTokens() = storage.remove(TOKENS)

    /** The last identity the server confirmed, so the app can open and show a code with no connection. */
    fun lastMe(): MeDto? = read(ME)

    fun saveMe(me: MeDto) = write(ME, me)

    var selectedGymId: String?
        get() = storage.get(GYM)
        set(value) = if (value == null) storage.remove(GYM) else storage.put(GYM, value)

    fun qrKey(gymId: String): CachedQrKey? = read<CachedQrKey>("$QR$gymId")?.takeIf { it.gymId == gymId }

    fun saveQrKey(key: CachedQrKey) = write("$QR${key.gymId}", key)

    fun clearQrKey(gymId: String) = storage.remove("$QR$gymId")

    /** Everything the app holds about this person: used when they sign out. */
    fun clearAll() = storage.clear()

    private companion object {
        const val TOKENS = "tokens"
        const val ME = "me"
        const val GYM = "gym"
        const val QR = "qr:"
    }
}
