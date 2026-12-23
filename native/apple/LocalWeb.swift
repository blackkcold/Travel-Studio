import Foundation
import Network

// A normal same-origin loopback document keeps module workers and SubtleCrypto
// available. There is no HTTP endpoint for the depth model or for user files.
final class LocalWeb {
    private let worker = DispatchQueue(label: "studio.travel.static")
    private let endpoint: NWListener
    private let root: URL
    private let prefix: String
    private static let address = "127.0.0.1"
    private static let port: UInt16 = 41731
    private static let host = "\(address):\(port)"
    private static let loopback = IPv4Address(address)!
    let index: URL

    init(root: URL) throws {
        self.root = root.resolvingSymlinksInPath()
        let token = "/\(UUID().uuidString)/"
        prefix = token
        index = URL(string: "http://\(Self.host)\(token)index.html")!
        let tcp = NWParameters.tcp
        let port = NWEndpoint.Port(rawValue: Self.port)!
        tcp.requiredInterfaceType = .loopback
        tcp.requiredLocalEndpoint = .hostPort(host: .ipv4(Self.loopback), port: port)
        endpoint = try NWListener(using: tcp, on: port)
    }

    deinit { endpoint.cancel() }

    func start(ready: @escaping (URL?) -> Void) {
        endpoint.stateUpdateHandler = { [weak self] state in
            guard let self = self else { return }
            switch state {
            case .ready: ready(self.index)
            case .failed: ready(nil)
            default: break
            }
        }
        endpoint.newConnectionHandler = { [weak self] c in
            guard let self = self, case .hostPort(host: .ipv4(let ip), port: _) = c.endpoint,
                  ip == Self.loopback else { c.cancel(); return }
            c.start(queue:self.worker)
            self.worker.asyncAfter(deadline: .now() + 20) { [weak c] in c?.cancel() }
            self.receive(c, data:Data())
        }
        endpoint.start(queue:worker)
    }

    private func receive(_ c: NWConnection, data: Data) {
        c.receive(minimumIncompleteLength:1, maximumLength:8192) { [weak self] bytes, _, end, error in
            guard let self = self, error == nil, let bytes = bytes else { c.cancel();return }
            let request = data + bytes
            guard request.count <= 16384 else { c.cancel();return }
            if let at = request.range(of: Data("\r\n\r\n".utf8)) {
                let header = String(decoding:request[..<at.lowerBound], as: UTF8.self)
                self.reply(c,header:header)
            } else if end { c.cancel() }
            else { self.receive(c,data:request) }
        }
    }

    private func reply(_ c: NWConnection, header: String) {
        let lines = header.components(separatedBy:"\r\n")
        let parts = lines[0].split(separator:" ")
        guard parts.count == 3, parts[0] == "GET" || parts[0] == "HEAD",
              lines.dropFirst().filter({ $0.lowercased().hasPrefix("host:") }).map({
                  String($0.dropFirst(5)).trimmingCharacters(in: .whitespaces)
              }) == [Self.host],
              let path = String(parts[1].prefix(while: { $0 != "?" })).removingPercentEncoding,
              path.hasPrefix(prefix), !path.contains("\0"), !path.contains("\\"),
              !path.split(separator:"/").contains("..")
        else { c.cancel();return }
        let file = root.appendingPathComponent(String(path.dropFirst(prefix.count))).standardizedFileURL.resolvingSymlinksInPath()
        let types = ["js":"text/javascript", "mjs":"text/javascript", "wasm":"application/wasm",
                     "css":"text/css", "html":"text/html", "json":"application/json", "woff2":"font/woff2",
                     "webp":"image/webp", "svg":"image/svg+xml", "jpg":"image/jpeg", "png":"image/png"]
        let mime = types[file.pathExtension] ?? "application/octet-stream"
        let body = file.path.hasPrefix(root.path + "/") ? (try? Data(contentsOf:file, options:.mappedIfSafe)) : nil
        let status = body == nil ? "404 Not Found" : "200 OK"
        let fields = ["HTTP/1.1 \(status)", "Content-Type: \(mime)", "Content-Length: \(body?.count ?? 0)",
                      "Connection: close", "Cache-Control: no-store", "Referrer-Policy: no-referrer",
                      "X-Content-Type-Options: nosniff", "X-Frame-Options: DENY",
                      "Cross-Origin-Resource-Policy: same-origin", "", ""]
        var packet = Data(fields.joined(separator:"\r\n").utf8)
        if parts[0] == "GET", let bytes = body { packet.append(bytes) }
        c.send(content:packet, completion:.contentProcessed { _ in c.cancel() })
    }
}
