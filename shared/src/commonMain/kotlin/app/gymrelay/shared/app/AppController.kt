package app.gymrelay.shared.app

import app.gymrelay.shared.api.AcceptResponseDto
import app.gymrelay.shared.api.Api
import app.gymrelay.shared.api.ApiResult
import app.gymrelay.shared.api.FailureKind
import app.gymrelay.shared.api.InvitationLookupDto
import app.gymrelay.shared.api.MeDto
import app.gymrelay.shared.invite.InviteLinks
import app.gymrelay.shared.qr.RotatingCode
import app.gymrelay.shared.session.CachedQrKey
import app.gymrelay.shared.session.Clock
import app.gymrelay.shared.session.SessionManager
import app.gymrelay.shared.session.SessionStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

private const val MIN_PASSWORD_LENGTH = 10

/**
 * Everything the member app decides, with no screen code in it: who is signed in, which gym is showing, what an invitation
 * says, and the rotating entry code. The screens only show [state] and call these functions. It is plain Kotlin shared by
 * Android and iOS, and tested without a phone.
 *
 * Opening and showing the code must work with no signal (a member at the door), so the last identity and the code key are kept
 * in secure storage and used whenever the server cannot be reached.
 */
class AppController(
    private val api: Api,
    private val store: SessionStore,
    private val clock: Clock,
    private val scope: CoroutineScope,
) {
    private val mutableState = MutableStateFlow<AppState>(AppState.Starting)
    val state: StateFlow<AppState> = mutableState.asStateFlow()

    private val sessions =
        SessionManager(api, store, clock) {
            mutableState.value = AppState.SignedOut(message = Message("Your session ended. Please sign in again."))
        }

    /** An invitation to accept once the person has signed in (their address already had an account). */
    private var pendingInviteToken: String? = null

    /** A link that arrived before startup finished (the app was opened by tapping an invitation): handled as soon as it can be. */
    private var queuedLink: String? = null

    // ---- starting up ----------------------------------------------------------------------------------------------------

    fun start() {
        scope.launch {
            if (!sessions.hasSession()) {
                mutableState.value = AppState.SignedOut()
            } else {
                loadIdentity()
            }
            runQueuedLink()
        }
    }

    private fun runQueuedLink() {
        val link = queuedLink ?: return
        queuedLink = null
        openInvitation(link)
    }

    /** Re-reads who the person is and what they belong to; used when the app comes back to the front. */
    fun refresh() {
        if (mutableState.value is AppState.SignedIn) scope.launch { loadIdentity() }
    }

    private suspend fun loadIdentity(message: Message? = null) {
        when (val result = sessions.authed { api.me(it) }) {
            is ApiResult.Ok -> {
                store.saveMe(result.value)
                enter(result.value, offline = false, message)
            }
            is ApiResult.Failed -> {
                if (result.kind == FailureKind.UNAUTHENTICATED) {
                    if (mutableState.value !is AppState.SignedOut) mutableState.value = AppState.SignedOut(message = message)
                    return
                }
                val cached = store.lastMe()
                if (cached != null && sessions.hasSession()) {
                    enter(cached, offline = true, message)
                } else {
                    mutableState.value = AppState.SignedOut(message = Message(result.message))
                }
            }
        }
    }

    private suspend fun enter(
        me: MeDto,
        offline: Boolean,
        message: Message?,
    ) {
        val gymId = pickGym(me)
        val previous = mutableState.value as? AppState.SignedIn
        mutableState.value =
            AppState.SignedIn(
                me = me,
                gymId = gymId,
                screen = if (gymId == null && me.member.size > 1) Screen.GYMS else previous?.screen?.takeIf { gymId != null } ?: Screen.HOME,
                code = previous?.code.takeIf { previous?.gymId == gymId } ?: CodeUi.Idle,
                invitation = previous?.invitation,
                message = message,
                offline = offline,
            )
        if (gymId != null && !offline) refreshAttendance(gymId)
    }

    private fun pickGym(me: MeDto): String? {
        val saved = store.selectedGymId
        return when {
            saved != null && me.member.any { it.gymId == saved } -> saved
            me.member.size == 1 -> me.member.first().gymId
            else -> null
        }
    }

    private suspend fun refreshAttendance(gymId: String) {
        val result = sessions.authed { api.ownAttendance(it, gymId) }
        if (result is ApiResult.Ok) updateSignedIn { if (it.gymId == gymId) it.copy(attendance = result.value) else it }
    }

    // ---- signing in and out ---------------------------------------------------------------------------------------------

    fun signIn(
        email: String,
        password: String,
    ) {
        if (email.isBlank() || password.isEmpty()) {
            updateSignedOut { it.copy(message = Message("Enter your email and password.")) }
            return
        }
        scope.launch {
            updateSignedOut { it.copy(busy = true, message = null) }
            when (val result = api.login(email, password)) {
                is ApiResult.Ok -> {
                    sessions.begin(result.value)
                    val pending = pendingInviteToken
                    pendingInviteToken = null
                    var message: Message? = null
                    if (pending != null) {
                        message =
                            when (val accepted = sessions.authed { api.acceptExisting(it, pending) }) {
                                is ApiResult.Ok -> Message("You have joined the gym.", isError = false)
                                is ApiResult.Failed -> Message(accepted.message)
                            }
                    }
                    loadIdentity(message)
                }
                is ApiResult.Failed -> updateSignedOut { it.copy(busy = false, message = Message(result.message)) }
            }
        }
    }

    fun forgotPassword(email: String) {
        if (email.isBlank()) {
            updateSignedOut { it.copy(message = Message("Enter your email above first.")) }
            return
        }
        scope.launch {
            api.recover(email)
            // The same answer whether or not the address has an account.
            updateSignedOut { it.copy(message = Message("If that address has an account, a reset link is on its way.", isError = false)) }
        }
    }

    fun signOut() {
        scope.launch {
            sessions.signOut()
            pendingInviteToken = null
            mutableState.value = AppState.SignedOut()
        }
    }

    fun clearMessage() {
        updateSignedIn { it.copy(message = null) }
        updateSignedOut { it.copy(message = null) }
    }

    // ---- invitations ----------------------------------------------------------------------------------------------------

    /** Opens whatever the person pasted or tapped: the emailed link, the app link, or the bare token. */
    fun openInvitation(text: String) {
        if (mutableState.value is AppState.Starting) {
            queuedLink = text
            return
        }
        val token = InviteLinks.tokenFrom(text)
        if (token == null) {
            showMessage(Message("That does not look like an invitation link. Paste the whole link from the email."))
            return
        }
        setInvitation(InvitationUi.Looking)
        scope.launch { setInvitation(lookUp(token)) }
    }

    private suspend fun lookUp(token: String): InvitationUi =
        when (val result = api.lookupInvitation(token)) {
            is ApiResult.Ok -> invitationUi(token, result.value)
            is ApiResult.Failed ->
                InvitationUi.Invalid(
                    if (result.kind == FailureKind.NOT_FOUND || result.kind == FailureKind.VALIDATION) "This invitation link is not valid." else result.message,
                )
        }

    private fun invitationUi(
        token: String,
        lookup: InvitationLookupDto,
    ): InvitationUi =
        when (lookup.status) {
            "pending" -> InvitationUi.Ready(token, lookup)
            "accepted" -> InvitationUi.Invalid("This invitation has already been used.")
            "expired" -> InvitationUi.Invalid("This invitation has expired. Ask the gym to send a new one.")
            else -> InvitationUi.Invalid("This invitation was cancelled. Ask the gym to send a new one.")
        }

    fun dismissInvitation() {
        pendingInviteToken = null
        setInvitation(null)
    }

    /** From "you already have an account": back to the sign-in form, but remember the invitation to accept right after signing in. */
    fun dismissInvitationKeepingPending() {
        // The token stays in pendingInviteToken, set when the server said the address already had an account.
        setInvitation(null)
    }

    /** A new person creates their account from an invitation. */
    fun acceptInvitation(
        displayName: String,
        password: String,
    ) {
        val ready = currentInvitation() as? InvitationUi.Ready ?: return
        if (displayName.isBlank()) return showMessage(Message("Enter your name."))
        if (password.length < MIN_PASSWORD_LENGTH) return showMessage(Message("Use at least $MIN_PASSWORD_LENGTH characters for your password."))
        scope.launch {
            setInvitation(ready.copy(accepting = true))
            showMessage(null)
            when (val result = api.acceptInvitation(ready.token, password, displayName)) {
                is ApiResult.Ok -> finishAcceptance(result.value, ready.lookup.gymName)
                is ApiResult.Failed -> {
                    if (result.kind == FailureKind.CONFLICT && result.detailCode == "account_exists") {
                        pendingInviteToken = ready.token
                        setInvitation(ready.copy(needsSignIn = true, accepting = false))
                        showMessage(Message("You already have an account. Sign in and you will be added to the gym."))
                    } else {
                        setInvitation(ready.copy(accepting = false))
                        showMessage(Message(result.message))
                    }
                }
            }
        }
    }

    private suspend fun finishAcceptance(
        response: AcceptResponseDto,
        gymName: String,
    ) {
        val session = response.session
        if (session == null) {
            mutableState.value = AppState.SignedOut(message = Message("Your account is ready. Sign in to continue.", isError = false))
            return
        }
        sessions.begin(session)
        setInvitation(null)
        loadIdentity(Message("Welcome to $gymName.", isError = false))
    }

    /** Someone already signed in accepts an invitation sent to their own address. */
    fun acceptInvitationWhileSignedIn() {
        val ready = currentInvitation() as? InvitationUi.Ready ?: return
        scope.launch {
            setInvitation(ready.copy(accepting = true))
            when (val result = sessions.authed { api.acceptExisting(it, ready.token) }) {
                is ApiResult.Ok -> {
                    setInvitation(null)
                    loadIdentity(Message("You have joined ${ready.lookup.gymName}.", isError = false))
                }
                is ApiResult.Failed -> {
                    setInvitation(ready.copy(accepting = false))
                    showMessage(Message(result.message))
                }
            }
        }
    }

    // ---- gyms -----------------------------------------------------------------------------------------------------------

    fun chooseGym(gymId: String) {
        val signedIn = mutableState.value as? AppState.SignedIn ?: return
        if (signedIn.me.member.none { it.gymId == gymId }) return
        store.selectedGymId = gymId
        mutableState.value = signedIn.copy(gymId = gymId, screen = Screen.HOME, code = CodeUi.Idle, attendance = null)
        scope.launch { refreshAttendance(gymId) }
    }

    fun showGyms() = updateSignedIn { if (it.me.member.size > 1) it.copy(screen = Screen.GYMS) else it }

    // ---- the entry code -------------------------------------------------------------------------------------------------

    fun openCode() {
        val signedIn = mutableState.value as? AppState.SignedIn ?: return
        val gymId = signedIn.gymId ?: return
        val cached = store.qrKey(gymId)
        mutableState.value = signedIn.copy(screen = Screen.CODE, code = if (cached != null) CodeUi.Ready(cached, offline = false) else CodeUi.Loading)
        scope.launch { loadCode(gymId, cached) }
    }

    fun closeCode() {
        updateSignedIn { it.copy(screen = Screen.HOME, code = CodeUi.Idle) }
        (mutableState.value as? AppState.SignedIn)?.gymId?.let { gym -> scope.launch { refreshAttendance(gym) } }
    }

    private suspend fun loadCode(
        gymId: String,
        cached: CachedQrKey?,
    ) {
        when (val result = sessions.authed { api.qrKey(it, gymId) }) {
            is ApiResult.Ok -> {
                val now = clock.nowSeconds()
                val key = result.value
                val fresh = CachedQrKey(gymId, key.memberId, key.publicId, key.keyVersion, key.key, key.serverTimeSeconds - now, now)
                store.saveQrKey(fresh)
                setCode(gymId, CodeUi.Ready(fresh, offline = false))
            }
            is ApiResult.Failed ->
                when (result.kind) {
                    FailureKind.FORBIDDEN -> {
                        store.clearQrKey(gymId)
                        setCode(gymId, CodeUi.NotActive(result.message))
                    }
                    FailureKind.NOT_FOUND -> {
                        store.clearQrKey(gymId)
                        setCode(gymId, CodeUi.Failed("You are no longer a member of this gym."))
                    }
                    // The session ended: the manager has already moved the app to the sign-in screen.
                    FailureKind.UNAUTHENTICATED -> Unit
                    else ->
                        setCode(
                            gymId,
                            if (cached != null) {
                                CodeUi.Ready(cached, offline = true)
                            } else {
                                CodeUi.Failed("No connection, and no saved code yet. Open this screen once with internet.")
                            },
                        )
                }
        }
    }

    private fun setCode(
        gymId: String,
        code: CodeUi,
    ) = updateSignedIn { if (it.gymId == gymId && it.screen == Screen.CODE) it.copy(code = code) else it }

    /**
     * The code to draw right now, made from the saved key and the server's clock (this phone's clock plus the offset measured
     * when the key was fetched, so a wrong phone clock does not matter). Null when there is no usable key.
     */
    fun codeNow(deviceSeconds: Long = clock.nowSeconds()): CodePresentation? {
        val ready = (mutableState.value as? AppState.SignedIn)?.code as? CodeUi.Ready ?: return null
        val serverSeconds = deviceSeconds + ready.key.offsetSeconds
        if (serverSeconds < 0) return null
        val payload =
            runCatching { RotatingCode.payload(RotatingCode.decodeKey(ready.key.keyBase64), RotatingCode.publicIdBytes(ready.key.publicId), RotatingCode.windowOf(serverSeconds)) }
                .getOrNull() ?: return null
        return CodePresentation(payload, RotatingCode.secondsLeft(serverSeconds))
    }

    // ---- helpers --------------------------------------------------------------------------------------------------------

    private fun currentInvitation(): InvitationUi? =
        when (val s = mutableState.value) {
            is AppState.SignedOut -> s.invitation
            is AppState.SignedIn -> s.invitation
            AppState.Starting -> null
        }

    private fun setInvitation(ui: InvitationUi?) {
        updateSignedOut { it.copy(invitation = ui) }
        updateSignedIn { it.copy(invitation = ui) }
    }

    private fun showMessage(message: Message?) {
        updateSignedOut { it.copy(message = message) }
        updateSignedIn { it.copy(message = message) }
    }

    private fun updateSignedOut(change: (AppState.SignedOut) -> AppState.SignedOut) = mutableState.update { if (it is AppState.SignedOut) change(it) else it }

    private fun updateSignedIn(change: (AppState.SignedIn) -> AppState.SignedIn) = mutableState.update { if (it is AppState.SignedIn) change(it) else it }
}
