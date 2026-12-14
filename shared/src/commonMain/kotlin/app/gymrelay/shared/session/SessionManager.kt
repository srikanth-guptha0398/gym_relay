package app.gymrelay.shared.session

import app.gymrelay.shared.api.Api
import app.gymrelay.shared.api.ApiResult
import app.gymrelay.shared.api.FailureKind
import app.gymrelay.shared.api.SessionDto
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

fun interface Clock {
    fun nowSeconds(): Long
}

/**
 * Keeps the person signed in: gives each call a valid access token, renews it when it is about to expire or the server says it
 * has, and lets only one renewal run at a time. A refresh the server refuses ends the session; a refresh that cannot reach the
 * server does not, so someone with no signal stays signed in.
 */
class SessionManager(
    private val api: Api,
    private val store: SessionStore,
    private val clock: Clock,
    private val onSessionEnded: () -> Unit,
) {
    private val mutex = Mutex()

    private sealed interface Renewal {
        data class Renewed(val tokens: StoredTokens) : Renewal

        data object Ended : Renewal

        data object Unreachable : Renewal
    }

    fun hasSession(): Boolean = store.tokens() != null

    fun begin(session: SessionDto) = store.saveTokens(session)

    suspend fun <T> authed(call: suspend (accessToken: String) -> ApiResult<T>): ApiResult<T> {
        var tokens = store.tokens() ?: return ended()
        if (tokens.expiresAt - clock.nowSeconds() < EARLY_REFRESH_SECONDS) {
            tokens =
                when (val renewal = renew(tokens.accessToken)) {
                    is Renewal.Renewed -> renewal.tokens
                    Renewal.Ended -> return ended()
                    // Cannot reach the server: try the call with what we have; if it is rejected the answer below says why.
                    Renewal.Unreachable -> tokens
                }
        }
        val first = call(tokens.accessToken)
        if (first !is ApiResult.Failed || first.kind != FailureKind.UNAUTHENTICATED) return first
        return when (val renewal = renew(tokens.accessToken)) {
            is Renewal.Renewed -> call(renewal.tokens.accessToken)
            Renewal.Ended -> ended()
            Renewal.Unreachable -> ApiResult.Failed(FailureKind.OFFLINE, 0, "offline", "No connection. Check your internet and try again.")
        }
    }

    private suspend fun renew(usedAccessToken: String): Renewal =
        mutex.withLock {
            val current = store.tokens() ?: return Renewal.Ended
            // Another call already renewed while this one waited its turn.
            if (current.accessToken != usedAccessToken) return Renewal.Renewed(current)
            when (val result = api.refresh(current.refreshToken)) {
                is ApiResult.Ok -> {
                    store.saveTokens(result.value)
                    Renewal.Renewed(store.tokens() ?: return Renewal.Ended)
                }
                is ApiResult.Failed ->
                    if (result.kind == FailureKind.UNAUTHENTICATED || result.kind == FailureKind.VALIDATION) {
                        store.clearAll()
                        onSessionEnded()
                        Renewal.Ended
                    } else {
                        Renewal.Unreachable
                    }
            }
        }

    private fun ended(): ApiResult.Failed = ApiResult.Failed(FailureKind.UNAUTHENTICATED, 401, "unauthenticated", "Please sign in again.")

    /** Ends the session here, and on the server as far as it can be reached. */
    suspend fun signOut() {
        val tokens = store.tokens()
        store.clearAll()
        if (tokens != null) runCatching { api.logout(tokens.accessToken) }
    }

    private companion object {
        const val EARLY_REFRESH_SECONDS = 60L
    }
}
