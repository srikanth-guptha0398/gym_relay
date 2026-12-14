package app.gymrelay.shared.app

import app.gymrelay.shared.FakeApi
import app.gymrelay.shared.NOW
import app.gymrelay.shared.api.AcceptResponseDto
import app.gymrelay.shared.api.ApiResult
import app.gymrelay.shared.api.FailureKind
import app.gymrelay.shared.api.InvitationLookupDto
import app.gymrelay.shared.api.MeDto
import app.gymrelay.shared.api.OwnAttendanceDto
import app.gymrelay.shared.api.QrKeyDto
import app.gymrelay.shared.api.StaffContextDto
import app.gymrelay.shared.api.UserDto
import app.gymrelay.shared.me
import app.gymrelay.shared.member
import app.gymrelay.shared.offline
import app.gymrelay.shared.qr.QrVectors
import app.gymrelay.shared.session
import app.gymrelay.shared.session.InMemorySecureStorage
import app.gymrelay.shared.session.SessionStore
import app.gymrelay.shared.unauthenticated
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import kotlin.io.encoding.Base64
import kotlin.io.encoding.ExperimentalEncodingApi
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

private const val TOKEN = "xN7NM9P57p83QkNmXvHqc0YQiPVVnQzsRj3zOEgViJ0"

@OptIn(ExperimentalEncodingApi::class)
private fun keyBase64(hex: String): String = Base64.Default.encode(ByteArray(hex.length / 2) { hex.substring(it * 2, it * 2 + 2).toInt(16).toByte() })

private fun failed(
    kind: FailureKind,
    status: Int,
    message: String,
    detail: String? = null,
) = ApiResult.Failed(kind, status, kind.name.lowercase(), message, detail)

private fun lookup(
    status: String = "pending",
    gym: String = "Iron Works",
) = InvitationLookupDto(status, "member", null, "mia@example.test", gym, "#FFB020", "2026-11-23T10:00:00.000Z")

private class Harness(val scope: TestScope) {
    val api = FakeApi()
    val storage = InMemorySecureStorage()
    val store = SessionStore(storage)
    var deviceNow = NOW
    val controller = AppController(api, store, { deviceNow }, scope)
    val state get() = controller.state.value

    fun signedIn(): AppState.SignedIn = assertIs<AppState.SignedIn>(state)

    fun signedOut(): AppState.SignedOut = assertIs<AppState.SignedOut>(state)

    suspend fun settle() = scope.advanceUntilIdle()

    fun withSession(identity: MeDto = me(member())) {
        store.saveTokens(session())
        api.onMe = { ApiResult.Ok(identity) }
    }
}

class StartingUpTest {
    @Test
    fun withNoSessionTheAppShowsTheSignInScreen() =
        runTest {
            val h = Harness(this)
            h.controller.start()
            h.settle()
            h.signedOut()
        }

    @Test
    fun withASessionItLoadsWhoThePersonIsAndOpensTheirGym() =
        runTest {
            val h = Harness(this)
            h.withSession()
            h.api.onAttendance = { _, gym -> ApiResult.Ok(OwnAttendanceDto(gym, 4, listOf("2026-11-17"))) }
            h.controller.start()
            h.settle()
            val s = h.signedIn()
            assertEquals("gym-a", s.gymId)
            assertEquals("Iron Works", s.gym?.gymName)
            assertEquals(Screen.HOME, s.screen)
            assertEquals(4, s.attendance?.thisMonth)
            assertFalse(s.offline)
            assertNotNull(h.store.lastMe(), "the identity is saved for offline starts")
        }

    @Test
    fun withNoSignalItStillOpensFromTheSavedIdentity() =
        runTest {
            val h = Harness(this)
            h.store.saveTokens(session())
            h.store.saveMe(me(member()))
            h.api.onMe = { offline() }
            h.controller.start()
            h.settle()
            val s = h.signedIn()
            assertTrue(s.offline)
            assertEquals("gym-a", s.gymId)
            assertEquals(0, h.api.calls.count { it == "attendance" }, "no attendance request while offline")
        }

    @Test
    fun withNoSignalAndNothingSavedItSaysSoInsteadOfPretending() =
        runTest {
            val h = Harness(this)
            h.store.saveTokens(session())
            h.api.onMe = { offline() }
            h.controller.start()
            h.settle()
            assertTrue(h.signedOut().message?.text?.contains("No connection") == true)
        }

    @Test
    fun anExpiredSessionGoesBackToSignIn() =
        runTest {
            val h = Harness(this)
            h.store.saveTokens(session())
            h.api.onMe = { unauthenticated() }
            h.api.onRefresh = { unauthenticated() }
            h.controller.start()
            h.settle()
            h.signedOut()
            assertNull(h.store.tokens())
        }
}

class GymChoiceTest {
    @Test
    fun twoGymsAskWhichOneUntilChosen() =
        runTest {
            val h = Harness(this)
            h.withSession(me(member("gym-a", "Iron Works"), member("gym-b", "Peak Fitness", color = "#4FD1C5")))
            h.controller.start()
            h.settle()
            assertEquals(Screen.GYMS, h.signedIn().screen)
            assertNull(h.signedIn().gymId)
            h.controller.chooseGym("gym-b")
            h.settle()
            assertEquals("Peak Fitness", h.signedIn().gym?.gymName)
            assertEquals(Screen.HOME, h.signedIn().screen)
            assertEquals("gym-b", h.store.selectedGymId)
        }

    @Test
    fun aSavedChoiceIsRememberedNextTime() =
        runTest {
            val h = Harness(this)
            h.store.selectedGymId = "gym-b"
            h.withSession(me(member("gym-a"), member("gym-b", "Peak Fitness")))
            h.controller.start()
            h.settle()
            assertEquals("gym-b", h.signedIn().gymId)
        }

    @Test
    fun aGymTheyAreNotAMemberOfCannotBeChosen() =
        runTest {
            val h = Harness(this)
            h.withSession(me(member("gym-a")))
            h.controller.start()
            h.settle()
            h.controller.chooseGym("gym-z")
            assertEquals("gym-a", h.signedIn().gymId)
            assertNull(h.store.selectedGymId)
        }

    @Test
    fun someoneWhoIsOnlyStaffHasNoGymHere() =
        runTest {
            val h = Harness(this)
            h.withSession(MeDto(UserDto("u", "coach@example.test", "Coach"), listOf(StaffContextDto("gym-a", "Iron Works", "trainer", "#FFB020")), emptyList()))
            h.controller.start()
            h.settle()
            assertNull(h.signedIn().gymId)
            assertNull(h.signedIn().gym)
        }
}

class SigningInTest {
    @Test
    fun signingInStoresTheSessionAndOpensTheApp() =
        runTest {
            val h = Harness(this)
            h.api.onLogin = { _, _ -> ApiResult.Ok(session()) }
            h.api.onMe = { ApiResult.Ok(me(member())) }
            h.controller.start()
            h.controller.signIn("mia@example.test", "a-long-password")
            h.settle()
            h.signedIn()
            assertEquals("access-1", h.store.tokens()?.accessToken)
        }

    @Test
    fun aWrongPasswordShowsTheServersMessageAndStaysSignedOut() =
        runTest {
            val h = Harness(this)
            h.api.onLogin = { _, _ -> failed(FailureKind.UNAUTHENTICATED, 401, "The email or password is not right.") }
            h.controller.start()
            h.controller.signIn("mia@example.test", "nope")
            h.settle()
            val s = h.signedOut()
            assertEquals("The email or password is not right.", s.message?.text)
            assertFalse(s.busy)
            assertNull(h.store.tokens())
        }

    @Test
    fun blankFieldsAreStoppedBeforeCallingTheServer() =
        runTest {
            val h = Harness(this)
            h.controller.start()
            h.settle()
            h.controller.signIn("  ", "")
            h.settle()
            assertTrue(h.signedOut().message?.text?.contains("Enter your email") == true)
            assertEquals(emptyList(), h.api.calls)
        }

    @Test
    fun signingOutWipesWhatWasKeptAndReturnsToSignIn() =
        runTest {
            val h = Harness(this)
            h.withSession()
            h.store.selectedGymId = "gym-a"
            h.controller.start()
            h.settle()
            h.controller.signOut()
            h.settle()
            h.signedOut()
            assertNull(h.store.tokens())
            assertNull(h.store.lastMe())
            assertNull(h.store.selectedGymId)
            assertTrue("logout" in h.api.calls)
        }

    @Test
    fun forgottenPasswordGivesTheSameAnswerForAnyAddress() =
        runTest {
            val h = Harness(this)
            h.controller.start()
            h.settle()
            h.controller.forgotPassword("anyone@example.test")
            h.settle()
            val message = assertNotNull(h.signedOut().message)
            assertFalse(message.isError)
            assertTrue(message.text.startsWith("If that address has an account"))
        }
}

class InvitationFlowTest {
    @Test
    fun anInvitationIsFoundFromAPastedLinkOrTheBareToken() =
        runTest {
            val h = Harness(this)
            h.api.onLookup = { ApiResult.Ok(lookup()) }
            h.controller.start()
            h.controller.openInvitation("http://192.168.1.5:3000/invite/$TOKEN")
            h.settle()
            val ready = assertIs<InvitationUi.Ready>(h.signedOut().invitation)
            assertEquals(TOKEN, ready.token)
            assertEquals("Iron Works", ready.lookup.gymName)
            h.controller.dismissInvitation()
            assertNull(h.signedOut().invitation)
        }

    @Test
    fun textThatIsNotALinkIsRefusedWithoutAskingTheServer() =
        runTest {
            val h = Harness(this)
            h.controller.start()
            h.settle()
            h.controller.openInvitation("hello there")
            h.settle()
            assertTrue(h.signedOut().message?.text?.contains("does not look like an invitation") == true)
            assertEquals(emptyList(), h.api.calls)
        }

    @Test
    fun aLinkThatOpensTheAppBeforeItHasStartedIsNotLost() =
        runTest {
            val h = Harness(this)
            h.api.onLookup = { ApiResult.Ok(lookup()) }
            h.controller.openInvitation("gymrelay://invite?token=$TOKEN")
            assertEquals(AppState.Starting, h.state, "nothing happens until startup has finished")
            h.controller.start()
            h.settle()
            assertEquals(TOKEN, assertIs<InvitationUi.Ready>(h.signedOut().invitation).token)
        }

    @Test
    fun aLinkThatOpensTheAppForSomeoneAlreadySignedInShowsTheInvitationToThem() =
        runTest {
            val h = Harness(this)
            h.withSession()
            h.api.onLookup = { ApiResult.Ok(lookup(gym = "Peak Fitness")) }
            h.controller.openInvitation(TOKEN)
            h.controller.start()
            h.settle()
            val s = h.signedIn()
            assertEquals("Peak Fitness", assertIs<InvitationUi.Ready>(s.invitation).lookup.gymName)
        }

    @Test
    fun usedExpiredCancelledAndUnknownInvitationsEachSayWhy() =
        runTest {
            val cases = mapOf("accepted" to "already been used", "expired" to "has expired", "revoked" to "was cancelled")
            cases.forEach { (status, words) ->
                val h = Harness(this)
                h.api.onLookup = { ApiResult.Ok(lookup(status)) }
                h.controller.start()
                h.controller.openInvitation(TOKEN)
                h.settle()
                assertTrue(assertIs<InvitationUi.Invalid>(h.signedOut().invitation).text.contains(words), status)
            }
            val h = Harness(this)
            h.api.onLookup = { failed(FailureKind.NOT_FOUND, 404, "This invitation link is not valid.") }
            h.controller.start()
            h.controller.openInvitation(TOKEN)
            h.settle()
            assertEquals("This invitation link is not valid.", assertIs<InvitationUi.Invalid>(h.signedOut().invitation).text)
        }

    @Test
    fun aNewPersonAcceptsAndIsSignedInToTheGym() =
        runTest {
            val h = Harness(this)
            h.api.onLookup = { ApiResult.Ok(lookup()) }
            h.api.onAccept = { token, password, name ->
                assertEquals(TOKEN, token)
                assertEquals("a-long-password", password)
                assertEquals("Mia", name)
                ApiResult.Ok(AcceptResponseDto(session(), "gym-a", "member"))
            }
            h.api.onMe = { ApiResult.Ok(me(member())) }
            h.controller.start()
            h.controller.openInvitation(TOKEN)
            h.settle()
            h.controller.acceptInvitation("Mia", "a-long-password")
            h.settle()
            val s = h.signedIn()
            assertEquals("Welcome to Iron Works.", s.message?.text)
            assertNull(s.invitation)
            assertEquals("access-1", h.store.tokens()?.accessToken)
        }

    @Test
    fun weakOrIncompleteInputIsStoppedBeforeCallingTheServer() =
        runTest {
            val h = Harness(this)
            h.api.onLookup = { ApiResult.Ok(lookup()) }
            h.controller.start()
            h.controller.openInvitation(TOKEN)
            h.settle()
            h.controller.acceptInvitation("Mia", "short")
            h.settle()
            assertTrue(h.signedOut().message?.text?.contains("at least 10") == true)
            h.controller.acceptInvitation("  ", "a-long-password")
            h.settle()
            assertTrue(h.signedOut().message?.text?.contains("Enter your name") == true)
            assertEquals(listOf("lookup"), h.api.calls)
        }

    @Test
    fun anAddressThatAlreadyHasAnAccountIsToldToSignInAndJoinsAfterwards() =
        runTest {
            val h = Harness(this)
            h.api.onLookup = { ApiResult.Ok(lookup()) }
            h.api.onAccept = { _, _, _ -> failed(FailureKind.CONFLICT, 409, "You already have an account.", "account_exists") }
            h.api.onLogin = { _, _ -> ApiResult.Ok(session()) }
            h.api.onAcceptExisting = { _, token ->
                assertEquals(TOKEN, token)
                ApiResult.Ok(AcceptResponseDto(null, "gym-a", "member"))
            }
            h.api.onMe = { ApiResult.Ok(me(member())) }
            h.controller.start()
            h.controller.openInvitation(TOKEN)
            h.settle()
            h.controller.acceptInvitation("Mia", "a-long-password")
            h.settle()
            assertTrue(assertIs<InvitationUi.Ready>(h.signedOut().invitation).needsSignIn)
            h.controller.signIn("mia@example.test", "my-existing-password")
            h.settle()
            assertEquals("You have joined the gym.", h.signedIn().message?.text)
            assertTrue("acceptExisting" in h.api.calls)
        }

    @Test
    fun aFailedAcceptanceKeepsTheInvitationAndShowsWhy() =
        runTest {
            val h = Harness(this)
            h.api.onLookup = { ApiResult.Ok(lookup()) }
            h.api.onAccept = { _, _, _ -> failed(FailureKind.CONFLICT, 409, "This invitation has expired.") }
            h.controller.start()
            h.controller.openInvitation(TOKEN)
            h.settle()
            h.controller.acceptInvitation("Mia", "a-long-password")
            h.settle()
            val s = h.signedOut()
            assertEquals("This invitation has expired.", s.message?.text)
            assertFalse(assertIs<InvitationUi.Ready>(s.invitation).accepting)
        }

    @Test
    fun someoneAlreadySignedInCanAcceptAnInvitationToAnotherGym() =
        runTest {
            val h = Harness(this)
            h.withSession(me(member("gym-a")))
            h.api.onLookup = { ApiResult.Ok(lookup(gym = "Peak Fitness")) }
            h.api.onAcceptExisting = { _, _ -> ApiResult.Ok(AcceptResponseDto(null, "gym-b", "member")) }
            h.controller.start()
            h.settle()
            h.api.onMe = { ApiResult.Ok(me(member("gym-a"), member("gym-b", "Peak Fitness"))) }
            h.controller.openInvitation(TOKEN)
            h.settle()
            assertIs<InvitationUi.Ready>(h.signedIn().invitation)
            h.controller.acceptInvitationWhileSignedIn()
            h.settle()
            val s = h.signedIn()
            assertEquals(2, s.me.member.size)
            assertEquals("You have joined Peak Fitness.", s.message?.text)
            assertNull(s.invitation)
        }
}

class EntryCodeTest {
    // The server makes this key; the vector is its own proof of the code that key must produce.
    private val vector = QrVectors.vectors[1]
    private val windowStart = vector.window * 30

    private fun key(
        serverSeconds: Long,
        version: Int = 1,
        hex: String = vector.keyHex,
    ) = QrKeyDto("gym-a", "member-gym-a", vector.publicId, version, keyBase64(hex), serverSeconds, 30)

    private suspend fun Harness.openCode() {
        controller.openCode()
        settle()
    }

    @Test
    fun theCodeIsExactlyTheOneTheServerWouldAccept() =
        runTest {
            val h = Harness(this)
            h.withSession()
            h.deviceNow = windowStart + 7
            h.api.onQrKey = { _, _ -> ApiResult.Ok(key(windowStart + 7)) }
            h.controller.start()
            h.settle()
            h.openCode()
            assertIs<CodeUi.Ready>(h.signedIn().code)
            val shown = assertNotNull(h.controller.codeNow(windowStart + 7))
            assertEquals(vector.payload, shown.payload)
            assertEquals(23, shown.secondsLeft)
            assertEquals(Screen.CODE, h.signedIn().screen)
        }

    @Test
    fun aWrongPhoneClockIsCorrectedUsingTheServersTime() =
        runTest {
            val h = Harness(this)
            h.withSession()
            val threeHoursFast = windowStart + 7 + 3 * 3600
            h.deviceNow = threeHoursFast
            h.api.onQrKey = { _, _ -> ApiResult.Ok(key(windowStart + 7)) }
            h.controller.start()
            h.settle()
            h.openCode()
            // Later, the phone's own clock reads 12 seconds more than when the key was fetched; the code follows the server.
            val shown = assertNotNull(h.controller.codeNow(threeHoursFast + 12))
            assertEquals(vector.payload.take(3), "GR1")
            assertEquals(RotatingCodeAt(windowStart + 19), shown.payload)
            assertEquals(11, shown.secondsLeft)
        }

    @Test
    fun theCodeChangesWhenTheThirtySecondWindowTurnsOver() =
        runTest {
            val h = Harness(this)
            h.withSession()
            h.deviceNow = windowStart
            h.api.onQrKey = { _, _ -> ApiResult.Ok(key(windowStart)) }
            h.controller.start()
            h.settle()
            h.openCode()
            val first = assertNotNull(h.controller.codeNow(windowStart + 29))
            val next = assertNotNull(h.controller.codeNow(windowStart + 30))
            assertEquals(vector.payload, first.payload)
            assertTrue(first.payload != next.payload)
            assertEquals(1, first.secondsLeft)
            assertEquals(30, next.secondsLeft)
        }

    @Test
    fun withNoSignalItShowsTheSavedCodeAndSaysItIsOffline() =
        runTest {
            val h = Harness(this)
            h.withSession()
            h.deviceNow = windowStart
            h.api.onQrKey = { _, _ -> ApiResult.Ok(key(windowStart)) }
            h.controller.start()
            h.settle()
            h.openCode()
            h.controller.closeCode()
            h.settle()
            h.api.onQrKey = { _, _ -> offline() }
            h.openCode()
            val ready = assertIs<CodeUi.Ready>(h.signedIn().code)
            assertTrue(ready.offline)
            assertNotNull(h.controller.codeNow(windowStart + 5))
        }

    @Test
    fun withNoSignalAndNoSavedKeyItExplainsWhatToDo() =
        runTest {
            val h = Harness(this)
            h.withSession()
            h.api.onQrKey = { _, _ -> offline() }
            h.controller.start()
            h.settle()
            h.openCode()
            assertTrue(assertIs<CodeUi.Failed>(h.signedIn().code).text.contains("no saved code"))
            assertNull(h.controller.codeNow())
        }

    @Test
    fun aMembershipThatIsNotActiveShowsNoCodeAndForgetsTheOldKey() =
        runTest {
            val h = Harness(this)
            h.withSession()
            h.deviceNow = windowStart
            h.api.onQrKey = { _, _ -> ApiResult.Ok(key(windowStart)) }
            h.controller.start()
            h.settle()
            h.openCode()
            h.controller.closeCode()
            h.settle()
            h.api.onQrKey = { _, _ -> failed(FailureKind.FORBIDDEN, 403, "Your membership is not active. Please speak to the gym.") }
            h.openCode()
            assertEquals("Your membership is not active. Please speak to the gym.", assertIs<CodeUi.NotActive>(h.signedIn().code).text)
            assertNull(h.controller.codeNow(windowStart))
            assertNull(h.store.qrKey("gym-a"))
        }

    @Test
    fun aRotatedKeyReplacesTheSavedOne() =
        runTest {
            val h = Harness(this)
            h.withSession()
            h.deviceNow = windowStart
            h.api.onQrKey = { _, _ -> ApiResult.Ok(key(windowStart, version = 1)) }
            h.controller.start()
            h.settle()
            h.openCode()
            val old = assertNotNull(h.controller.codeNow(windowStart)).payload
            h.controller.closeCode()
            h.settle()
            h.api.onQrKey = { _, _ -> ApiResult.Ok(key(windowStart, version = 2, hex = QrVectors.vectors[3].keyHex)) }
            h.openCode()
            assertEquals(2, h.store.qrKey("gym-a")?.keyVersion)
            assertTrue(old != assertNotNull(h.controller.codeNow(windowStart)).payload)
        }

    @Test
    fun anExpiredTokenIsRenewedWithoutTheMemberNoticing() =
        runTest {
            val h = Harness(this)
            h.withSession()
            h.deviceNow = windowStart
            h.controller.start()
            h.settle()
            var calls = 0
            h.api.onQrKey = { token, _ -> if (token == "access-1") unauthenticated().also { calls++ } else ApiResult.Ok(key(windowStart)) }
            h.api.onRefresh = { ApiResult.Ok(session("access-2", "refresh-2")) }
            h.openCode()
            assertIs<CodeUi.Ready>(h.signedIn().code)
            assertEquals(1, calls)
            assertEquals("refresh-2", h.store.tokens()?.refreshToken)
        }

    @Test
    fun theCodeIsNotAvailableOutsideTheCodeScreen() =
        runTest {
            val h = Harness(this)
            h.withSession()
            h.controller.start()
            h.settle()
            assertNull(h.controller.codeNow())
        }

    private fun RotatingCodeAt(serverSeconds: Long): String =
        app.gymrelay.shared.qr.RotatingCode.payload(
            app.gymrelay.shared.qr.RotatingCode.decodeKey(keyBase64(vector.keyHex)),
            app.gymrelay.shared.qr.RotatingCode.publicIdBytes(vector.publicId),
            app.gymrelay.shared.qr.RotatingCode.windowOf(serverSeconds),
        )
}
