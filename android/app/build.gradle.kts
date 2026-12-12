// The app holds the site's own page (compass/index.html), copied in at build time,
// so the calculator and the market data work without a connection.
import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val siteAssets = layout.buildDirectory.dir("generated/site-assets")
val copySite by tasks.registering(Copy::class) {
    from(rootProject.file("../compass/index.html"))
    into(siteAssets)
}

// Release signing comes only from the environment (GitHub secrets), never from the repository.
val signing = Properties().apply {
    System.getenv("CALC_KEYSTORE")?.let { setProperty("storeFile", it) }
    System.getenv("CALC_KEYSTORE_PASSWORD")?.let { setProperty("storePassword", it) }
    System.getenv("CALC_KEY_ALIAS")?.let { setProperty("keyAlias", it) }
    System.getenv("CALC_KEY_PASSWORD")?.let { setProperty("keyPassword", it) }
}

android {
    namespace = "com.hopetohelp.calc"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.hopetohelp.calc"
        minSdk = 23
        targetSdk = 36
        versionCode = 1
        versionName = "1.0.0"
    }

    signingConfigs {
        if (signing.size == 4) create("release") {
            storeFile = file(signing.getProperty("storeFile"))
            storePassword = signing.getProperty("storePassword")
            keyAlias = signing.getProperty("keyAlias")
            keyPassword = signing.getProperty("keyPassword")
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfigs.findByName("release")?.let { signingConfig = it }
        }
    }

    buildFeatures.buildConfig = true
    sourceSets["main"].assets.srcDir(siteAssets)

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

tasks.named("preBuild") { dependsOn(copySite) }

kotlin {
    jvmToolchain(21)
    compilerOptions.jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
}

dependencies {
    implementation("androidx.activity:activity-ktx:1.11.0")
    implementation("androidx.webkit:webkit:1.14.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
