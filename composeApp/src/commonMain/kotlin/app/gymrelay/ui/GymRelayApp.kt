package app.gymrelay.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import app.gymrelay.shared.app.AppController
import app.gymrelay.shared.app.AppState
import app.gymrelay.shared.app.InvitationUi
import app.gymrelay.shared.app.Screen
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.backhandler.BackHandler

/** The member app's root, shared by Android and iOS. The gym's colour tints everything once the person is in a gym. */
@OptIn(ExperimentalComposeUiApi::class)
@Composable
fun GymRelayApp(
    controller: AppController,
    platform: PlatformActions,
) {
    val state by controller.state.collectAsState()
    val brand =
        when (val s = state) {
            is AppState.SignedIn -> (s.invitation as? InvitationUi.Ready)?.lookup?.primaryColor ?: s.gym?.primaryColor
            is AppState.SignedOut -> (s.invitation as? InvitationUi.Ready)?.lookup?.primaryColor
            AppState.Starting -> null
        }
    GymRelayTheme(brand) {
        // A Surface (not a plain background) so every Text inside inherits the light-on-dark content colour.
        Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background, contentColor = MaterialTheme.colorScheme.onBackground) {
            Box(Modifier.fillMaxSize().safeDrawingPadding()) {
                when (val s = state) {
                    AppState.Starting -> CircularProgressIndicator(Modifier.align(Alignment.Center))
                    is AppState.SignedOut -> {
                        BackHandler(enabled = s.invitation != null) { controller.dismissInvitation() }
                        val invitation = s.invitation
                        if (invitation == null) SignedOutScreen(s, controller, platform) else InvitationScreen(invitation, s.message, null, controller)
                    }
                    is AppState.SignedIn -> {
                        BackHandler(enabled = s.invitation != null || s.screen != Screen.HOME) {
                            when {
                                s.invitation != null -> controller.dismissInvitation()
                                s.screen == Screen.CODE -> controller.closeCode()
                                s.gymId != null -> controller.chooseGym(s.gymId!!)
                            }
                        }
                        val invitation = s.invitation
                        when {
                            invitation != null -> InvitationScreen(invitation, s.message, s.me.user.email, controller)
                            s.screen == Screen.CODE -> CodeScreen(s, controller, platform)
                            s.screen == Screen.GYMS -> GymsScreen(s, controller)
                            else -> HomeScreen(s, controller)
                        }
                    }
                }
            }
        }
    }
}
