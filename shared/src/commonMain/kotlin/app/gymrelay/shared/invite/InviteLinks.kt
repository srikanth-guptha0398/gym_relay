package app.gymrelay.shared.invite

/**
 * Finds the invitation token in whatever a person pastes or taps: the link from the email (https://.../invite/TOKEN), the app
 * link (gymrelay://invite?token=TOKEN), or the bare token. Tokens are exactly 43 URL-safe characters. Anything else is null.
 */
object InviteLinks {
    private const val TOKEN_LENGTH = 43
    private val tokenChars = Regex("^[A-Za-z0-9_-]{$TOKEN_LENGTH}$")

    fun tokenFrom(text: String): String? {
        val trimmed = text.trim().trim('<', '>', '"', '\'')
        if (trimmed.isEmpty() || trimmed.length > 2000 || trimmed.any { it.isWhitespace() }) return null
        if (tokenChars.matches(trimmed)) return trimmed
        val fromQuery = Regex("[?&]token=([^&#]*)").find(trimmed)?.groupValues?.get(1)
        if (fromQuery != null) return fromQuery.takeIf { tokenChars.matches(it) }
        val fromPath = Regex("/invite/([^/?#]*)").find(trimmed)?.groupValues?.get(1)
        return fromPath?.takeIf { tokenChars.matches(it) }
    }
}
