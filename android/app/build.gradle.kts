plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val studyLaunchUrl: String = (project.findProperty("STUDYLAUNCH_URL") as String?)
    ?.takeIf { it.isNotBlank() }
    ?: "https://example.com"

android {
    namespace = "com.studylaunch.app"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.studylaunch.app"
        minSdk = 24
        targetSdk = 34
        versionCode = 1
        versionName = "1.0.0"
        buildConfigField("String", "STUDYLAUNCH_URL", "\"$studyLaunchUrl\"")
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
}
