package studio.travel.depth

import java.security.MessageDigest
import android.os.SystemClock
import com.google.ai.edge.litert.NpuCompatibilityChecker
import com.google.ai.edge.litert.Accelerator
import com.google.ai.edge.litert.BuiltinNpuAcceleratorProvider
import com.google.ai.edge.litert.Environment
import com.google.ai.edge.litert.CompiledModel

/** Creation, invocation and disposal stay on one thread, including GPU execution. */
internal class Lite(private val context: android.content.Context) : AutoCloseable {
    private val assets = context.assets
    private var env: Environment? = null
    private var current: Accelerator? = null
    private var model: CompiledModel? = null
    var sha: String? = null
        private set

    private fun verify() {
        if (sha != null) return
        val hash = MessageDigest.getInstance("SHA-256")
        assets.open("depth.tflite").use { stream ->
            val block = ByteArray(65536)
            while (true) {
                val n = stream.read(block)
                if (n <= 0) break
                hash.update(block, 0, n)
            }
        }
        val expected = assets.open("depth.sha256").bufferedReader().use { it.readText().trim() }
        require(hash.digest().joinToString("") { "%02x".format(it) } == expected)
        sha = expected
    }

    private fun vendor(): String = when {
        NpuCompatibilityChecker.Mediatek.isDeviceSupported() -> "NeuroPilot"
        NpuCompatibilityChecker.Qualcomm.isDeviceSupported() -> "QNN"
        else -> throw NativeFailure("unsupported-device")
    }

    private fun open(accelerator: Accelerator): CompiledModel {
        if (current != accelerator) close()
        model?.let { return it }
        if (accelerator == Accelerator.NPU) {
            val root = java.io.File(context.applicationInfo.nativeLibraryDir)
            val installed = when (vendor()) {
                "NeuroPilot" -> listOf("libneuronusdk_adapter.so","libneuronusdk_adapter.mtk.so").any { java.io.File(root,it).isFile }
                "QNN" -> listOf("libQnnSystem.so","libQnnHtp.so").all { java.io.File(root,it).isFile }
                else -> false
            }
            if (!installed) throw NativeFailure("runtime-unavailable")
            val environment = Environment.create(BuiltinNpuAcceleratorProvider(context))
            env = environment
            if (accelerator !in environment.getAvailableAccelerators())
                throw NativeFailure("provider-unavailable")
        }
        return CompiledModel.create(assets, "depth.tflite", CompiledModel.Options(accelerator), env)
            .also { model=it; current=accelerator }
    }

    fun run(input: FloatArray, mode: String): NativeRun {
        val start = SystemClock.elapsedRealtime()
        verify()
        val choices = when (mode) {
            "npu" -> listOf(Accelerator.NPU)
            "gpu" -> listOf(Accelerator.GPU)
            "native" -> listOf(Accelerator.NPU, Accelerator.GPU)
            else -> throw NativeFailure("unsupported-device")
        }
        var failure: String? = null
        // Reuse a successful automatic selection for the remaining regions.
        for (candidate in choices) {
            if (mode == "native" && candidate == Accelerator.NPU && current == Accelerator.GPU) {
                failure = "provider-unavailable"
                continue
            }
            var initialized = false
            try {
                val provider = if (candidate == Accelerator.NPU) vendor() else "LiteRT"
                val m = open(candidate)
                initialized = true
                val ready = SystemClock.elapsedRealtime()
                val buffers = m.createInputBuffers()
                try {
                    buffers.single().writeFloat(input)
                    val output = m.run(buffers)
                    try {
                        val depth = output.single().readFloat()
                        require(depth.size == PIXELS && depth.all { it.isFinite() })
                        return NativeRun(depth, "LiteRT", provider, if (candidate == Accelerator.NPU) "npu" else "gpu",
                            ready-start, SystemClock.elapsedRealtime()-ready, failure)
                    } finally { output.forEach { it.close() } }
                } finally { buffers.forEach { it.close() } }
            } catch (ex: NativeFailure) { failure = ex.reason }
              catch (_: Exception) { failure = if (initialized) "inference-failed" else "compile-failed" }
              catch (_: LinkageError) { failure = "runtime-unavailable" }
            close()
        }
        throw NativeFailure(failure ?: "lite-failed")
    }

    override fun close() {
        val old=model; model=null; current=null
        val environment=env; env=null
        try { old?.close() } finally { environment?.close() }
    }
}
