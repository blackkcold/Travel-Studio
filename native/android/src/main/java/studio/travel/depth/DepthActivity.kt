package studio.travel.depth

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.os.SystemClock
import android.os.Trace
import android.util.Base64
import android.webkit.*
import android.view.WindowInsets
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OnnxJavaType
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import ai.onnxruntime.providers.NNAPIFlags
import java.util.EnumSet
import java.nio.channels.FileChannel
import java.nio.FloatBuffer
import org.json.JSONObject
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.security.MessageDigest
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

private const val ORIGIN = "https://appassets.androidplatform.net"
private const val INDEX = "$ORIGIN/assets/web/index.html"
private const val KIND = "travel-depth-v1"
internal const val PIXELS = 518 * 518

/** Reference offline WebView host. Only the packaged index may call the bridge. */
class DepthActivity : Activity() {
    private lateinit var view: WebView
    private val queue = Executors.newSingleThreadExecutor()
    private val busy = AtomicBoolean(false)
    private val engine by lazy { LocalModel(applicationContext) }
    private val downloads = DocumentSave(this)
    private var upload: ValueCallback<Array<Uri>>? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val local = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this)).build()
        view = WebView(this)
        // Android 15+ draws edge-to-edge. Keep controls clear of cutouts, bars and IME.
        if (android.os.Build.VERSION.SDK_INT >= 35) {
            view.setOnApplyWindowInsetsListener { v, insets ->
                val safe = insets.getInsets(WindowInsets.Type.systemBars() or
                    WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
                v.setPadding(safe.left, safe.top, safe.right, safe.bottom)
                WindowInsets.CONSUMED
            }
        }
        view.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
        }
        view.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest) =
                r.url.toString().substringBefore('#') != INDEX

            override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse {
                if (r.url.toString().startsWith("$ORIGIN/assets/web/")) {
                    val response = local.shouldInterceptRequest(r.url)
                    if (response != null) {
                        if (r.url.path?.endsWith(".wasm") == true) response.mimeType = "application/wasm"
                        if (r.url.path?.endsWith(".mjs") == true) response.mimeType = "text/javascript"
                        return response
                    }
                }
                return WebResourceResponse("text/plain", "UTF-8", 404, "Offline", emptyMap(), null)
            }
        }
        view.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(v: WebView, cb: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                upload?.onReceiveValue(null)
                upload = cb
                return try {
                    startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "*/*"
                        putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.mode == FileChooserParams.MODE_OPEN_MULTIPLE)
                    }, 13)
                    true
                } catch (_: Exception) { upload = null; false }
            }
        }
        val native = getPreferences(MODE_PRIVATE).getBoolean("native", true)
        if (native && WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(view, "TravelDepthNative", setOf(ORIGIN)) { v, message, origin, main, reply ->
                if (!main || origin.toString().trimEnd('/') != ORIGIN || v.url?.substringBefore('#') != INDEX)
                    return@addWebMessageListener
                val body = message.data ?: return@addWebMessageListener
                if (body.length > 1_080_000 || !busy.compareAndSet(false, true)) {
                    reply.postMessage("!"); return@addWebMessageListener
                }
                queue.execute {
                    val response = try { engine.predict(body) }
                    catch (_: Exception) { "!" }
                    catch (_: LinkageError) { "!" }
                    finally { busy.set(false) }
                    runOnUiThread {
                        if (!isDestroyed && !isFinishing) runCatching { reply.postMessage(response) }
                    }
                }
            }
        }
        downloads.attach(view)
        setContentView(view)
        view.loadUrl(INDEX)
    }

    // Native inference is optional. The mode is changed only after confirmation.
    @Deprecated("Android 12 compatible host navigation")
    override fun onBackPressed() {
        if (downloads.active) return
        val prefs = getPreferences(MODE_PRIVATE)
        val active = prefs.getBoolean("native", true)
        android.app.AlertDialog.Builder(this)
            .setTitle("Travel Studio")
            .setMessage("切换模式会重新加载页面，请先保存编辑。")
            .setPositiveButton(if (active) "切换至网页推理" else "启用原生推理") { _, _ ->
                prefs.edit().putBoolean("native", !active).apply()
                recreate()
            }
            .setNeutralButton("退出") { _, _ -> finish() }
            .setNegativeButton("取消", null).show()
    }

    @Deprecated("Uses the framework document picker")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == SAVE) downloads.selected(if (resultCode == RESULT_OK) data?.data else null)
        if (requestCode == 13) {
            val files = if (resultCode == RESULT_OK) {
                data?.clipData?.let { clip -> Array(clip.itemCount) { clip.getItemAt(it).uri } }
                    ?: data?.data?.let { arrayOf(it) }
            } else null
            upload?.onReceiveValue(files?.filter { it.scheme == "content" }?.toTypedArray())
            upload = null
        }
        super.onActivityResult(requestCode, resultCode, data)
    }
    override fun onDestroy() {
        upload?.onReceiveValue(null)
        downloads.close()
        view.destroy()
        queue.execute { engine.close() }
        queue.shutdown()
        super.onDestroy()
    }
}

internal data class NativeRun(
    val depth: FloatArray, val backend: String, val provider: String, val policy: String,
    val initMs: Long, val inferMs: Long, val fallback: String? = null
)
internal class NativeFailure(val reason: String) : Exception(reason)

private const val MODEL = "web/models/depth-anything-v2-small-uint8.onnx"
private const val SHA = "fcf51f1b230362b28690bb9d1809bf0431f29cad20534e3f589bd7285547f20d"

/** All native sessions are owned by the same serial queue. */
private class LocalModel(private val context: android.content.Context) : AutoCloseable {
    private var session: OrtSession? = null
    private var lite: Lite? = null
    private val hasLite = context.assets.list("")?.contains("depth.tflite") == true
    // Automatic NNAPI selection is disabled from Android 15. An explicit NPU
    // diagnostic can still request the legacy driver if a vendor library is absent.
    private var legacy = android.os.Build.VERSION.SDK_INT < 35
    private var selectedLegacy = false
    private val liteRetryAt = mutableMapOf<String, Long>()

    private fun load(env: OrtEnvironment, nnapi: Boolean): OrtSession {
        val model = context.assets.openFd(MODEL).use { fd ->
            require(fd.length == 27_258_801L)
            java.io.FileInputStream(fd.fileDescriptor).use { stream ->
                stream.channel.map(FileChannel.MapMode.READ_ONLY, fd.startOffset, fd.length)
            }
        }
        val hash = MessageDigest.getInstance("SHA-256")
        hash.update(model.duplicate())
        require(hash.digest().joinToString("") { "%02x".format(it) } == SHA)
        OrtSession.SessionOptions().use { opts ->
            opts.setIntraOpNumThreads((Runtime.getRuntime().availableProcessors() / 2).coerceIn(1, 3))
            if (nnapi) opts.addNnapi(EnumSet.of(NNAPIFlags.CPU_DISABLED))
            return env.createSession(model, opts)
        }
    }

    private fun infer(input: FloatArray, w: Int, h: Int, nnapi: Boolean, fallback: String? = null): NativeRun {
        val start = SystemClock.elapsedRealtime()
        if (selectedLegacy != nnapi) {
            session?.close(); session = null
            selectedLegacy = nnapi
        }
        val env = OrtEnvironment.getEnvironment()
        val active = session ?: load(env, nnapi).also { session = it }
        val initialized = SystemClock.elapsedRealtime()
        val shape = longArrayOf(1, 3, h.toLong(), w.toLong())
        OnnxTensor.createTensor(env, FloatBuffer.wrap(input), shape).use { image ->
            active.run(mapOf("pixel_values" to image)).use { output ->
                val depth = output.get("predicted_depth").get() as OnnxTensor
                require(depth.info.type == OnnxJavaType.FLOAT)
                require(depth.info.shape.contentEquals(longArrayOf(1,h.toLong(),w.toLong())))
                val values = FloatArray(w * h)
                depth.floatBuffer.get(values)
                require(values.all { it.isFinite() })
                val full = FloatArray(PIXELS)
                for (y in 0 until h) values.copyInto(full, y * 518, y * w, (y + 1) * w)
                return NativeRun(full, "Android ORT", if (nnapi) "NNAPI" else "ORT",
                    if (nnapi) "nnapi" else "cpu", initialized-start, SystemClock.elapsedRealtime()-initialized, fallback)
            }
        }
    }

    fun predict(body: String): String {
        val msg = JSONObject(body)
        val id = msg.getLong("id")
        require(msg.getString("kind") == KIND && id > 0)
        val rgb = Base64.decode(msg.getString("rgb"), Base64.NO_WRAP)
        require(rgb.size == PIXELS * 3)
        val w = msg.getInt("width")
        val h = msg.getInt("height")
        require(w in 1..518 && h in 1..518)
        fun pixels(width: Int, height: Int): FloatArray {
            val input = FloatArray(width * height * 3)
            val mean = floatArrayOf(.485f,.456f,.406f)
            val std = floatArrayOf(.229f,.224f,.225f)
            for (c in 0..2) for (y in 0 until height) for (x in 0 until width) {
                val v = (rgb[(518*y+x)*3+c].toInt() and 255) / 255f
                input[(height*c+y)*width+x] = (v - mean[c]) / std[c]
            }
            return input
        }
        val shape = msg.getString("shape")
        val mode = msg.getString("mode")
        require(shape in setOf("square","dynamic") && mode in setOf("auto","gpu","npu","cpu","native"))
        val cols = if (shape == "square") 518 else (w + 13) / 14 * 14
        val rows = if (shape == "square") 518 else (h + 13) / 14 * 14
        val square = cols == 518 && rows == 518
        fun failure(code: String) = JSONObject().put("kind", KIND).put("id", id).put("error",code).toString()
        if ((mode == "npu" || mode == "gpu") && !square) return failure("shape-unsupported")
        val input = pixels(cols, rows)
        // Use a different session only by explicit request. Unknown accelerators do not
        // change the default model. A failed provider preference is never reported as a hit.
        fun run(): NativeRun {
            var fallback: String? = null
            if (mode == "npu" || mode == "gpu" || (mode == "native" && square && hasLite)) {
                try {
                    if (!hasLite) throw NativeFailure("model-missing")
                    if (SystemClock.elapsedRealtime() < (liteRetryAt[mode] ?: 0L))
                        throw NativeFailure("native-cooldown")
                    return (lite ?: Lite(context).also { lite = it }).run(input, mode)
                } catch (ex: NativeFailure) {
                    if (mode == "gpu") throw ex
                    fallback = ex.reason
                } catch (_: Exception) {
                    if (mode == "gpu") throw NativeFailure("lite-failed")
                    fallback = "lite-failed"
                } catch (_: LinkageError) {
                    if (mode == "gpu") throw NativeFailure("runtime-unavailable")
                    fallback = "runtime-unavailable"
                }
                // Avoid re-compiling a failed delegate for every tile of the same photo.
                if (hasLite && fallback != "native-cooldown")
                    liteRetryAt[mode] = SystemClock.elapsedRealtime() + 30_000
            }
            // NNAPI cannot guarantee NPU placement. Return the actual framework,
            // CPU_DISABLED policy and original LiteRT error. Never relabel it as NPU.
            if (mode == "npu") return try { infer(input, cols, rows, true, fallback) }
                catch (_: Exception) { throw NativeFailure("nnapi-failed") }
            val nnapi = mode == "auto" && legacy
            return try { infer(input, cols, rows, nnapi, fallback) }
            catch (ex: Exception) {
                if (!nnapi) throw ex
                legacy = false
                infer(input, cols, rows, false, "nnapi-failed")
            }
        }
        Trace.beginSection("TravelDepth/$mode/$shape")
        val r = try { run() } catch (ex: NativeFailure) { return failure(ex.reason) }
            catch (_: Exception) { return failure("inference-failed") }
            catch (_: LinkageError) { return failure("runtime-unavailable") }
            finally { Trace.endSection() }
        val bytes = ByteBuffer.allocate(PIXELS * 4).order(ByteOrder.LITTLE_ENDIAN)
        bytes.asFloatBuffer().put(r.depth)
        return JSONObject().put("kind", KIND).put("id", id).put("backend", r.backend)
            .put("provider",r.provider).put("policy",r.policy).put("shape",shape)
            .put("modelHash",if (r.backend == "LiteRT") lite?.sha else SHA)
            .put("initMs",r.initMs).put("inferMs",r.inferMs).put("fallback",r.fallback)
            .put("depth", Base64.encodeToString(bytes.array(), Base64.NO_WRAP)).toString().replace("\\/", "/")
    }

    override fun close() { session?.close(); lite?.close() }
}

private const val SAVE = 14
private const val CHUNK = 96 * 1024

// The app uses detached anchors, so a document-level click listener is insufficient.
// Keep one Blob alive while the picker is open and send one bounded chunk per ACK.
private const val SAVE_SCRIPT = """
(() => {
  if (self !== top || location.pathname !== '/assets/web/index.html' || !window.TravelSave) return;
  const original = HTMLAnchorElement.prototype.click, port = window.TravelSave;
  let active = false;
  async function send(url, name) {
    const blob = await (await fetch(url)).blob();
    const ask = body => new Promise((resolve, reject) => {
      port.onmessage = e => e.data === 'ok' ? resolve() : reject(new Error(e.data));
      port.postMessage(body);
    });
    try {
      await ask(JSON.stringify({name, size:blob.size}));
      for (let offset=0; offset<blob.size; offset+=98304) {
        const data = new Uint8Array(await blob.slice(offset, offset+98304).arrayBuffer());
        let text = '';
        for (let i=0; i<data.length; i+=8192) text+=String.fromCharCode(...data.subarray(i,i+8192));
        await ask('+'+btoa(text));
      }
    } catch (error) {
      if (error.message !== 'cancel') port.postMessage('!');
    } finally { port.onmessage=null; }
  }
  HTMLAnchorElement.prototype.click = function() {
    if (!this.download || !this.href.startsWith('blob:'+location.origin+'/')) return original.call(this);
    if (active) return alert('请等待当前文件保存完成。');
    active=true;
    send(this.href, this.download).catch(() => alert('无法读取导出文件。')).finally(() => {active=false;});
  };
})();
"""

private class DocumentSave(private val host: Activity) : AutoCloseable {
    private class Save(val size: Long, val reply: androidx.webkit.JavaScriptReplyProxy) {
        var stream: java.io.OutputStream? = null
        var remaining = size
        var ready = false
    }
    private val io = Executors.newSingleThreadExecutor()
    private var task: Save? = null
    val active get() = task != null
    private val mimes = mapOf(
        "png" to "image/png", "jpg" to "image/jpeg", "jpeg" to "image/jpeg", "webp" to "image/webp",
        "ply" to "application/octet-stream", "mp4" to "video/mp4", "webm" to "video/webm",
        "json" to "application/json", "travelstudio" to "application/octet-stream", "zip" to "application/zip"
    )

    fun attach(view: WebView) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) ||
            !WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            view.setDownloadListener { _,_,_,_,_ -> notice("请更新 Android System WebView 以保存导出文件。") }
            return
        }
        WebViewCompat.addWebMessageListener(view,"TravelSave",setOf(ORIGIN)) { v,msg,origin,main,reply ->
            if (!main || origin.toString().trimEnd('/') != ORIGIN || v.url?.substringBefore('#') != INDEX)
                return@addWebMessageListener
            val data = msg.data ?: return@addWebMessageListener
            val current = task
            if (current == null) {
                if (data == "!") return@addWebMessageListener
                try {
                    require(data.length <= 2048)
                    val input = JSONObject(data)
                    val name = input.getString("name").substringAfterLast('/').substringAfterLast('\\')
                        .filterNot { it.isISOControl() }.trim().takeLast(160)
                    val mime = mimes.getValue(name.substringAfterLast('.').lowercase())
                    val size = input.getLong("size")
                    require(size in 1..2_147_483_647L)
                    task = Save(size, reply)
                    host.startActivityForResult(Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = mime
                        putExtra(Intent.EXTRA_LOCAL_ONLY,true)
                        putExtra(Intent.EXTRA_TITLE,name)
                    }, SAVE)
                } catch (_: Exception) {
                    task = null
                    notice("无法创建文档，请检查导出格式、文件大小和文件管理器。")
                    reply.postMessage("cancel")
                }
            } else if (data == "!") {
                abort(current)
            } else if (current.ready && data.startsWith('+') && data.length <= 1 + CHUNK*4/3) {
                current.ready = false
                io.execute {
                    try {
                        val bytes = Base64.decode(data.substring(1), Base64.NO_WRAP)
                        require(bytes.size.toLong() == minOf(CHUNK.toLong(), current.remaining))
                        val stream = requireNotNull(current.stream)
                        stream.write(bytes)
                        current.remaining -= bytes.size
                        if (current.remaining == 0L) stream.close()
                        acknowledge(current)
                    } catch (_: Exception) { host.runOnUiThread { abort(current) } }
                }
            } else abort(current)
        }
        WebViewCompat.addDocumentStartJavaScript(view, SAVE_SCRIPT, setOf(ORIGIN))
    }

    fun selected(uri: Uri?) {
        val current = task ?: return
        if (uri == null || uri.scheme != "content") {
            task = null
            current.reply.postMessage("cancel")
            return
        }
        io.execute {
            try {
                current.stream = requireNotNull(host.contentResolver.openOutputStream(uri, "w"))
                acknowledge(current)
            } catch (_: Exception) { host.runOnUiThread { abort(current) } }
        }
    }

    private fun acknowledge(current: Save) {
        host.runOnUiThread {
            if (task !== current) return@runOnUiThread
            if (current.remaining == 0L) {
                task = null
                notice("文件已保存。")
            } else current.ready = true
            try { current.reply.postMessage("ok") }
            catch (_: Exception) { abort(current) }
        }
    }
    private fun notice(message: String) {
        android.widget.Toast.makeText(host, message, android.widget.Toast.LENGTH_LONG).show()
    }
    private fun abort(current: Save) {
        if (task !== current) return
        task = null
        io.execute { runCatching { current.stream?.close() } }
        runCatching { current.reply.postMessage("cancel") }
        notice("文件保存中断，请检查可用空间并移除不完整的文件。")
    }
    override fun close() {
        val current = task
        task = null
        io.execute { runCatching { current?.stream?.close() } }
        io.shutdown()
    }
}
