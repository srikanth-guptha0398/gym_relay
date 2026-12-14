package app.gymrelay.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import app.gymrelay.shared.app.AppController
import app.gymrelay.shared.app.AppState

@Composable
fun SignedOutScreen(
    state: AppState.SignedOut,
    controller: AppController,
    platform: PlatformActions,
) {
    var email by rememberSaveable { mutableStateOf("") }
    var password by rememberSaveable { mutableStateOf("") }
    var pasted by rememberSaveable { mutableStateOf("") }

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 24.dp, vertical = 32.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Spacer(Modifier.height(24.dp))
        Text("GymRelay", style = MaterialTheme.typography.displaySmall, color = MaterialTheme.colorScheme.primary)
        Heading("Sign in", "Use the email your gym invited you with.")
        Banner(state.message)
        TextInput(email, { email = it }, "Email", keyboard = KeyboardType.Email, enabled = !state.busy)
        TextInput(password, { password = it }, "Password", password = true, imeAction = ImeAction.Done, onDone = { controller.signIn(email, password) }, enabled = !state.busy)
        PrimaryButton("Sign in", { controller.signIn(email, password) }, busy = state.busy)
        LinkButton("Forgot your password?") { if (email.isBlank()) controller.forgotPassword("") else controller.forgotPassword(email) }

        Spacer(Modifier.height(8.dp))
        HorizontalDivider()
        Spacer(Modifier.height(8.dp))
        Heading("Have an invitation?", "Your gym emailed you a link. Tap it, or paste it here.")
        TextInput(pasted, { pasted = it }, "Invitation link", keyboard = KeyboardType.Uri, imeAction = ImeAction.Go, onDone = { controller.openInvitation(pasted) })
        SecondaryButton("Open the invitation", { controller.openInvitation(pasted) })
    }
}
