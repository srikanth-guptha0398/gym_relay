package app.gymrelay.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import app.gymrelay.shared.app.AppController
import app.gymrelay.shared.app.InvitationUi
import app.gymrelay.shared.app.Message

/** An invitation the person opened: what it is for, and the short form to accept it (or a clear reason it cannot be used). */
@Composable
fun InvitationScreen(
    invitation: InvitationUi,
    message: Message?,
    signedInEmail: String?,
    controller: AppController,
) {
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 24.dp, vertical = 32.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        Spacer(Modifier.height(16.dp))
        when (invitation) {
            InvitationUi.Looking -> {
                Heading("Checking your invitation…")
                CircularProgressIndicator()
            }
            is InvitationUi.Invalid -> {
                Heading("This invitation cannot be used")
                Text(invitation.text, style = MaterialTheme.typography.bodyLarge)
                SecondaryButton("Back", { controller.dismissInvitation() })
            }
            is InvitationUi.Ready -> Ready(invitation, message, signedInEmail, controller)
        }
    }
}

@Composable
private fun Ready(
    invitation: InvitationUi.Ready,
    message: Message?,
    signedInEmail: String?,
    controller: AppController,
) {
    var name by rememberSaveable { mutableStateOf("") }
    var password by rememberSaveable { mutableStateOf("") }
    val lookup = invitation.lookup
    Text(lookup.gymName, style = MaterialTheme.typography.displaySmall, color = MaterialTheme.colorScheme.primary)
    Heading("You are invited", "${lookup.gymName} has invited ${lookup.email} to join.")
    Banner(message)

    if (signedInEmail != null) {
        if (signedInEmail.equals(lookup.email, ignoreCase = true)) {
            Text("You are signed in as $signedInEmail.", style = MaterialTheme.typography.bodyLarge)
            PrimaryButton("Join ${lookup.gymName}", { controller.acceptInvitationWhileSignedIn() }, busy = invitation.accepting)
        } else {
            Text("This invitation is for ${lookup.email}, but you are signed in as $signedInEmail. Sign out, then open the invitation again.", style = MaterialTheme.typography.bodyLarge)
            SecondaryButton("Sign out", { controller.signOut() })
        }
    } else if (invitation.needsSignIn) {
        Text("You already have an account with this address. Sign in and you will be added to the gym.", style = MaterialTheme.typography.bodyLarge)
        PrimaryButton("Go to sign in", { controller.dismissInvitationKeepingPending() })
    } else {
        TextInput(name, { name = it }, "Your name", enabled = !invitation.accepting)
        TextInput(password, { password = it }, "Choose a password (10 or more characters)", password = true, imeAction = ImeAction.Done, onDone = { controller.acceptInvitation(name, password) }, enabled = !invitation.accepting)
        PrimaryButton("Create my account", { controller.acceptInvitation(name, password) }, busy = invitation.accepting)
    }
    LinkButton("Cancel") { controller.dismissInvitation() }
}
