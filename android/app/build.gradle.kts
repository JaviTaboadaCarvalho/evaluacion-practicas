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
        versionCode = 17
        versionName = "2.4.2"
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
