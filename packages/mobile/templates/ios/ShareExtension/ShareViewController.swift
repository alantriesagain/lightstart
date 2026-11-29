import UIKit
import UniformTypeIdentifiers

private let hostScheme = "__URL_SCHEME__"
private let textLimit = 8 * 1024

final class ShareViewController: UIViewController {
    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .clear
        guard let item = extensionContext?.inputItems.first as? NSExtensionItem else { return finish() }
        let title = item.attributedTitle?.string ?? ""
        let body = item.attributedContentText?.string ?? ""
        let provider = item.attachments?.first { $0.hasItemConformingToTypeIdentifier(UTType.url.identifier) }
            ?? item.attachments?.first { $0.hasItemConformingToTypeIdentifier(UTType.plainText.identifier) }
        guard let provider else { return handOff(text: body, title: title) }
        let type = provider.hasItemConformingToTypeIdentifier(UTType.url.identifier) ? UTType.url : UTType.plainText
        provider.loadItem(forTypeIdentifier: type.identifier) { value, _ in
            let text = (value as? URL)?.absoluteString ?? (value as? String) ?? body
            let subject = title.isEmpty && type == .url ? body : title
            DispatchQueue.main.async { self.handOff(text: text, title: subject) }
        }
    }

    private func handOff(text: String, title: String) {
        var parts = URLComponents()
        parts.scheme = hostScheme
        parts.host = "share"
        parts.queryItems = [URLQueryItem(name: "text", value: String(text.prefix(textLimit))), URLQueryItem(name: "title", value: title)]
        if let url = parts.url { openHost(url) }
        finish()
    }

    private func openHost(_ url: URL) {
        let selector = sel_registerName("openURL:")
        var responder: UIResponder? = self
        while let current = responder {
            if current.responds(to: selector) {
                _ = current.perform(selector, with: url)
                return
            }
            responder = current.next
        }
    }

    private func finish() {
        extensionContext?.completeRequest(returningItems: nil)
    }
}
