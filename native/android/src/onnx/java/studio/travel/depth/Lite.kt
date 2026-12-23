package studio.travel.depth

// No LiteRT payload, driver dispatch or vendor binaries in this build.
internal class Lite(@Suppress("UNUSED_PARAMETER") context: android.content.Context) : AutoCloseable {
    val sha: String? = null
    @Suppress("UNUSED_PARAMETER")
    fun run(input: FloatArray, mode: String): NativeRun = throw NativeFailure("model-missing")
    override fun close() {}
}
