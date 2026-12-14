package app.gymrelay.shared.api

import io.ktor.client.HttpClient
import io.ktor.client.call.body
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.client.request.bearerAuth
import io.ktor.client.request.request
import io.ktor.client.request.setBody
import io.ktor.http.ContentType
import io.ktor.http.HttpMethod
import io.ktor.http.contentType
import io.ktor.http.isSuccess
import io.ktor.serialization.kotlinx.json.json
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull

internal val apiJson = Json { ignoreUnknownKeys = true }

/** The HTTP client the app uses. The engine (OkHttp on Android, Darwin on iOS) is picked by what the platform provides. */
fun createHttpClient(): HttpClient =
    HttpClient {
        install(ContentNegotiation) { json(apiJson) }
        install(HttpTimeout) {
            connectTimeoutMillis = 8_000
            requestTimeoutMillis = 15_000
        }
        expectSuccess = false
    }

/** The API client the apps use; callers need no knowledge of the HTTP library underneath. */
fun createApi(
    baseUrl: String,
    onError: (String) -> Unit = {},
): Api = KtorApi(createHttpClient(), baseUrl, onError)

class KtorApi(
    private val http: HttpClient,
    baseUrl: String,
    /** Told what kind of failure happened to reach the network (the exception's type and message, never a request or a token). */
    private val onError: (String) -> Unit = {},
) : Api {
    private val base = baseUrl.trimEnd('/')

    private suspend fun send(
        method: HttpMethod,
        path: String,
        token: String? = null,
        body: Any? = null,
    ): Pair<io.ktor.client.statement.HttpResponse?, ApiResult.Failed?> =
        try {
            val response =
                http.request("$base$path") {
                    this.method = method
                    if (token != null) bearerAuth(token)
                    if (body != null) {
                        contentType(ContentType.Application.Json)
                        setBody(body)
                    }
                }
            response to null
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            onError("network error: ${e::class.simpleName}: ${e.message}")
            null to ApiResult.Failed(FailureKind.OFFLINE, 0, "offline", "No connection. Check your internet and try again.")
        }

    private suspend fun failureOf(response: io.ktor.client.statement.HttpResponse): ApiResult.Failed {
        val status = response.status.value
        val envelope = runCatching { response.body<ErrorEnvelopeDto>() }.getOrNull()
        val kind =
            when (status) {
                401 -> FailureKind.UNAUTHENTICATED
                403 -> FailureKind.FORBIDDEN
                404 -> FailureKind.NOT_FOUND
                409 -> FailureKind.CONFLICT
                400, 422 -> FailureKind.VALIDATION
                429 -> FailureKind.RATE_LIMITED
                in 500..599 -> FailureKind.UNAVAILABLE
                else -> FailureKind.OTHER
            }
        val detail = (envelope?.error?.details?.get("code") as? JsonPrimitive)?.contentOrNull
        val message = envelope?.error?.message ?: "Something went wrong. Try again."
        return ApiResult.Failed(kind, status, envelope?.error?.code ?: "internal", message, detail)
    }

    private suspend inline fun <reified T> call(
        method: HttpMethod,
        path: String,
        token: String? = null,
        body: Any? = null,
    ): ApiResult<T> {
        val (response, failed) = send(method, path, token, body)
        if (failed != null || response == null) return failed ?: ApiResult.Failed(FailureKind.OFFLINE, 0, "offline", "No connection.")
        if (!response.status.isSuccess()) return failureOf(response)
        return try {
            ApiResult.Ok(response.body<T>())
        } catch (e: CancellationException) {
            throw e
        } catch (_: Throwable) {
            ApiResult.Failed(FailureKind.UNAVAILABLE, response.status.value, "bad_response", "The server sent something unexpected. Try again.")
        }
    }

    private suspend fun callUnit(
        method: HttpMethod,
        path: String,
        token: String? = null,
        body: Any? = null,
    ): ApiResult<Unit> {
        val (response, failed) = send(method, path, token, body)
        if (failed != null || response == null) return failed ?: ApiResult.Failed(FailureKind.OFFLINE, 0, "offline", "No connection.")
        return if (response.status.isSuccess()) ApiResult.Ok(Unit) else failureOf(response)
    }

    override suspend fun login(
        email: String,
        password: String,
    ) = call<SessionDto>(HttpMethod.Post, "/v1/auth/login", body = LoginRequestDto(email.trim().lowercase(), password))

    override suspend fun refresh(refreshToken: String) = call<SessionDto>(HttpMethod.Post, "/v1/auth/refresh", body = RefreshRequestDto(refreshToken))

    override suspend fun logout(accessToken: String) = callUnit(HttpMethod.Post, "/v1/auth/logout", token = accessToken)

    override suspend fun recover(email: String) = callUnit(HttpMethod.Post, "/v1/auth/recover", body = RecoverRequestDto(email.trim().lowercase()))

    override suspend fun me(accessToken: String) = call<MeDto>(HttpMethod.Get, "/v1/me", token = accessToken)

    override suspend fun qrKey(
        accessToken: String,
        gymId: String,
    ) = call<QrKeyDto>(HttpMethod.Get, "/v1/member/qr-key?gymId=$gymId", token = accessToken)

    override suspend fun ownAttendance(
        accessToken: String,
        gymId: String,
    ) = call<OwnAttendanceDto>(HttpMethod.Get, "/v1/member/attendance?gymId=$gymId", token = accessToken)

    override suspend fun lookupInvitation(token: String) = call<InvitationLookupDto>(HttpMethod.Get, "/v1/invitations/lookup?token=$token")

    override suspend fun acceptInvitation(
        token: String,
        password: String,
        displayName: String,
    ) = call<AcceptResponseDto>(HttpMethod.Post, "/v1/invitations/accept", body = AcceptRequestDto(token, password, displayName.trim()))

    override suspend fun acceptExisting(
        accessToken: String,
        token: String,
    ) = call<AcceptResponseDto>(HttpMethod.Post, "/v1/invitations/accept-existing", token = accessToken, body = AcceptExistingRequestDto(token))
}
