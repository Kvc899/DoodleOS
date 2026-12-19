import BackgroundTasks
import SwiftUI
import UserNotifications

@main struct DoodlePhoneConnect: App {
    @UIApplicationDelegateAdaptor(Delegate.self) private var delegate
    @Environment(\.scenePhase) private var phase
    var body: some Scene {
        WindowGroup {
            Screen().ignoresSafeArea()
                .onOpenURL { u in                                              // "Open the app" on the computer's page. The letters still have to be compared.
                    guard u.scheme == "doodleconnect", let q = URLComponents(url: u, resolvingAgainstBaseURL: false)?.queryItems else { return }
                    let h = q.first { $0.name == "host" }?.value ?? "", p = Int(q.first { $0.name == "port" }?.value ?? "") ?? Core.port
                    later { let c = Core.shared; do { c.error = ""; c.start(); try c.connectTo(h, p) } catch { c.error = error.localizedDescription }; c.tell() }
                }
        }
        .onChange(of: phase) { _, p in
            if p == .active { delegate.front() }
            if p == .background { delegate.back() }
        }
    }
}

final class Delegate: NSObject, UIApplicationDelegate {
    private static let refresh = "org.doodleos.connect.refresh"
    private var rest = UIBackgroundTaskIdentifier.invalid

    func application(_ a: UIApplication, didFinishLaunchingWithOptions o: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        BGTaskScheduler.shared.register(forTaskWithIdentifier: Self.refresh, using: nil) { [self] t in
            plan()
            t.expirationHandler = { Core.shared.stop() }
            later { let ok = once { Doing.shared.sendPhotos() }; Core.shared.stop(); t.setTaskCompleted(success: ok) }
        }
        later { Core.shared.start() }
        return true
    }
    func front() {
        if rest != .invalid { UIApplication.shared.endBackgroundTask(rest); rest = .invalid }
        later { Core.shared.start(); Core.shared.tell(); if Core.shared.here != nil { Doing.shared.news(); Doing.shared.copied(); Doing.shared.sendPhotos(); Doing.shared.sendOutbox() } }
    }
    /// iOS gives an app about half a minute to finish. Then the link is closed properly, so the computer knows.
    func back() {
        plan()
        guard rest == .invalid else { return }
        rest = UIApplication.shared.beginBackgroundTask { [self] in Core.shared.stop(); UIApplication.shared.endBackgroundTask(rest); rest = .invalid }
    }
    /// Now and then iOS lets the app work for a moment by itself. When, it decides.
    private func plan() {
        let r = BGAppRefreshTaskRequest(identifier: Self.refresh)
        r.earliestBeginDate = Date(timeIntervalSinceNow: 15 * 60)
        try? BGTaskScheduler.shared.submit(r)
    }
}

/// Connects if need be, and does one thing.
@discardableResult func once(_ f: () throws -> Void) rethrows -> Bool {
    Core.shared.start()
    for _ in 0..<60 { if Core.shared.here != nil { try f(); return true }; Thread.sleep(forTimeInterval: 0.2) }
    return false
}
