package app.gymrelay.shared.api

import io.ktor.client.HttpClient
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.MockRequestHandleScope
import io.ktor.client.engine.mock.respond
import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.client.request.HttpRequestData
import io.ktor.client.request.HttpResponseData
import io.ktor.content.TextContent
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpMethod
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import io.ktor.serialization.kotlinx.json.json
import kotlinx.coroutines.test.runTest
import kotlinx.io.IOException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

private val jsonHeaders = headersOf(HttpHeaders.ContentType, "application/json")

private fun api(handler: suspend MockRequestHandleScope.(HttpRequestData) -> HttpResponseData): Pair<KtorApi, MutableList<HttpRequestData>> {
    val seen = mutableListOf<HttpRequestData>()
    val client =
        HttpClient(
            MockEngine { request ->
                seen += request
                handler(request)
            },
        ) {
            install(ContentNegotiation) { json(apiJson) }
            expectSuccess = false
        }
    return KtorApi(client, "http://api.test/") to seen
}

private fun MockRequestHandleScope.ok(body: String) = respond(body, HttpStatusCode.OK, jsonHeaders)

private fun MockRequestHandleScope.failure(
    status: HttpStatusCode,
    body: String = ApiSamples.errorPlain,
) = respond(body, status, jsonHeaders)

private fun HttpRequestData.bodyText(): String = (body as? TextContent)?.text ?: ""

class DtoSampleTest {
    @Test
    fun everySampleFromTheServersContractParses() {
        assertEquals(3600, apiJson.decodeFromString<SessionDto>(ApiSamples.session).expiresIn)
        val me = apiJson.decodeFromString<MeDto>(ApiSamples.me)
        assertEquals("Mia", me.user.displayName)
        assertEquals("reception", me.staff.single().role)
        assertEquals("active", me.member.single().status)
        val bare = apiJson.decodeFromString<MeDto>(ApiSamples.meNoDisplayName)
        assertEquals(null, bare.user.email)
        assertTrue(bare.staff.isEmpty() && bare.member.isEmpty())
        assertEquals("pending", apiJson.decodeFromString<InvitationLookupDto>(ApiSamples.invitationLookup).status)
        assertNotNull(apiJson.decodeFromString<AcceptResponseDto>(ApiSamples.acceptMember).session)
        assertEquals(null, apiJson.decodeFromString<AcceptResponseDto>(ApiSamples.acceptNoSession).session)
        assertEquals(1, apiJson.decodeFromString<QrKeyDto>(ApiSamples.qrKey).keyVersion)
        assertEquals(3, apiJson.decodeFromString<OwnAttendanceDto>(ApiSamples.ownAttendance).thisMonth)
        assertEquals("account_exists", apiJson.decodeFromString<ErrorEnvelopeDto>(ApiSamples.errorAccountExists).error.details?.get("code").toString().trim('"'))
        assertEquals(null, apiJson.decodeFromString<ErrorEnvelopeDto>(ApiSamples.errorPlain).error.details)
    }

    @Test
    fun ignoresFieldsAddedLaterByTheServer() {
        val withExtra = ApiSamples.session.replace("{", "{\"somethingNew\": 1,")
        assertEquals("refresh-token-value", apiJson.decodeFromString<SessionDto>(withExtra).refreshToken)
    }
}

class KtorApiTest {
    @Test
    fun logsInWithATidyAddressAndReadsTheSession() =
        runTest {
            val (client, seen) = api { ok(ApiSamples.session) }
            val result = client.login("  Mia@Example.TEST ", "pw")
            assertEquals("aaa.bbb.ccc", assertIs<ApiResult.Ok<SessionDto>>(result).value.accessToken)
            val request = seen.single()
            assertEquals(HttpMethod.Post, request.method)
            assertEquals("http://api.test/v1/auth/login", request.url.toString())
            assertTrue(request.bodyText().contains("\"email\":\"mia@example.test\""))
            assertEquals(null, request.headers[HttpHeaders.Authorization])
        }

    @Test
    fun sendsTheBearerTokenOnSignedInCalls() =
        runTest {
            val (client, seen) = api { ok(ApiSamples.me) }
            client.me("tok-123")
            assertEquals("Bearer tok-123", seen.single().headers[HttpHeaders.Authorization])
            assertEquals("http://api.test/v1/me", seen.single().url.toString())
        }

    @Test
    fun buildsTheAddressesForKeyAttendanceAndInvitations() =
        runTest {
            val (client, seen) = api { ok(if (it.url.encodedPath.contains("qr-key")) ApiSamples.qrKey else if (it.url.encodedPath.contains("attendance")) ApiSamples.ownAttendance else ApiSamples.invitationLookup) }
            client.qrKey("t", "gym-1")
            client.ownAttendance("t", "gym-1")
            client.lookupInvitation(ApiSamples.TOKEN)
            assertEquals(
                listOf("http://api.test/v1/member/qr-key?gymId=gym-1", "http://api.test/v1/member/attendance?gymId=gym-1", "http://api.test/v1/invitations/lookup?token=${ApiSamples.TOKEN}"),
                seen.map { it.url.toString() },
            )
        }

    @Test
    fun acceptingSendsTokenPasswordAndName() =
        runTest {
            val (client, seen) = api { ok(ApiSamples.acceptMember) }
            client.acceptInvitation(ApiSamples.TOKEN, "a-long-password", "  Mia ")
            val body = seen.single().bodyText()
            assertTrue(body.contains("\"token\":\"${ApiSamples.TOKEN}\"") && body.contains("\"password\":\"a-long-password\"") && body.contains("\"displayName\":\"Mia\""))
        }

    @Test
    fun mapsEachErrorStatusToAKind() =
        runTest {
            val table =
                mapOf(
                    401 to FailureKind.UNAUTHENTICATED,
                    403 to FailureKind.FORBIDDEN,
                    404 to FailureKind.NOT_FOUND,
                    409 to FailureKind.CONFLICT,
                    400 to FailureKind.VALIDATION,
                    429 to FailureKind.RATE_LIMITED,
                    500 to FailureKind.UNAVAILABLE,
                    503 to FailureKind.UNAVAILABLE,
                    418 to FailureKind.OTHER,
                )
            table.forEach { (status, kind) ->
                val (client, _) = api { failure(HttpStatusCode.fromValue(status)) }
                val result = assertIs<ApiResult.Failed>(client.me("t"), "status $status")
                assertEquals(kind, result.kind, "status $status")
                assertEquals(status, result.status)
                assertEquals("Your membership is not active. Please speak to the gym.", result.message)
            }
        }

    @Test
    fun readsTheDetailCodeFromAConflict() =
        runTest {
            val (client, _) = api { failure(HttpStatusCode.Conflict, ApiSamples.errorAccountExists) }
            val result = assertIs<ApiResult.Failed>(client.acceptInvitation("t", "p", "n"))
            assertEquals(FailureKind.CONFLICT, result.kind)
            assertEquals("account_exists", result.detailCode)
        }

    @Test
    fun anUnreadableErrorBodyStillGivesAPlainMessage() =
        runTest {
            val (client, _) = api { respond("<html>Bad gateway</html>", HttpStatusCode.BadGateway) }
            val result = assertIs<ApiResult.Failed>(client.me("t"))
            assertEquals(FailureKind.UNAVAILABLE, result.kind)
            assertEquals("Something went wrong. Try again.", result.message)
        }

    @Test
    fun aDeadNetworkIsOfflineNotAnError() =
        runTest {
            val (client, _) = api { throw IOException("no route to host") }
            val result = assertIs<ApiResult.Failed>(client.me("t"))
            assertEquals(FailureKind.OFFLINE, result.kind)
            assertEquals(0, result.status)
        }

    @Test
    fun aSuccessWithABodyThatIsNotWhatWasPromisedIsUnavailable() =
        runTest {
            val (client, _) = api { ok("""{"surprise": true}""") }
            val result = assertIs<ApiResult.Failed>(client.me("t"))
            assertEquals(FailureKind.UNAVAILABLE, result.kind)
            assertEquals("bad_response", result.code)
        }

    @Test
    fun emptySuccessAnswersAreFineForLogoutAndRecover() =
        runTest {
            val (client, _) = api { respond("", HttpStatusCode.NoContent) }
            assertIs<ApiResult.Ok<Unit>>(client.logout("t"))
            val (accepted, _) = api { respond("""{"status":"accepted"}""", HttpStatusCode.Accepted, jsonHeaders) }
            assertIs<ApiResult.Ok<Unit>>(accepted.recover("a@b.test"))
        }
}
