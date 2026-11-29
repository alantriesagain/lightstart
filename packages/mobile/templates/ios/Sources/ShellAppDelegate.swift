import UIKit
import UserNotifications

/// The app delegate SwiftUI keeps beside the scene: it forwards the
/// remote-notification callbacks and the notification center's delivery to
/// the bridge's add-ons, which only exist once the page's web view is made.
final class ShellAppDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        for addon in Bridge.current?.addons ?? [] { addon.didRegisterForRemoteNotifications(deviceToken: deviceToken) }
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        for addon in Bridge.current?.addons ?? [] { addon.didFailToRegisterForRemoteNotifications(error) }
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        let taken = (Bridge.current?.addons ?? []).contains { $0.willPresent(notification) }
        completionHandler(taken ? [] : [.banner, .sound, .list])
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler completionHandler: @escaping () -> Void) {
        let handled = (Bridge.current?.addons ?? []).contains { $0.didReceive(response) }
        if !handled, let text = response.notification.request.content.userInfo["url"] as? String, let url = URL(string: text) {
            DeepLinks.shared.handle(url)
        }
        completionHandler()
    }
}
