import SwiftUI
import WebKit

// Add out/apple as a folder reference preserving web/, depth.mlpackage and depth.sha256.
@main
struct TravelStudioApp: App {
    var body: some Scene {
        #if os(macOS)
        Window("Travel Studio", id: "studio") {
            StudioView().frame(minWidth: 900, minHeight: 620)
        }
        #else
        WindowGroup {
            StudioView()
        }
        #endif
    }
}

@MainActor
private func makeStudioWebView() -> WKWebView {
    if let resources = Bundle.main.resourceURL,
       let host = try? TravelDepth(resources:resources.appendingPathComponent("apple", isDirectory:true)) {
        // The WKUserContentController holds the registered message handler strongly.
        return host.makeWebView()
    }
    let view = WKWebView()
    view.loadHTMLString("Travel Studio cannot open the local workspace.", baseURL:nil)
    return view
}

#if os(macOS)
private struct StudioView: NSViewRepresentable {
    func makeNSView(context: Context) -> WKWebView { makeStudioWebView() }
    func updateNSView(_ view: WKWebView, context: Context) {}
}
#else
private struct StudioView: UIViewRepresentable {
    func makeUIView(context: Context) -> WKWebView { makeStudioWebView() }
    func updateUIView(_ view: WKWebView, context: Context) {}
}
#endif
