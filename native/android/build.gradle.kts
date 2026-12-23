plugins {
    id("com.android.application") version "8.13.2"
    id("org.jetbrains.kotlin.android") version "2.3.0"
}
val withLite = providers.gradleProperty("travelLite").orNull == "1"
android {
    namespace = "studio.travel.depth"
    compileSdk = 36
    defaultConfig {
        applicationId = "studio.travel.depth"
        minSdk = 31
        targetSdk = 36
        versionCode = 10600
        versionName = "1.6.0-dev.1"
        ndk { abiFilters.add("arm64-v8a") }
    }
    buildTypes { getByName("debug") { applicationIdSuffix = ".preview16" } }
    sourceSets["main"].assets.srcDir("../out/android")
    sourceSets["main"].java.srcDir(if (withLite) "src/lite/java" else "src/onnx/java")
    packaging { jniLibs { useLegacyPackaging = true } }
    androidResources { noCompress += listOf("tflite", "onnx", "wasm") }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
kotlin { jvmToolchain(17) }
dependencies {
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("com.microsoft.onnxruntime:onnxruntime-android:1.23.2")
    if (withLite) {
        implementation("com.google.ai.edge.litert:litert:2.3.0")
        implementation("com.google.ai.edge.litert:litert-gpu:2.3.0")
        implementation("com.google.ai.edge.litert:litert-npu-runtime-mediatek:2.3.0")
        implementation("com.google.ai.edge.litert:litert-npu-runtime-qualcomm:2.3.0")
    }
}
