import CoreML
import CryptoKit
import Foundation
import WebKit
#if os(macOS)
import AppKit
#endif

private let side = 518
private let plane = side * side
private let kind = "travel-depth-v1"
private enum Failure: Error { case invalid }
private struct Request: Decodable {
    let kind: String
    let id: Int
    let rgb: Data
    let mode: String
    let shape: String
    let width: Int
    let height: Int
}
private struct Response: Encodable {
    let id: Int
    let kind = "travel-depth-v1"
    let backend = "Core ML"
    let provider = "CoreML"
    let shape: String
    let policy: String
    let modelHash: String
    let initMs: Int
    let inferMs: Int
    let depth: Data
}

// This type is used only on the serial inference queue.
private final class DepthEngine {
    private let root: URL
    private var model: MLModel?
    private var compiledURL: URL?
    private var activePolicy = ""
    private var hash = ""
    deinit {
        model = nil
        if let url = compiledURL { try? FileManager.default.removeItem(at:url) }
    }
    init(root: URL) { self.root = root }

    private static func digest(_ data: Data) -> String {
        SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }
    private func compileVerified() throws -> URL {
        if let existing = compiledURL { return existing }
        let url = root.appendingPathComponent("depth.mlpackage", isDirectory: true)
        let fm = FileManager.default
        let names = try fm.subpathsOfDirectory(atPath: url.path)
        var records = [String]()
        for name in names {
            let dataURL = url.appendingPathComponent(name)
            let info = try dataURL.resourceValues(forKeys: [.isDirectoryKey,.isSymbolicLinkKey,.isRegularFileKey])
            guard info.isSymbolicLink != true else { throw Failure.invalid }
            if info.isDirectory == true { continue }
            guard info.isRegularFile == true else { throw Failure.invalid }
            let hash = Self.digest(try Data(contentsOf: dataURL, options: .mappedIfSafe))
            records.append(name + "\0" + hash + "\n")
        }
        let stamp = try String(contentsOf: root.appendingPathComponent("depth.sha256"), encoding: .utf8)
        guard !records.isEmpty, Self.digest(Data(records.sorted().joined().utf8)) ==
            stamp.trimmingCharacters(in: .whitespacesAndNewlines) else { throw Failure.invalid }
        let compiled = try MLModel.compileModel(at: url)
        compiledURL = compiled
        hash = stamp.trimmingCharacters(in: .whitespacesAndNewlines)
        return compiled
    }

    private func loadVerified(mode: String) throws -> MLModel {
        let config = MLModelConfiguration()
        let requested: String
        switch mode {
        case "auto", "native": requested = "all"; config.computeUnits = .all
        case "gpu": requested = "cpu-and-gpu"; config.computeUnits = .cpuAndGPU
        case "cpu": requested = "cpu"; config.computeUnits = .cpuOnly
        case "npu":
            if #available(iOS 16.0, macOS 13.0, *) {
                requested = "cpu-and-ane"
                config.computeUnits = .cpuAndNeuralEngine
            } else { throw Failure.invalid }
        default: throw Failure.invalid
        }
        if let loaded = model, requested == activePolicy { return loaded }
        model = nil
        let compiled = try compileVerified()
        let loaded = try MLModel(contentsOf: compiled, configuration: config)
        guard let constraint = loaded.modelDescription.inputDescriptionsByName["pixel_values"]?.multiArrayConstraint,
              constraint.shape.map({ $0.intValue }) == [1,3,side,side],
              constraint.dataType == .float32 else { throw Failure.invalid }
        self.activePolicy = requested
        self.model = loaded
        return loaded
    }

    func predict(_ body: String) throws -> String {
        let r = try JSONDecoder().decode(Request.self, from: Data(body.utf8))
        guard r.kind == kind, r.id > 0, r.rgb.count == plane * 3,
              (1...side).contains(r.width), (1...side).contains(r.height),
              r.shape == "square" || (r.shape == "dynamic" && min(r.width,r.height) > side-14)
              else { throw Failure.invalid }
        let start = ProcessInfo.processInfo.systemUptime
        let engine = try loadVerified(mode: r.mode)
        let initMs = Int((ProcessInfo.processInfo.systemUptime - start) * 1000)
        let x = try MLMultiArray(shape: [1,3,518,518], dataType: .float32)
        let mean: [Float] = [0.485,0.456,0.406]
        let std: [Float] = [0.229,0.224,0.225]
        let p = x.dataPointer.assumingMemoryBound(to: Float.self)
        let stride = x.strides.map { $0.intValue }
        for c in 0...2 {
            for i in 0..<plane { p[c*stride[1]+(i/side)*stride[2]+(i%side)*stride[3]] = (Float(r.rgb[3*i+c])/255 - mean[c]) / std[c] }
        }
        let provider = try MLDictionaryFeatureProvider(dictionary:["pixel_values": MLFeatureValue(multiArray: x)])
        let at = ProcessInfo.processInfo.systemUptime
        let output = try engine.prediction(from: provider)
        let inferMs = Int((ProcessInfo.processInfo.systemUptime - at) * 1000)
        guard let d = output.featureValue(for: "predicted_depth")?.multiArrayValue,
              d.dataType == .float32, d.shape.map({$0.intValue}) == [1,side,side] else { throw Failure.invalid }
        let q = d.dataPointer.assumingMemoryBound(to: Float.self)
        let sy = d.strides[1].intValue, sx = d.strides[2].intValue
        var values = [UInt32](repeating: 0, count: plane)
        for y in 0..<side {
            for x in 0..<side {
                let v = q[y*sy+x*sx]
                guard v.isFinite else { throw Failure.invalid }
                values[y*side+x] = v.bitPattern.littleEndian
            }
        }
        let result = Response(id:r.id, shape:r.shape, policy:activePolicy, modelHash:hash,
                              initMs:initMs, inferMs:inferMs, depth:values.withUnsafeBytes { Data($0) })
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.withoutEscapingSlashes]
        return String(decoding: try encoder.encode(result), as: UTF8.self)
    }
}

// Keep this object alive for the lifetime of the configured WKWebView.
@available(iOS 15.0, macOS 12.0, *)
public final class TravelDepth: NSObject, WKScriptMessageHandlerWithReply, WKNavigationDelegate, WKUIDelegate {
    private let queue = DispatchQueue(label:"studio.travel.depth", qos:.userInitiated)
    private let engine: DepthEngine
    private let web: LocalWeb
    private var busy = false
    public init(resources: URL) throws {
        self.engine = DepthEngine(root: resources)
        self.web = try LocalWeb(root: resources.appendingPathComponent("web", isDirectory:true))
        super.init()
    }

    @MainActor public func makeWebView(enableNative:Bool = true) -> WKWebView {
        let config = WKWebViewConfiguration()
        if enableNative { config.userContentController.addScriptMessageHandler(self, contentWorld:.page, name:"travelDepth") }
        let view = WKWebView(frame:.zero, configuration:config)
        view.navigationDelegate = self
        view.uiDelegate = self
        web.start { [weak view] home in
            DispatchQueue.main.async {
                if let home = home { view?.load(URLRequest(url:home)) }
                else { view?.loadHTMLString("Travel Studio cannot open the offline service.",baseURL:nil) }
            }
        }
        return view
    }

    private func allowed(_ url:URL?) -> Bool {
        guard let url = url else { return false }
        return url.absoluteString.components(separatedBy:"#")[0] == web.index.absoluteString
    }

    public func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(allowed(navigationAction.request.url) ? .allow : .cancel)
    }

    public func userContentController(_ userContentController: WKUserContentController,
                                      didReceive message: WKScriptMessage,
                                      replyHandler: @escaping (Any?, String?) -> Void) {
        guard !busy, message.frameInfo.isMainFrame, allowed(message.frameInfo.request.url),
              let body = message.body as? String, body.utf8.count <= 1_080_000 else {
            replyHandler(nil,"Unavailable")
            return
        }
        busy = true
        let local = engine
        queue.async {
            let answer = autoreleasepool { try? local.predict(body) }
            DispatchQueue.main.async {
                self.busy = false
                replyHandler(answer, answer == nil ? "Model unavailable" : nil)
            }
        }
    }

    #if os(macOS)
    public func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                        initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        guard frame.isMainFrame, let window = webView.window else { completionHandler(nil); return }
        let chooser = NSOpenPanel()
        chooser.allowsMultipleSelection = parameters.allowsMultipleSelection
        chooser.canChooseDirectories = false
        chooser.beginSheetModal(for: window) { r in completionHandler(r == .OK ? chooser.urls : nil) }
    }
    #endif
}
