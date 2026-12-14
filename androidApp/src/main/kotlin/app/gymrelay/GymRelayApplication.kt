package app.gymrelay

import android.app.Application
import android.util.Log
import app.gymrelay.shared.api.createApi
import app.gymrelay.shared.app.AppController
import app.gymrelay.shared.session.SessionStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob

/** Builds the app's long-lived pieces once, so a rotated screen or a new activity never loses the person's session. */
class GymRelayApplication : Application() {
    lateinit var controller: AppController
        private set

    private var started = false

    override fun onCreate() {
        super.onCreate()
        controller =
            AppController(
                api = createApi(BuildConfig.API_BASE_URL) { Log.w("GymRelay", it) },
                store = SessionStore(AndroidSecureStorage(this)),
                clock = { System.currentTimeMillis() / 1000 },
                scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate),
            )
    }

    /** Starts the controller the first time an activity asks; later activities reuse it. */
    fun startOnce() {
        if (!started) {
            started = true
            controller.start()
        }
    }
}
