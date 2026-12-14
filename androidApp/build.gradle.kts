plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
}

android {
    namespace = "app.gymrelay"
    compileSdk = 37

    defaultConfig {
        applicationId = "app.gymrelay"
        minSdk = 26
        targetSdk = 37
        versionCode = 1
        versionName = "0.1.0"

        // Where the app finds the service. The defaults reach a server running on the same Mac from the Android emulator
        // (10.0.2.2). For a real phone on the same Wi-Fi, build with:  -Pgymrelay.apiBaseUrl=http://<this Mac's address>:8787
        val apiBaseUrl = providers.gradleProperty("gymrelay.apiBaseUrl").orElse("http://10.0.2.2:8787").get()
        val dashboardUrl = providers.gradleProperty("gymrelay.dashboardUrl").orElse("http://10.0.2.2:3000").get()
        buildConfigField("String", "API_BASE_URL", "\"$apiBaseUrl\"")
        buildConfigField("String", "DASHBOARD_URL", "\"$dashboardUrl\"")
    }

    buildFeatures {
        buildConfig = true
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            // Signing for release builds is set up in the production-readiness milestone with a key owned by the
            // project; until then a release build is unsigned and cannot be installed. Never sign with a debug key.
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation(projects.composeApp)
    implementation(libs.androidx.activity.compose)
    implementation(libs.kotlinx.coroutines.android)
}
