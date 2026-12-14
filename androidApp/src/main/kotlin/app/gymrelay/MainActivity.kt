package app.gymrelay

import android.content.Intent
import android.graphics.Color
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import app.gymrelay.ui.GymRelayApp

class MainActivity : ComponentActivity() {
    private val app get() = application as GymRelayApplication

    private val askLocalNetwork = registerForActivityResult(ActivityResultContracts.RequestPermission()) { app.controller.refresh() }

    override fun onCreate(savedInstanceState: Bundle?) {
        // The app is dark whatever the phone's setting is, so the system bars always use light icons.
        enableEdgeToEdge(statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT), navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT))
        super.onCreate(savedInstanceState)
        allowLocalNetworkInDevelopment()
        // A tapped invitation link opens the app here; the controller holds it until startup has finished.
        if (savedInstanceState == null) openLink(intent)
        app.startOnce()
        setContent { GymRelayApp(app.controller, AndroidPlatform(this, BuildConfig.DASHBOARD_URL)) }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        openLink(intent)
    }

    override fun onResume() {
        super.onResume()
        app.controller.refresh()
    }

    private fun openLink(intent: Intent?) {
        // A task restored from the recent-apps list is handed its original link again; that link was already dealt with.
        if (intent == null || intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
        val link = intent.takeIf { it.action == Intent.ACTION_VIEW }?.dataString ?: return
        app.controller.openInvitation(link)
    }

    /**
     * Development builds talk to a server on a private network (this Mac), which Android 17 allows only with a permission the
     * person grants. Release builds do not declare it and never ask.
     */
    private fun allowLocalNetworkInDevelopment() {
        if (!BuildConfig.DEBUG || Build.VERSION.SDK_INT < LOCAL_NETWORK_API) return
        if (checkSelfPermission(LOCAL_NETWORK) != PackageManager.PERMISSION_GRANTED) askLocalNetwork.launch(LOCAL_NETWORK)
    }

    private companion object {
        const val LOCAL_NETWORK = "android.permission.ACCESS_LOCAL_NETWORK"
        const val LOCAL_NETWORK_API = 37
    }
}
