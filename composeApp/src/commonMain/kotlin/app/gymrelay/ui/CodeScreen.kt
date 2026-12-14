package app.gymrelay.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import app.gymrelay.shared.app.AppController
import app.gymrelay.shared.app.AppState
import app.gymrelay.shared.app.CodePresentation
import app.gymrelay.shared.app.CodeUi
import app.gymrelay.shared.app.Message
import app.gymrelay.shared.qr.RotatingCode
import kotlinx.coroutines.delay

/** The entry code. It is made on the phone, changes every 30 seconds, and keeps working with no signal. */
@Composable
fun CodeScreen(
    state: AppState.SignedIn,
    controller: AppController,
    platform: PlatformActions,
) {
    // As bright as it goes while the code is up, so the front desk can scan it; restored on leaving.
    DisposableEffect(Unit) {
        platform.setFullBrightness(true)
        onDispose { platform.setFullBrightness(false) }
    }
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 24.dp, vertical = 24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(state.gym?.gymName ?: "", style = MaterialTheme.typography.titleLarge, color = MaterialTheme.colorScheme.primary)
        when (val code = state.code) {
            CodeUi.Idle, CodeUi.Loading -> {
                Spacer(Modifier.height(48.dp))
                CircularProgressIndicator()
                Text("Getting your code…")
            }
            is CodeUi.NotActive -> Banner(Message(code.text))
            is CodeUi.Failed -> Banner(Message(code.text))
            is CodeUi.Ready -> {
                if (code.offline) Banner(Message("You are offline. This code still works.", isError = false))
                Live(controller)
                Text("Show this to the front desk.", style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        Spacer(Modifier.height(8.dp))
        SecondaryButton("Close", { controller.closeCode() })
    }
}

@Composable
private fun Live(controller: AppController) {
    // Re-read the clock several times a second so the countdown and the change at each 30-second turn are on time.
    val shown: CodePresentation? by produceState<CodePresentation?>(initialValue = controller.codeNow()) {
        while (true) {
            value = controller.codeNow()
            delay(250)
        }
    }
    val code = shown
    if (code == null) {
        Banner(Message("This code cannot be shown right now. Close and open it again."))
        return
    }
    Column(Modifier.widthIn(max = 360.dp).fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(14.dp)) {
        QrCode(code.payload)
        LinearProgressIndicator(progress = { code.secondsLeft / RotatingCode.WINDOW_SECONDS.toFloat() }, modifier = Modifier.fillMaxWidth().height(8.dp))
        Text("New code in ${code.secondsLeft} s", style = MaterialTheme.typography.titleMedium)
    }
}
