plugins {
    alias(libs.plugins.android.application)
}

// 릴리스 서명 키: 내 모든 앱이 같은 키를 쓴다(그래야 앱 허브에서 업데이트가 이어진다).
// 값은 저장소가 아니라 사용자 gradle.properties(%USERPROFILE%\.gradle\gradle.properties)에 둔다.
val releaseStoreFile = providers.gradleProperty("ISEOHYUN_RELEASE_STORE_FILE").orNull

android {
    namespace = "com.iseohyun.plans"
    compileSdk {
        version = release(37)
    }

    defaultConfig {
        applicationId = "com.iseohyun.plans"
        minSdk = 26
        targetSdk = 37
        versionCode = 2
        versionName = "0.1.0"
    }

    signingConfigs {
        if (releaseStoreFile != null) {
            create("release") {
                storeFile = file(releaseStoreFile)
                storePassword = providers.gradleProperty("ISEOHYUN_RELEASE_STORE_PASSWORD").get()
                keyAlias = providers.gradleProperty("ISEOHYUN_RELEASE_KEY_ALIAS").get()
                keyPassword = providers.gradleProperty("ISEOHYUN_RELEASE_KEY_PASSWORD").get()
            }
        }
    }

    buildTypes {
        release {
            optimization {
                enable = false
            }
            if (releaseStoreFile != null) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_11
        targetCompatibility = JavaVersion.VERSION_11
    }
    buildFeatures {
        buildConfig = true
    }
}

dependencies {
    implementation(libs.androidx.activity)
    implementation(libs.androidx.core)
    implementation(libs.androidx.webkit)
    // 지하에서도 Wi-Fi · 기지국 위치를 섞어 받는다
    implementation(libs.play.location)
    // play-services가 끌어오는 옛 fragment는 권한 · 파일 창의 답을 받지 못한다
    implementation(libs.androidx.fragment)
}
