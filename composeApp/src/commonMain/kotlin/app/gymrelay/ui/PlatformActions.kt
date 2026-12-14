package app.gymrelay.ui

/** The few things the screens need from the operating system. Android implements them; iOS will when its work resumes. */
interface PlatformActions {
    /** Opens a web address in the browser (password reset, the gym's help pages). */
    fun openUrl(url: String)

    /** Makes the screen as bright as it goes while the entry code is showing, so the front desk can scan it. */
    fun setFullBrightness(enabled: Boolean)

    /** The web address of the dashboard, used for "forgot password". */
    val dashboardUrl: String
}
