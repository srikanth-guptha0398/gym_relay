package app.gymrelay.shared

import app.gymrelay.shared.api.AcceptResponseDto
import app.gymrelay.shared.api.Api
import app.gymrelay.shared.api.ApiResult
import app.gymrelay.shared.api.FailureKind
import app.gymrelay.shared.api.InvitationLookupDto
import app.gymrelay.shared.api.MeDto
import app.gymrelay.shared.api.MemberContextDto
import app.gymrelay.shared.api.OwnAttendanceDto
import app.gymrelay.shared.api.QrKeyDto
import app.gymrelay.shared.api.SessionDto
import app.gymrelay.shared.api.UserDto

/** An API whose every answer a test sets, and which remembers what it was asked. */
class FakeApi : Api {
    val calls = mutableListOf<String>()
    private val unexpected = ApiResult.Failed(FailureKind.OTHER, 0, "unexpected", "unexpected call in test")

    var onLogin: (String, String) -> ApiResult<SessionDto> = { _, _ -> unexpected }
    var onRefresh: (String) -> ApiResult<SessionDto> = { unexpected }
    var onLogout: (String) -> ApiResult<Unit> = { ApiResult.Ok(Unit) }
    var onRecover: (String) -> ApiResult<Unit> = { ApiResult.Ok(Unit) }
    var onMe: (String) -> ApiResult<MeDto> = { unexpected }
    var onQrKey: (String, String) -> ApiResult<QrKeyDto> = { _, _ -> unexpected }
    var onAttendance: (String, String) -> ApiResult<OwnAttendanceDto> = { _, gym -> ApiResult.Ok(OwnAttendanceDto(gym, 0, emptyList())) }
    var onLookup: (String) -> ApiResult<InvitationLookupDto> = { unexpected }
    var onAccept: (String, String, String) -> ApiResult<AcceptResponseDto> = { _, _, _ -> unexpected }
    var onAcceptExisting: (String, String) -> ApiResult<AcceptResponseDto> = { _, _ -> unexpected }

    override suspend fun login(
        email: String,
        password: String,
    ): ApiResult<SessionDto> = onLogin(email, password).also { calls += "login" }

    override suspend fun refresh(refreshToken: String): ApiResult<SessionDto> = onRefresh(refreshToken).also { calls += "refresh" }

    override suspend fun logout(accessToken: String): ApiResult<Unit> = onLogout(accessToken).also { calls += "logout" }

    override suspend fun recover(email: String): ApiResult<Unit> = onRecover(email).also { calls += "recover" }

    override suspend fun me(accessToken: String): ApiResult<MeDto> = onMe(accessToken).also { calls += "me" }

    override suspend fun qrKey(
        accessToken: String,
        gymId: String,
    ): ApiResult<QrKeyDto> = onQrKey(accessToken, gymId).also { calls += "qrKey" }

    override suspend fun ownAttendance(
        accessToken: String,
        gymId: String,
    ): ApiResult<OwnAttendanceDto> = onAttendance(accessToken, gymId).also { calls += "attendance" }

    override suspend fun lookupInvitation(token: String): ApiResult<InvitationLookupDto> = onLookup(token).also { calls += "lookup" }

    override suspend fun acceptInvitation(
        token: String,
        password: String,
        displayName: String,
    ): ApiResult<AcceptResponseDto> = onAccept(token, password, displayName).also { calls += "accept" }

    override suspend fun acceptExisting(
        accessToken: String,
        token: String,
    ): ApiResult<AcceptResponseDto> = onAcceptExisting(accessToken, token).also { calls += "acceptExisting" }
}

fun session(
    access: String = "access-1",
    refresh: String = "refresh-1",
    expiresAt: Long = NOW + 3600,
) = SessionDto(access, refresh, 3600, expiresAt)

const val NOW = 1_800_000_000L

fun member(
    gym: String = "gym-a",
    name: String = "Iron Works",
    status: String = "active",
    color: String = "#FFB020",
) = MemberContextDto(gym, name, "member-$gym", status, color)

fun me(vararg memberships: MemberContextDto) = MeDto(UserDto("user-1", "mia@example.test", "Mia"), emptyList(), memberships.toList())

fun offline() = ApiResult.Failed(FailureKind.OFFLINE, 0, "offline", "No connection. Check your internet and try again.")

fun unauthenticated() = ApiResult.Failed(FailureKind.UNAUTHENTICATED, 401, "unauthenticated", "Please sign in again.")
