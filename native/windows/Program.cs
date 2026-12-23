using Microsoft.ML.OnnxRuntime;
using Microsoft.ML.OnnxRuntime.Tensors;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Windows.AI.MachineLearning;
using System.Security.Cryptography;
using System.Text.Json;

namespace TravelStudio;

internal sealed class Program : Form {
    const string Page = "https://travel-studio.local/index.html";
    const string Kind = "travel-depth-v1";
    const int Side = 518, Plane = Side * Side;
    readonly string root = Path.Combine(AppContext.BaseDirectory, "assets");
    readonly WebView2 view = new() { Dock = DockStyle.Fill };
    readonly object gate = new();
    InferenceSession? session;
    readonly bool trace = Environment.GetCommandLineArgs().Contains("--profile");
    readonly HashSet<string> registered = new(StringComparer.OrdinalIgnoreCase);
    bool registrationFailed;
    string activeMode = "", policy = "", modelHash = "";
    string? fallback;
    bool busy;
    bool closed;

    [STAThread] static void Main() {
        ApplicationConfiguration.Initialize();
        Application.Run(new Program());
    }
    Program() {
        Text = "Travel Studio · Local";
        Width = 1280; Height = 850;
        Controls.Add(view);
        Shown += async (_, _) => {
            try { await Start(); }
            catch (Exception ex) { MessageBox.Show(this, ex.Message, Text); }
        };
        FormClosed += (_, _) => {
            lock (gate) { closed = true; ReleaseModel(); }
        };
    }
    static bool IsPage(string uri) => uri.Split('#')[0] == Page;

    async Task Start() {
        var data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                                "TravelStudioDepth", "WebView");
        await view.EnsureCoreWebView2Async(await CoreWebView2Environment.CreateAsync(null, data));
        var browser = view.CoreWebView2;
        browser.SetVirtualHostNameToFolderMapping("travel-studio.local", Path.Combine(root, "web"),
            CoreWebView2HostResourceAccessKind.DenyCors);
        browser.NavigationStarting += (_, e) => e.Cancel = !IsPage(e.Uri);
        browser.NewWindowRequested += (_, e) => e.Handled = true;
        try {
            // Register already installed providers only. Never fetch a driver or model.
            _ = OrtEnv.Instance();
            await ExecutionProviderCatalog.GetDefault().RegisterCertifiedAsync();
            foreach (var ep in OrtEnv.Instance().GetEpDevices()) {
                registered.Add(ep.HardwareDevice.Type.ToString());
                System.Diagnostics.Debug.WriteLine($"TravelDepth EP: {ep.EpName}, class {ep.HardwareDevice.Type}");
            }
        } catch (Exception) { registrationFailed = true; }
        if (File.Exists(Path.Combine(root,"depth.onnx")) && !Environment.GetCommandLineArgs().Contains("--web-only")) {
            await browser.AddScriptToExecuteOnDocumentCreatedAsync(
                "if(self===top && location.origin==='https://travel-studio.local') self.__travelDepthV1=true;");
            browser.WebMessageReceived += async (_, e) => {
                if (closed || !IsPage(e.Source)) return;
                if (busy) { browser.PostWebMessageAsString("!"); return; }
                busy = true;
                string reply;
                try {
                    var message = e.TryGetWebMessageAsString();
                    if (message.Length > 1_080_000) throw new InvalidDataException();
                    reply = await Task.Run(() => Predict(message));
                } catch (Exception) { reply = "!"; }
                finally { busy = false; }
                if (!closed && IsPage(browser.Source)) browser.PostWebMessageAsString(reply);
            };
        }
        browser.Navigate(Page);
    }

    void ReleaseModel() {
        if (session == null) return;
        if (trace) {
            try { System.Diagnostics.Debug.WriteLine(session.EndProfiling()); }
            catch (OnnxRuntimeException) { System.Diagnostics.Debug.WriteLine("TravelDepth trace unavailable"); }
        }
        session.Dispose(); session = null;
    }

    InferenceSession LoadModel(string mode, string? reason = null) {
        var bytes = File.ReadAllBytes(Path.Combine(root, "depth.onnx"));
        var sha = File.ReadAllText(Path.Combine(root, "depth.sha256")).Trim();
        if (!Convert.ToHexString(SHA256.HashData(bytes)).Equals(sha, StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException("Model digest mismatch");
        modelHash = sha.ToLowerInvariant();
        fallback = reason;
        policy = mode switch { "gpu" => "prefer-gpu", "cpu" => "cpu", _ => "prefer-npu" };
        if (policy != "cpu" && registrationFailed) {
            policy = "cpu"; fallback = "registration-failed";
        }
        if (policy != "cpu" && !registered.Contains(policy == "prefer-gpu" ? "GPU" : "NPU")) {
            if (mode is "auto" or "native" && registered.Contains("GPU")) policy = "prefer-gpu";
            else policy = "cpu";
            fallback = "provider-unavailable";
        }
        InferenceSession Create(string selected) {
            using var options = new SessionOptions();
            if (trace) {
                var dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "TravelStudioDepth", "Profiles");
                Directory.CreateDirectory(dir);
                options.ProfileOutputPathPrefix = Path.Combine(dir, $"depth-{Guid.NewGuid():N}");
                options.EnableProfiling = true;
            }
            if (selected != "cpu") options.SetEpSelectionPolicy(selected == "prefer-gpu"
                ? ExecutionProviderDevicePolicy.PREFER_GPU : ExecutionProviderDevicePolicy.PREFER_NPU);
            return new InferenceSession(bytes, options);
        }
        InferenceSession loaded;
        try { loaded = Create(policy); }
        catch (OnnxRuntimeException) when (policy != "cpu") {
            policy = "cpu"; fallback = "policy-failed"; loaded = Create(policy);
        }
        if (!loaded.InputMetadata.TryGetValue("pixel_values", out var input) || input.ElementType != typeof(float)
            || !input.Dimensions.SequenceEqual(new[] {1,3,Side,Side})
            || !loaded.OutputMetadata.TryGetValue("predicted_depth", out var output)
            || output.ElementType != typeof(float) || !output.Dimensions.SequenceEqual(new[] {1,Side,Side})) {
            loaded.Dispose(); throw new InvalidDataException();
        }
        return loaded;
    }

    string Predict(string body) {
        using var doc = JsonDocument.Parse(body);
        var json = doc.RootElement;
        var id = json.GetProperty("id").GetInt64();
        if (id < 1 || json.GetProperty("kind").GetString() != Kind) throw new InvalidDataException();
        var mode = json.GetProperty("mode").GetString();
        var shape = json.GetProperty("shape").GetString();
        var width = json.GetProperty("width").GetInt32();
        var height = json.GetProperty("height").GetInt32();
        if (mode is not ("auto" or "native" or "cpu" or "gpu" or "npu")
            || width is < 1 or > Side || height is < 1 or > Side
            || shape is not ("dynamic" or "square")) throw new InvalidDataException();
        if (shape == "dynamic" && (width <= 504 || height <= 504))
            return JsonSerializer.Serialize(new { kind = Kind, id, error = "shape-unsupported" });
        var rgb = json.GetProperty("rgb").GetBytesFromBase64();
        if (rgb.Length != Plane * 3 || !BitConverter.IsLittleEndian) throw new InvalidDataException();
        float[] mean = [.485f,.456f,.406f], std = [.229f,.224f,.225f];
        var pixels = new float[Plane * 3];
        for (int c = 0; c < 3; c++)
            for (int i = 0; i < Plane; i++)
                pixels[Plane*c+i] = (rgb[3*i+c] / 255f - mean[c]) / std[c];
        var tensor = new DenseTensor<float>(pixels, new[] {1,3,Side,Side}, false);
        var inputs = new[] { NamedOnnxValue.CreateFromTensor("pixel_values", tensor) };
        lock (gate) {
            if (closed) throw new ObjectDisposedException(nameof(Program));
            var timer = System.Diagnostics.Stopwatch.StartNew();
            if (activeMode != mode) { ReleaseModel(); activeMode = mode; }
            session ??= LoadModel(mode);
            long initMs = timer.ElapsedMilliseconds;
            timer.Restart();
            float[] Run(InferenceSession engine) {
                using var results = engine.Run(inputs);
                return results.Single().AsTensor<float>().ToArray();
            }
            float[] output;
            try { output = Run(session); }
            catch (OnnxRuntimeException) when (policy != "cpu") {
                ReleaseModel();
                var reopen = System.Diagnostics.Stopwatch.StartNew();
                session = LoadModel("cpu", "inference-failed");
                initMs += reopen.ElapsedMilliseconds;
                timer.Restart();
                output = Run(session);
            }
            long inferMs = timer.ElapsedMilliseconds;
            if (output.Length != Plane || !output.All(float.IsFinite)) throw new InvalidDataException();
            var bytes = new byte[Plane * 4];
            Buffer.BlockCopy(output, 0, bytes, 0, bytes.Length);
            return JsonSerializer.Serialize(new { kind = Kind, id, backend = "Windows ML", depth = bytes,
                provider = "WindowsML", policy, shape, initMs, inferMs, fallback, modelHash });
        }
    }
}
