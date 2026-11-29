import Foundation
import UIKit
import WebKit

/// The page's request protocol over `window.lightMobile`: `[id, method, args]`
/// in, `{ id, ok, value | error }` and `{ event, payload }` out. The add-ons
/// see a request before the shell's own methods.
final class Bridge {
    static weak var current: Bridge?
    weak var webView: WKWebView?
    var addons: [BridgeAddon] = []
    var capture: (([String: Any], @escaping (Any?) -> Void) -> Void)?
    private(set) var ready = false
    private var outbox: [String] = []

    func capabilities() -> [String] {
        var out = ["share", "capture"]
        if !DeepLinks.sharePath.isEmpty { out.append("shareTarget") }
        if !DeepLinks.linkPrefixes.isEmpty { out.append("link") }
        for addon in addons { out.append(contentsOf: addon.families) }
        return out
    }

    func onMessage(_ raw: String) {
        markReady()
        guard let data = raw.data(using: .utf8),
              let envelope = try? JSONSerialization.jsonObject(with: data) as? [Any],
              envelope.count >= 2,
              let id = envelope[0] as? NSNumber,
              let method = envelope[1] as? String
        else { return }
        let args = envelope.count > 2 ? (envelope[2] as? [Any] ?? []) : []
        let payload = args.first as? [String: Any]

        let respond: (Any?) -> Void = { value in
            self.dispatch(["id": id, "ok": true, "value": value ?? NSNull()])
        }
        let fail: (String) -> Void = { message in
            self.dispatch(["id": id, "ok": false, "error": message])
        }

        for addon in addons where addon.handle(method, args, respond: { respond($0) }, fail: fail) { return }

        switch method {
        case "$ready":
            respond(["platform": "ios", "capabilities": capabilities()])
        case "share":
            shareOut(payload ?? [:])
            respond(["shared": true])
        case "capture":
            let handler = capture
            handler?(payload ?? [:], respond)
            if handler == nil { respond(NSNull()) }
        default:
            fail("no method \(method)")
        }
    }

    /// Send an event to the page, queued until the page has spoken once.
    func emit(_ event: String, _ payload: Any?) {
        dispatch(["event": event, "payload": payload ?? NSNull()])
    }

    private func dispatch(_ object: [String: Any]) {
        guard let json = try? JSONSerialization.data(withJSONObject: object),
              let text = String(data: json, encoding: .utf8) else { return }
        let escaped = text
            .replacingOccurrences(of: "\\", with: "\\\\")
            .replacingOccurrences(of: "'", with: "\\'")
            .replacingOccurrences(of: "\u{2028}", with: "\\u2028")
            .replacingOccurrences(of: "\u{2029}", with: "\\u2029")
        let js = "window.__lightMobileDispatch && window.__lightMobileDispatch('\(escaped)')"
        DispatchQueue.main.async {
            if self.ready, let webView = self.webView {
                webView.evaluateJavaScript(js)
            } else {
                self.outbox.append(js)
            }
        }
    }

    private func markReady() {
        DispatchQueue.main.async {
            let first = !self.ready
            self.ready = true
            guard let webView = self.webView else { return }
            while !self.outbox.isEmpty { webView.evaluateJavaScript(self.outbox.removeFirst()) }
            if first { DeepLinks.shared.flush() }
        }
    }

    private func shareOut(_ options: [String: Any]) {
        var items: [Any] = []
        if let text = options["text"] as? String, !text.isEmpty { items.append(text) }
        if let url = options["url"] as? String, let target = URL(string: url) { items.append(target) }
        if let files = options["files"] as? [[String: Any]] {
            let root = FileManager.default.temporaryDirectory.appendingPathComponent("light-share")
            try? FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
            for file in files {
                guard let data = file["data"] as? String,
                      let bytes = Data(base64Encoded: data) else { continue }
                let name = ((file["name"] as? String) ?? "share").replacingOccurrences(of: "/", with: "_")
                let target = root.appendingPathComponent(name)
                try? bytes.write(to: target)
                items.append(target)
            }
        }
        guard !items.isEmpty else { return }
        DispatchQueue.main.async {
            let controller = UIActivityViewController(activityItems: items, applicationActivities: nil)
            Bridge.topViewController()?.present(controller, animated: true)
        }
    }

    /// The view controller a sheet is presented from.
    static func topViewController() -> UIViewController? {
        let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
        var controller = scene?.keyWindow?.rootViewController
        while let presented = controller?.presentedViewController { controller = presented }
        return controller
    }
}
