package app.gymrelay.shared.branding

/** What the apps may do with a gym's brand colour: whether it is readable on the dark app, and which label colour to put on it. */
data class BrandColorCheck(
    val ok: Boolean,
    val onBackground: Double,
    val bestLabelContrast: Double,
    /** `#FFFFFF` or the app background, whichever reads better on the brand colour. */
    val labelColor: String,
)

object BrandColor {
    const val APP_BACKGROUND = "#0B0F14"
    private const val WHITE = "#FFFFFF"
    const val DEFAULT = "#4FD1C5"

    /** The same rule as the dashboard's (platform/packages/contracts/src/contrast.ts), with the same reference values. */
    fun check(hex: String): BrandColorCheck? {
        val colour = HexColor.parse(hex) ?: return null
        val background = HexColor.parse(APP_BACKGROUND) ?: return null
        val white = HexColor.parse(WHITE) ?: return null
        val onBackground = Contrast.ratio(colour, background)
        val withWhite = Contrast.ratio(colour, white)
        val useWhite = withWhite >= onBackground
        val best = if (useWhite) withWhite else onBackground
        return BrandColorCheck(
            ok = onBackground >= Contrast.AA_LARGE_OR_COMPONENT && best >= Contrast.AA_NORMAL_TEXT,
            onBackground = onBackground,
            bestLabelContrast = best,
            labelColor = if (useWhite) WHITE else APP_BACKGROUND,
        )
    }

    /** The colour to use: the gym's if it is readable, the app's own otherwise, so a bad colour can never hide text. */
    fun safe(hex: String): String = if (check(hex)?.ok == true) HexColor.parse(hex)?.canonical ?: DEFAULT else DEFAULT
}
