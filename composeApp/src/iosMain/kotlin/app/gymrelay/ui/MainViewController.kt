package app.gymrelay.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.ComposeUIViewController

/**
 * The iOS entry point. iOS development is paused until there is an iPhone to test on (docs/decisions.md ADR-014), and the shared
 * member app needs secure storage that iOS does not have yet, so this says so plainly instead of starting a half-working app.
 */
fun MainViewController() =
    ComposeUIViewController {
        GymRelayTheme(null) {
            Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background), contentAlignment = Alignment.Center) {
                Text("GymRelay for iPhone is coming soon.", style = MaterialTheme.typography.titleLarge, modifier = Modifier.padding(32.dp))
            }
        }
    }
