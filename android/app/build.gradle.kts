plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

android {
    namespace = "com.yoshi507.nexusai"
    compileSdk = 35
    defaultConfig {
        applicationId = "com.yoshi507.nexusai"
        minSdk = 26
        targetSdk = 35
        // Keep versionName in step with ../package.json (checked in CI).
        versionCode = 130
        versionName = "1.3.0"
    }
    signingConfigs {
        create("release") {
            val ks = System.getenv("NEXUS_KEYSTORE")
            if (!ks.isNullOrBlank()) {
                storeFile = file(ks)
                storePassword = System.getenv("NEXUS_STORE_PASSWORD")
                keyAlias = System.getenv("NEXUS_KEY_ALIAS") ?: "nexusai"
                keyPassword = System.getenv("NEXUS_KEY_PASSWORD")
            }
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = false
            // Release builds are signed only with the stable key from the
            // environment. CI fails before this point if the secrets are
            // missing, so a release can never silently fall back to an
            // ephemeral/debug key (which would break install-over updates).
            if (!System.getenv("NEXUS_KEYSTORE").isNullOrBlank()) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
    }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures { compose = true; buildConfig = true }
    packaging { resources.excludes += "/META-INF/{AL2.0,LGPL2.1}" }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2024.12.01")
    implementation(composeBom)
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-graphics")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
