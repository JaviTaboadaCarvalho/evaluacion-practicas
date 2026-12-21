plugins {
    id("com.android.application")
}

android {
    namespace = "es.rumbo.practicas"
    compileSdk = 34

    defaultConfig {
        applicationId = "es.rumbo.practicas"
        minSdk = 24
        targetSdk = 34
        versionCode = 5
        versionName = "1.5"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_1_8
        targetCompatibility = JavaVersion.VERSION_1_8
    }
}
