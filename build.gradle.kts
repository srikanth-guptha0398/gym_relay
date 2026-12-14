plugins {
    alias(libs.plugins.android.application) apply false
    alias(libs.plugins.android.kmp.library) apply false
    alias(libs.plugins.kotlin.multiplatform) apply false
    alias(libs.plugins.kotlin.compose) apply false
    alias(libs.plugins.kotlin.serialization) apply false
    alias(libs.plugins.compose.multiplatform) apply false
}

// Safety guard (CLAUDE.md rule 3): on-device ("connected") tests install the app and can clear its data, so they may only
// ever run on the emulator. Every task whose name starts with "connected" is refused unless ANDROID_SERIAL names an
// emulator. Only emulators get "emulator-NNNN" serials, so a physical phone can never satisfy this check.
gradle.taskGraph.whenReady {
    val connected = allTasks.filter { it.name.startsWith("connected") }
    val serial = System.getenv("ANDROID_SERIAL").orEmpty()
    if (connected.isNotEmpty() && !serial.startsWith("emulator-")) {
        throw GradleException(
            "Refusing to run ${connected.first().path}: on-device tests are allowed only on the emulator. " +
                "Start the emulator and run with ANDROID_SERIAL=emulator-5554 (current value: '${serial.ifEmpty { "unset" }}').",
        )
    }
}
