import AppIntents
import UIKit

/// For the Shortcuts app and Siri. These work without opening the app, also in automations and in the share menu.
private func run(_ f: @escaping (Link) throws -> Void) async throws {
    try await withCheckedThrowingContinuation { (c: CheckedContinuation<Void, Error>) in
        later {
            do { guard try once({ try f(Core.shared.here!) }) else { throw Trouble("The computer isn’t in this Wi-Fi, or it’s off.") }; c.resume() } catch { c.resume(throwing: error) }
            DispatchQueue.main.async { if UIApplication.shared.applicationState == .background { Core.shared.stop() } }
        }
    }
}
struct SendFiles: AppIntent {
    static let title: LocalizedStringResource = "Send files to the computer"
    static let description = IntentDescription("They land in Downloads on your DoodleOS computer.")
    @Parameter(title: "Files") var files: [IntentFile]
    static var parameterSummary: some ParameterSummary { Summary("Send \(\.$files) to the computer") }
    func perform() async throws -> some IntentResult {
        let l = files
        try await run { x in
            for f in l {
                let u = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
                defer { try? FileManager.default.removeItem(at: u) }
                try f.data.write(to: u)
                try x.offer(u, f.filename)
            }
        }
        return .result()
    }
}
struct SendText: AppIntent {
    static let title: LocalizedStringResource = "Send text to the computer’s clipboard"
    @Parameter(title: "Text") var text: String
    static var parameterSummary: some ParameterSummary { Summary("Send \(\.$text) to the computer") }
    func perform() async throws -> some IntentResult { let t = text; try await run { try $0.send("share.request", ["text": t]) }; return .result() }
}
/// In the share menu of Safari (through the Shortcuts app): the page waits in the computer's dock.
struct SendPage: AppIntent {
    static let title: LocalizedStringResource = "Continue a page on the computer"
    @Parameter(title: "Page") var page: URL
    static var parameterSummary: some ParameterSummary { Summary("Continue \(\.$page) on the computer") }
    func perform() async throws -> some IntentResult { let u = page.absoluteString; try await run { try $0.send("share.request", ["url": u]) }; return .result() }
}
/// One clipboard for both, with one press: put it on the Action button, or in Settings › Accessibility › Touch › Back Tap.
struct SyncClipboard: AppIntent {
    static let title: LocalizedStringResource = "Share the clipboard"
    static let description = IntentDescription("What you copied here goes to the computer, and what you copied there comes here.")
    static let openAppWhenRun = true                                           // iOS only lets an open app see the clipboard
    func perform() async throws -> some IntentResult { try await run { _ in Doing.shared.copied() }; return .result() }
}
struct LockComputer: AppIntent {
    static let title: LocalizedStringResource = "Lock the computer"
    func perform() async throws -> some IntentResult { try await run { _ = try $0.ask("do", ["do": "lock"]) }; return .result() }
}
struct FindComputer: AppIntent {
    static let title: LocalizedStringResource = "Ring the computer"
    func perform() async throws -> some IntentResult { try await run { try $0.send("findmyphone.request", [:]) }; return .result() }
}
struct Shortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: SyncClipboard(), phrases: ["Share the clipboard with \(.applicationName)"], shortTitle: "Share the clipboard", systemImageName: "doc.on.clipboard")
        AppShortcut(intent: LockComputer(), phrases: ["Lock my computer with \(.applicationName)"], shortTitle: "Lock the computer", systemImageName: "lock")
        AppShortcut(intent: FindComputer(), phrases: ["Ring my computer with \(.applicationName)"], shortTitle: "Ring the computer", systemImageName: "bell")
        AppShortcut(intent: SendFiles(), phrases: ["Send files with \(.applicationName)"], shortTitle: "Send files", systemImageName: "doc")
        AppShortcut(intent: SendPage(), phrases: ["Continue on the computer with \(.applicationName)"], shortTitle: "Continue a page", systemImageName: "safari")
        AppShortcut(intent: SendText(), phrases: ["Send text with \(.applicationName)"], shortTitle: "Send text", systemImageName: "text.bubble")
    }
}
