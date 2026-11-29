import SwiftUI
import UIKit
import UniformTypeIdentifiers
import WebKit

private func infoString(_ key: String, _ fallback: String) -> String {
    guard let value = Bundle.main.object(forInfoDictionaryKey: key) as? String else { return fallback }
    return value
}

struct ShellWebView: UIViewRepresentable {
    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> WKWebView {
        let bridge = context.coordinator.bridge
        bridge.addons = Addons.create()

        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(BundleSchemeHandler(), forURLScheme: shellScheme)
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []

        let script = """
        window.__lightMobile = { present: true, platform: "ios" };
        window.lightMobile = (() => {
          const listeners = [];
          window.__lightMobileDispatch = (data) => listeners.forEach((cb) => cb({ data }));
          return {
            postMessage: (s) => window.webkit.messageHandlers.lightMobile.postMessage(s),
            addEventListener: (type, cb) => { if (type === "message") listeners.push(cb); },
            removeEventListener: (type, cb) => { const i = listeners.indexOf(cb); if (i >= 0) listeners.splice(i, 1); },
          };
        })();
        """
        config.userContentController.addUserScript(
            WKUserScript(source: script, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController.add(context.coordinator, name: "lightMobile")
        #if DEBUG
        config.userContentController.addUserScript(
            WKUserScript(source: consoleForwarder, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController.add(context.coordinator, name: "lightMobileLog")
        #endif

        let webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = context.coordinator
        webView.allowsBackForwardNavigationGestures = true
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        #if DEBUG
        if #available(iOS 16.4, *) { webView.isInspectable = true }
        #endif
        bridge.webView = webView
        Bridge.current = bridge
        bridge.capture = { [weak coordinator = context.coordinator] options, done in
            coordinator?.capture(options, done: done)
        }
        for addon in bridge.addons { addon.onCreate(webView: webView) }
        DeepLinks.shared.webView = webView
        let start = DeepLinks.shared.takePendingStart() ?? homePath()
        webView.load(URLRequest(url: URL(string: "\(shellOrigin)\(start)") ?? URL(string: "\(shellOrigin)/")!))
        return webView
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}

    final class Coordinator: NSObject, WKNavigationDelegate, WKScriptMessageHandler, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let bridge = Bridge()
        private var captureDone: ((Any?) -> Void)?

        func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = navigationAction.request.url else { return decisionHandler(.allow) }
            if url.scheme == shellScheme { return decisionHandler(.allow) }
            if navigationAction.targetFrame?.isMainFrame == false { return decisionHandler(.allow) }
            if ["about", "blob", "data"].contains(url.scheme ?? "") { return decisionHandler(.allow) }
            UIApplication.shared.open(url)
            decisionHandler(.cancel)
        }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            guard let raw = message.body as? String else { return }
            if message.name == "lightMobileLog" { return NSLog("[web] %@", raw) }
            bridge.onMessage(raw)
        }

        func capture(_ options: [String: Any], done: @escaping (Any?) -> Void) {
            let kind = options["kind"] as? String ?? "image"
            DispatchQueue.main.async {
                let picker = UIImagePickerController()
                picker.delegate = self
                if kind == "video" {
                    picker.mediaTypes = [UTType.movie.identifier]
                    picker.videoQuality = .typeHigh
                }
                picker.sourceType = UIImagePickerController.isSourceTypeAvailable(.camera) ? .camera : .photoLibrary
                self.captureDone = done
                guard let presenter = Bridge.topViewController() else {
                    self.captureDone = nil
                    done(nil)
                    return
                }
                presenter.present(picker, animated: true)
            }
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
            picker.dismiss(animated: true)
            finishCapture(nil)
        }

        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            picker.dismiss(animated: true)
            let stamp = Int(Date().timeIntervalSince1970 * 1000)
            if let video = info[.mediaURL] as? URL {
                let ext = video.pathExtension.isEmpty ? "mov" : video.pathExtension
                let name = "\(stamp).\(ext)"
                let target = servedRoot().appendingPathComponent("capture").appendingPathComponent(name)
                try? FileManager.default.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
                try? FileManager.default.copyItem(at: video, to: target)
                let type = UTType(filenameExtension: ext)?.preferredMIMEType ?? "video/quicktime"
                finishCapture(["url": "/__mobile/capture/\(name)", "type": type, "name": name])
                return
            }
            if let image = info[.originalImage] as? UIImage, let data = image.jpegData(compressionQuality: 0.9) {
                let name = "\(stamp).jpg"
                let target = servedRoot().appendingPathComponent("capture").appendingPathComponent(name)
                try? FileManager.default.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
                try? data.write(to: target)
                finishCapture(["url": "/__mobile/capture/\(name)", "type": "image/jpeg", "name": name])
                return
            }
            finishCapture(nil)
        }

        private func finishCapture(_ value: Any?) {
            let done = captureDone
            captureDone = nil
            done?(value)
        }
    }
}

private func basePath() -> String {
    let value = infoString("LightBasePath", "")
    let trimmed = value.hasSuffix("/") ? String(value.dropLast()) : value
    return trimmed
}

private func homePath() -> String {
    let base = basePath()
    return base.isEmpty ? "/" : "\(base)/"
}

private func servedRoot() -> URL {
    let root = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("light-mobile-served")
    try? FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
    return root
}

#if DEBUG
private let consoleForwarder = """
(() => {
  const text = (value) => {
    if (typeof value === "string") return value;
    if (value instanceof Error) return value.stack || value.message;
    try { return JSON.stringify(value); } catch { return String(value); }
  };
  const post = (level, values) => {
    try { window.webkit.messageHandlers.lightMobileLog.postMessage(`${level} ${values.map(text).join(" ")}`); } catch {}
  };
  for (const level of ["log", "info", "warn", "error"]) {
    const original = console[level];
    console[level] = (...values) => { post(level, values); original.apply(console, values); };
  }
  addEventListener("error", (event) => {
    if (event.target !== window) return post("error", ["failed to load", event.target.src || event.target.href || event.target.tagName]);
    post("error", [event.message, `${event.filename}:${event.lineno}:${event.colno}`]);
  }, true);
  addEventListener("unhandledrejection", (event) => post("error", ["unhandled rejection", event.reason]));
})();
"""
#endif

final class BundleSchemeHandler: NSObject, WKURLSchemeHandler {
    static let mimeTypes: [String: String] = [
        "html": "text/html", "js": "text/javascript", "mjs": "text/javascript",
        "css": "text/css", "json": "application/json", "webmanifest": "application/manifest+json",
        "svg": "image/svg+xml", "png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg",
        "webp": "image/webp", "gif": "image/gif", "ico": "image/x-icon",
        "woff": "font/woff", "woff2": "font/woff2", "ttf": "font/ttf",
        "wasm": "application/wasm", "md": "text/markdown", "txt": "text/plain", "xml": "application/xml",
        "mp4": "video/mp4", "mov": "video/quicktime", "m4v": "video/mp4", "webm": "video/webm", "map": "application/json",
    ]

    private func bundleFile(_ path: String) -> Data? {
        guard !path.isEmpty, !path.contains("..") else { return nil }
        guard let www = Bundle.main.resourceURL?.appendingPathComponent("www") else { return nil }
        return try? Data(contentsOf: www.appendingPathComponent(path))
    }

    private func servedFile(_ path: String) -> (path: String, data: Data)? {
        guard !path.contains("..") else { return nil }
        let root = servedRoot()
        let file = root.appendingPathComponent(path)
        guard file.standardizedFileURL.path.hasPrefix(root.standardizedFileURL.path + "/"),
              let data = try? Data(contentsOf: file) else { return nil }
        return (path, data)
    }

    private func resolve(_ rawPath: String) -> (path: String, data: Data)? {
        var path = rawPath.hasPrefix("/") ? String(rawPath.dropFirst()) : rawPath
        let base = basePath().trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        if !base.isEmpty {
            if path == base {
                path = ""
            } else if path.hasPrefix("\(base)/") {
                path = String(path.dropFirst(base.count + 1))
            } else {
                return nil
            }
        }
        if path.isEmpty { path = "index.html" }
        if path.hasPrefix("__mobile/") { return servedFile(String(path.dropFirst("__mobile/".count))) }
        if let data = bundleFile(path) { return (path, data) }
        if let data = bundleFile("\(path)/index.html") { return ("\(path)/index.html", data) }
        if let data = bundleFile("\(path).html") { return ("\(path).html", data) }
        let last = path.split(separator: "/").last.map(String.init) ?? path
        if !last.contains(".") {
            if let data = bundleFile("404.html") { return ("404.html", data) }
            if let data = bundleFile("index.html") { return ("index.html", data) }
        }
        return nil
    }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, let resolved = resolve(url.path) else { return notFound(task) }
        let ext = (resolved.path as NSString).pathExtension.lowercased()
        respond(task, url, resolved.data, Self.mimeTypes[ext] ?? "application/octet-stream")
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}

    private func respond(_ task: WKURLSchemeTask, _ url: URL, _ data: Data, _ mime: String) {
        let response = HTTPURLResponse(
            url: url, statusCode: 200, httpVersion: "HTTP/1.1",
            headerFields: ["Content-Type": mime, "Content-Length": String(data.count)])!
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }

    private func notFound(_ task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        task.didReceive(HTTPURLResponse(url: url, statusCode: 404, httpVersion: "HTTP/1.1", headerFields: nil)!)
        task.didFinish()
    }
}
