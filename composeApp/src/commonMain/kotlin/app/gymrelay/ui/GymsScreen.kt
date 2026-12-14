package app.gymrelay.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import app.gymrelay.shared.app.AppController
import app.gymrelay.shared.app.AppState

/** For someone who is a member of more than one gym. Each gym keeps its own colours, code and visits. */
@Composable
fun GymsScreen(
    state: AppState.SignedIn,
    controller: AppController,
) {
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 24.dp, vertical = 32.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Heading("Choose your gym", "You belong to more than one. You can switch at any time.")
        state.me.member.forEach { gym ->
            Surface(
                color = MaterialTheme.colorScheme.surface,
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.fillMaxWidth().heightIn(min = 72.dp).clip(RoundedCornerShape(16.dp)).clickable { controller.chooseGym(gym.gymId) },
            ) {
                Row(Modifier.padding(18.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                    Surface(color = parseColor(gym.primaryColor), shape = CircleShape, modifier = Modifier.size(18.dp)) {}
                    Column {
                        Text(gym.gymName, style = MaterialTheme.typography.titleMedium)
                        Text(gym.status, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }
        SecondaryButton("Sign out", { controller.signOut() })
    }
}
