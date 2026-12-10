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
        versionCode = 1
        versionName = "1.0"
        // Change here if the API moves (HR can also edit it on the sign-in screen)
        buildConfigField("String", "DEFAULT_API", "\"https://thoughtflows-hrms-crm.onrender.com/api\"")
    }
    buildFeatures { buildConfig = true }
    buildTypes {
        release {
            isMinifyEnabled = false
            // Signed with the debug key so "Build APK" gives an installable file straight away
            signingConfig = signingConfigs.getByName("debug")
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
