package app.gymrelay.shared.session

import app.gymrelay.shared.FakeApi
import app.gymrelay.shared.NOW
import app.gymrelay.shared.api.ApiResult
import app.gymrelay.shared.api.FailureKind
import app.gymrelay.shared.offline
import app.gymrelay.shared.session
import app.gymrelay.shared.unauthenticated
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue

class SessionManagerTest {
    private val api = FakeApi()
    private val store = SessionStore(InMemorySecureStorage())
    private var ended = 0
    private val manager = SessionManager(api, store, { NOW }) { ended++ }

    private suspend fun callOk(token: String): ApiResult<String> = ApiResult.Ok("ok with $token")

    @Test
    fun usesTheCurrentTokenWhenItIsFresh() =
        runTest {
            store.saveTokens(session())
            assertEquals("ok with access-1", (manager.authed { callOk(it) } as ApiResult.Ok).value)
            assertEquals(emptyList(), api.calls)
        }

    @Test
    fun renewsATokenThatIsAboutToExpireBeforeUsingIt() =
        runTest {
            store.saveTokens(session(expiresAt = NOW + 30))
            api.onRefresh = { ApiResult.Ok(session("access-2", "refresh-2")) }
            assertEquals("ok with access-2", (manager.authed { callOk(it) } as ApiResult.Ok).value)
            assertEquals("refresh-2", store.tokens()?.refreshToken)
        }

    @Test
    fun renewsOnceAndRetriesWhenTheServerSaysTheTokenIsNoGood() =
        runTest {
            store.saveTokens(session())
            api.onRefresh = { ApiResult.Ok(session("access-2", "refresh-2")) }
            var attempts = 0
            val result =
                manager.authed { token ->
                    attempts++
                    if (token == "access-1") unauthenticated() else callOk(token)
                }
            assertEquals("ok with access-2", (result as ApiResult.Ok).value)
            assertEquals(2, attempts)
            assertEquals(listOf("refresh"), api.calls)
        }

    @Test
    fun endsTheSessionWhenTheServerRefusesTheRefresh() =
        runTest {
            store.saveTokens(session())
            store.saveMe(app.gymrelay.shared.me())
            api.onRefresh = { unauthenticated() }
            val result = manager.authed<String> { unauthenticated() }
            assertEquals(FailureKind.UNAUTHENTICATED, assertIs<ApiResult.Failed>(result).kind)
            assertEquals(1, ended)
            assertNull(store.tokens())
            assertNull(store.lastMe(), "everything saved about the person is wiped")
        }

    @Test
    fun staysSignedInWhenTheRefreshCannotReachTheServer() =
        runTest {
            store.saveTokens(session())
            api.onRefresh = { offline() }
            val result = manager.authed<String> { unauthenticated() }
            assertEquals(FailureKind.OFFLINE, assertIs<ApiResult.Failed>(result).kind)
            assertEquals(0, ended)
            assertEquals("access-1", store.tokens()?.accessToken)
        }

    @Test
    fun triesTheCallWithTheOldTokenWhenAnEarlyRefreshCannotBeDone() =
        runTest {
            store.saveTokens(session(expiresAt = NOW + 10))
            api.onRefresh = { offline() }
            assertEquals("ok with access-1", (manager.authed { callOk(it) } as ApiResult.Ok).value)
        }

    @Test
    fun withNoSessionItAnswersUnauthenticatedWithoutCalling() =
        runTest {
            val result = manager.authed<String> { error("must not be called") }
            assertEquals(FailureKind.UNAUTHENTICATED, assertIs<ApiResult.Failed>(result).kind)
            assertFalse(manager.hasSession())
        }

    @Test
    fun manyCallsFindingAnExpiredTokenRenewItOnlyOnce() =
        runTest {
            store.saveTokens(session())
            api.onRefresh = { ApiResult.Ok(session("access-2", "refresh-2")) }
            val results =
                (1..6).map {
                    async {
                        manager.authed { token -> if (token == "access-1") unauthenticated() else callOk(token) }
                    }
                }.awaitAll()
            assertTrue(results.all { it is ApiResult.Ok })
            assertEquals(1, api.calls.count { it == "refresh" })
        }

    @Test
    fun signingOutWipesEverythingEvenIfTheServerCannotBeReached() =
        runTest {
            store.saveTokens(session())
            store.saveMe(app.gymrelay.shared.me())
            api.onLogout = { offline() }
            manager.signOut()
            assertNull(store.tokens())
            assertNull(store.lastMe())
            assertEquals(listOf("logout"), api.calls)
        }
}
