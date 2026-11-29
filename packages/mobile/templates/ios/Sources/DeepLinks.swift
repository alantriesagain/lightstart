import Foundation
import WebKit

private func infoString(_ key: String, _ fallback: String) -> String {
    guard let value = Bundle.main.object(forInfoDictionaryKey: key) as? String else { return fallback }
    return value
}

private func infoList(_ key: String) -> [String] {
    guard let value = Bundle.main.object(forInfoDictionaryKey: key) as? [String] else { return [] }
    return value
}

let shellScheme = "app"
let shellOrigin = "\(shellScheme)://localhost"

/// The app's own URL scheme and the page paths a share or a link opens.
final class DeepLinks {
    static let shared = DeepLinks()
    static let urlScheme = infoString("LightUrlScheme", "").lowercased()
    static let sharePath = infoString("LightSharePath", "")
    static let linkPrefixes = infoList("LightLinkPrefixes")
    weak var webView: WKWebView?
    private var pendingStart: String?
    private var pendingLink: String?
    private var pendingShare: [String: Any]?

    func takePendingStart() -> String? {
        defer { pendingStart = nil }
        return pendingStart
    }

    func handle(_ url: URL) {
        if url.scheme?.lowercased() == Self.urlScheme {
            let route = ((url.host ?? "") + url.path).trimmingCharacters(in: CharacterSet(charactersIn: "/"))
            guard route == "share", !Self.sharePath.isEmpty else { return }
            let query = url.query.map { "?\($0)" } ?? ""
            let path = "\(Self.sharePath)\(query)"
            let payload: [String: Any] = [
                "text": Self.queryValue(url, "text") ?? "",
                "title": Self.queryValue(url, "title") ?? "",
                "files": [],
            ]
            if let webView, Bridge.current?.ready == true {
                Bridge.current?.emit("share", payload)
                webView.load(URLRequest(url: URL(string: "\(shellOrigin)\(path)") ?? URL(string: "\(shellOrigin)/")!))
            } else {
                pendingStart = path
                pendingShare = payload
            }
            return
        }
        guard url.scheme?.lowercased() == "https" else { return }
        let absolute = url.absoluteString
        guard Self.linkPrefixes.contains(where: { absolute.hasPrefix($0) }) else { return }
        if Bridge.current?.ready == true {
            Bridge.current?.emit("link", absolute)
        } else {
            pendingLink = absolute
        }
    }

    func flush() {
        if let share = pendingShare {
            pendingShare = nil
            Bridge.current?.emit("share", share)
        }
        if let link = pendingLink {
            pendingLink = nil
            Bridge.current?.emit("link", link)
        }
    }

    private static func queryValue(_ url: URL, _ name: String) -> String? {
        URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == name })?.value
    }
}
