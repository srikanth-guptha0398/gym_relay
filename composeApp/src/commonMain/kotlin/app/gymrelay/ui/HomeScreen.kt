package app.gymrelay.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import app.gymrelay.shared.app.AppController
import app.gymrelay.shared.app.AppState

@Composable
fun HomeScreen(
    state: AppState.SignedIn,
    controller: AppController,
) {
    val gym = state.gym
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 24.dp, vertical = 24.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        // The gym's own colour, as a band: members see their gym, not a generic app.
        Surface(color = MaterialTheme.colorScheme.primary, shape = RoundedCornerShape(20.dp), modifier = Modifier.fillMaxWidth()) {
            Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(gym?.gymName ?: "GymRelay", style = MaterialTheme.typography.headlineMedium, color = MaterialTheme.colorScheme.onPrimary)
                Text("Hello, ${state.me.user.displayName ?: "member"}", style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onPrimary)
            }
        }
        Banner(state.message)
        if (state.offline) Banner(app.gymrelay.shared.app.Message("You are offline. Your entry code still works.", isError = false))

        if (gym == null) {
            Heading("No gym yet", "This app is for gym members. Ask your gym to send you an invitation, then open the link on this phone.")
            SecondaryButton("Sign out", { controller.signOut() })
            return@Column
        }

        when (gym.status) {
            "active" -> PrimaryButton("Show my entry code", { controller.openCode() })
            else -> Banner(app.gymrelay.shared.app.Message("Your membership is ${gym.status}. Please speak to the front desk.", isError = true))
        }

        Surface(color = MaterialTheme.colorScheme.surface, shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth()) {
            Column(Modifier.padding(20.dp)) {
                Text("Your visits", style = MaterialTheme.typography.titleMedium)
                Spacer(Modifier.height(8.dp))
                val attendance = state.attendance
                if (attendance == null) {
                    Text(if (state.offline) "Not available offline." else "Loading…", color = MaterialTheme.colorScheme.onSurfaceVariant)
                } else {
                    LabelledRow("This month", attendance.thisMonth.toString())
                    if (attendance.recentDates.isNotEmpty()) LabelledRow("Last visit", attendance.recentDates.first())
                }
            }
        }

        if (state.me.member.size > 1) SecondaryButton("Switch gym", { controller.showGyms() })
        SecondaryButton("Sign out", { controller.signOut() })
    }
}
