package app.gymrelay.shared.session

/**
 * Where the app keeps what must stay private on the phone: the sign-in tokens, the entry-code key, the last known identity.
 * Android backs it with the Keystore; iOS will use the Keychain (iOS development is frozen, so its implementation is a stub
 * that says so). Behind an interface so logic is tested with a plain in-memory copy.
 */
interface SecureStorage {
    fun get(key: String): String?

    fun put(
        key: String,
        value: String,
    )

    fun remove(key: String)

    fun clear()
}

class InMemorySecureStorage : SecureStorage {
    private val values = mutableMapOf<String, String>()

    override fun get(key: String): String? = values[key]

    override fun put(
        key: String,
        value: String,
    ) {
        values[key] = value
    }

    override fun remove(key: String) {
        values.remove(key)
    }

    override fun clear() = values.clear()
}

/** Placeholder for platforms whose secure storage is not built yet. Using it fails loudly instead of keeping secrets unprotected. */
class UnsupportedSecureStorage(private val platform: String) : SecureStorage {
    private fun fail(): Nothing = throw NotImplementedError("Secure storage for $platform is not built yet")

    override fun get(key: String): String? = fail()

    override fun put(
        key: String,
        value: String,
    ) = fail()

    override fun remove(key: String) = fail()

    override fun clear() = fail()
}
