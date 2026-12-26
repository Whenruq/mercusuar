plugins {
    id("com.android.application")
}

android {
    namespace = "com.mercusuar.app"
    // SmartSpectra 3.5.0 AAR requires compileSdk 36.1 (minCompileSdk=36,
    // minCompileMinorSdk=1 in its aar-metadata.properties).
    compileSdk = 36
    compileSdkMinor = 1
    buildToolsVersion = "36.1.0"

    defaultConfig {
        applicationId = "com.mercusuar.app"
        minSdk = 28
        targetSdk = 36
        versionCode = 4
        versionName = "1.3"
        // The SDK ships arm64-v8a + x86_64 native libs; the target phone is
        // arm64, so ship only that ABI to keep the APK installable-sized.
        ndk {
            abiFilters += "arm64-v8a"
        }
    }

    // One persistent debug keystore outside the repo so updates install
    // over the previous version. v1/v2 were signed with different debug
    // keys and Android refused the update (see SIGNING-NOTE.md). The
    // keystore itself is never committed; debug passwords are the
    // standard Android defaults and can be overridden by env vars.
    signingConfigs {
        create("mercusuarDebug") {
            // Note: on the build VM Java user.home is /root while the
            // workspace home is /home/hatch, so check both locations.
            val ksCandidates = listOfNotNull(
                System.getenv("MERCUSUAR_DEBUG_KEYSTORE"),
                System.getProperty("user.home") + "/.config/mercusuar/debug.keystore",
                "/home/hatch/.config/mercusuar/debug.keystore",
            )
            val ksFile = ksCandidates.map { file(it) }.firstOrNull { it.exists() }
                ?: file(ksCandidates.first())
            if (ksFile.exists()) {
                storeFile = ksFile
                storePassword = System.getenv("MERCUSUAR_DEBUG_STOREPASS") ?: "android"
                keyAlias = System.getenv("MERCUSUAR_DEBUG_ALIAS") ?: "androiddebugkey"
                keyPassword = System.getenv("MERCUSUAR_DEBUG_KEYPASS") ?: "android"
            }
        }
    }

    buildTypes {
        debug {
            isMinifyEnabled = false
            val ksExists = listOfNotNull(
                System.getenv("MERCUSUAR_DEBUG_KEYSTORE"),
                System.getProperty("user.home") + "/.config/mercusuar/debug.keystore",
                "/home/hatch/.config/mercusuar/debug.keystore",
            ).any { file(it).exists() }
            if (ksExists) {
                signingConfig = signingConfigs.getByName("mercusuarDebug")
            }
        }
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    packaging {
        jniLibs {
            useLegacyPackaging = false
        }
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
            excludes += "META-INF/kotlin-project-structure-metadata.json"
            excludes += "*Main/**"
            excludes += "META-INF/**/NOTICE.txt"
            excludes += "META-INF/**/LICENSE.txt"
            excludes += "concurrentMain/**"
            excludes += "META-INF/androidx/annotation/annotation/LICENSE.txt"
            excludes += "nonJvmMain/**"
            excludes += "META-INF/androidx/lifecycle/lifecycle-common/LICENSE.txt"
            excludes += "nativeMain/**"
            excludes += "linuxMain/**"
            excludes += "commonMain/**"
        }
    }
}

dependencies {
    implementation("androidx.activity:activity-ktx:1.8.1")
    implementation("androidx.core:core-ktx:1.18.0")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.10.0")
    implementation("androidx.camera:camera-view:1.6.0")
    implementation("androidx.webkit:webkit:1.14.0")
    // Official Presage SmartSpectra Android SDK. No API key is bundled;
    // the player types their own key in the app on their phone.
    implementation("androidx.tracing:tracing-ktx:1.3.0")
    implementation("com.presagetech:smartspectra:3.5.0")
}
