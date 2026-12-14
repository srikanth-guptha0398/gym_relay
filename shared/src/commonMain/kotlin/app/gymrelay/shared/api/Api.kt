package app.gymrelay.shared.api

/**
 * What the apps need from the GymRelay API. Methods that need a signed-in person take their access token; the session manager
 * supplies it and refreshes it when it has expired. Behind an interface so screens and logic are tested without a network.
 */
interface Api {
    suspend fun login(
        email: String,
        password: String,
    ): ApiResult<SessionDto>

    suspend fun refresh(refreshToken: String): ApiResult<SessionDto>

    /** Ends the session on the server. Best effort: the caller signs out locally either way. */
    suspend fun logout(accessToken: String): ApiResult<Unit>

    suspend fun recover(email: String): ApiResult<Unit>

    suspend fun me(accessToken: String): ApiResult<MeDto>

    suspend fun qrKey(
        accessToken: String,
        gymId: String,
    ): ApiResult<QrKeyDto>

    suspend fun ownAttendance(
        accessToken: String,
        gymId: String,
    ): ApiResult<OwnAttendanceDto>

    suspend fun lookupInvitation(token: String): ApiResult<InvitationLookupDto>

    suspend fun acceptInvitation(
        token: String,
        password: String,
        displayName: String,
    ): ApiResult<AcceptResponseDto>

    suspend fun acceptExisting(
        accessToken: String,
        token: String,
    ): ApiResult<AcceptResponseDto>
}
