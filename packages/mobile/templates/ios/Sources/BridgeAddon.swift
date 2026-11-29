import UIKit
import UserNotifications
import WebKit

/// One Swift add-on the shell compiles in. `handle` owns a method by returning
/// true and answers through `respond`/`fail`; its `families` join `$ready`'s
/// capabilities. The app delegate forwards remote-notification registration
/// and notification delivery to every add-on, so a push add-on needs no hook
/// of its own in the shell.
protocol BridgeAddon {
    var families: [String] { get }
    func onCreate(webView: WKWebView)
    func handle(_ method: String, _ args: [Any], respond: @escaping (Any) -> Void, fail: @escaping (String) -> Void) -> Bool
    func didRegisterForRemoteNotifications(deviceToken: Data)
    func didFailToRegisterForRemoteNotifications(_ error: Error)
    /// Answer true to take a notification that arrives in the foreground and show no banner.
    func willPresent(_ notification: UNNotification) -> Bool
    /// Answer true when the add-on handled the person's tap on a notification.
    func didReceive(_ response: UNNotificationResponse) -> Bool
}

extension BridgeAddon {
    var families: [String] { [] }
    func onCreate(webView: WKWebView) {}
    func didRegisterForRemoteNotifications(deviceToken: Data) {}
    func didFailToRegisterForRemoteNotifications(_ error: Error) {}
    func willPresent(_ notification: UNNotification) -> Bool { false }
    func didReceive(_ response: UNNotificationResponse) -> Bool { false }
}
