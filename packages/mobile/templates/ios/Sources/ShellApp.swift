import SwiftUI

@main
struct ShellApp: App {
    @UIApplicationDelegateAdaptor(ShellAppDelegate.self) private var delegate

    var body: some Scene {
        WindowGroup {
            ShellWebView()
                .ignoresSafeArea()
                .onOpenURL { DeepLinks.shared.handle($0) }
        }
    }
}
