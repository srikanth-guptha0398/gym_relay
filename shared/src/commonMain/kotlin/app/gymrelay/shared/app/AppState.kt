package app.gymrelay.shared.app

import app.gymrelay.shared.api.InvitationLookupDto
import app.gymrelay.shared.api.MeDto
import app.gymrelay.shared.api.MemberContextDto
import app.gymrelay.shared.api.OwnAttendanceDto
import app.gymrelay.shared.session.CachedQrKey

data class Message(
    val text: String,
    val isError: Boolean = true,
)

/** The invitation a person opened, as the screen should show it. */
sealed interface InvitationUi {
    data object Looking : InvitationUi

    data class Invalid(val text: String) : InvitationUi

    data class Ready(
        val token: String,
        val lookup: InvitationLookupDto,
        /** The invited address already has an account: sign in instead of creating one. */
        val needsSignIn: Boolean = false,
        val accepting: Boolean = false,
    ) : InvitationUi
}

enum class Screen { HOME, CODE, GYMS }

sealed interface CodeUi {
    data object Idle : CodeUi

    data object Loading : CodeUi

    /** A key is available. [offline] means the latest key could not be fetched, so the saved one is being used. */
    data class Ready(val key: CachedQrKey, val offline: Boolean) : CodeUi

    data class NotActive(val text: String) : CodeUi

    data class Failed(val text: String) : CodeUi
}

sealed interface AppState {
    data object Starting : AppState

    data class SignedOut(
        val invitation: InvitationUi? = null,
        val busy: Boolean = false,
        val message: Message? = null,
    ) : AppState

    data class SignedIn(
        val me: MeDto,
        /** The gym being shown (a member context's gym), or null when the person is not a member anywhere. */
        val gymId: String?,
        val screen: Screen = Screen.HOME,
        val attendance: OwnAttendanceDto? = null,
        val code: CodeUi = CodeUi.Idle,
        val invitation: InvitationUi? = null,
        val busy: Boolean = false,
        val message: Message? = null,
        /** The identity shown is the last one saved, because the server could not be reached. */
        val offline: Boolean = false,
    ) : AppState {
        val gym: MemberContextDto? get() = me.member.firstOrNull { it.gymId == gymId }
    }
}

/** A code on screen: the text to draw as a QR, and how long until it changes. */
data class CodePresentation(
    val payload: String,
    val secondsLeft: Int,
)
