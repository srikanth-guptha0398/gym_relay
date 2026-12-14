package app.gymrelay.shared.api

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject

// The shapes the API sends and receives. They mirror platform/packages/contracts; the tests parse samples generated from the
// contract's own schemas, so a change to the contract that this file does not follow is caught.

@Serializable
data class SessionDto(
    val accessToken: String,
    val refreshToken: String,
    val expiresIn: Int,
    /** Seconds since 1970 when the access token expires. */
    val expiresAt: Long,
)

@Serializable
data class UserDto(
    val id: String,
    val email: String? = null,
    val displayName: String? = null,
)

@Serializable
data class StaffContextDto(
    val gymId: String,
    val gymName: String,
    val role: String,
    val primaryColor: String,
)

@Serializable
data class MemberContextDto(
    val gymId: String,
    val gymName: String,
    val memberId: String,
    val status: String,
    val primaryColor: String,
)

@Serializable
data class MeDto(
    val user: UserDto,
    val staff: List<StaffContextDto> = emptyList(),
    val member: List<MemberContextDto> = emptyList(),
)

@Serializable
data class InvitationLookupDto(
    val status: String,
    val kind: String,
    val staffRole: String? = null,
    val email: String,
    val gymName: String,
    val primaryColor: String,
    val expiresAt: String,
)

@Serializable
data class AcceptResponseDto(
    val session: SessionDto? = null,
    val gymId: String,
    val kind: String,
)

@Serializable
data class QrKeyDto(
    val gymId: String,
    val memberId: String,
    val publicId: String,
    val keyVersion: Int,
    /** 32 bytes, standard base64. */
    val key: String,
    val serverTimeSeconds: Long,
    val windowSeconds: Int,
)

@Serializable
data class OwnAttendanceDto(
    val gymId: String,
    val thisMonth: Int,
    val recentDates: List<String> = emptyList(),
)

@Serializable
data class ErrorEnvelopeDto(val error: ErrorBodyDto)

@Serializable
data class ErrorBodyDto(
    val code: String,
    val message: String,
    val requestId: String = "",
    val details: JsonObject? = null,
)

@Serializable data class LoginRequestDto(val email: String, val password: String)

@Serializable data class RefreshRequestDto(val refreshToken: String)

@Serializable data class RecoverRequestDto(val email: String)

@Serializable data class AcceptRequestDto(val token: String, val password: String, val displayName: String)

@Serializable data class AcceptExistingRequestDto(val token: String)
