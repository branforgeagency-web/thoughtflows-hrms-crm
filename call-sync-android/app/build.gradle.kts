plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.thoughtflows.callsync"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.thoughtflows.callsync"
        minSdk = 26
        targetSdk = 35
        versionCode = 3
        versionName = "1.2"
        // Change here if the API moves (HR can also edit it on the sign-in screen)
        buildConfigField("String", "DEFAULT_API", "\"https://th-4d1191cd725248e3af890a18660fba76.ecs.ap-south-1.on.aws/api\"")
    }
    buildFeatures { buildConfig = true }
    buildTypes {
        release {
            isMinifyEnabled = false
            // Signed with ThoughtFlows' own key: Build → Generate Signed App Bundle / APK → APK
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.work:work-runtime-ktx:2.10.0")
}
