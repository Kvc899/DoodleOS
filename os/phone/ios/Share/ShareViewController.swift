import UIKit
import UniformTypeIdentifiers

/// Share › Doodle Connect: a page, a text or files for the computer. An extension may not keep the link to the
/// computer open, so it puts them in the app's outbox (the shared App Group folder) and opens Doodle Connect, which
/// sends them as soon as it's connected (Doing.sendOutbox).
final class ShareViewController: UIViewController {
    static let group = "group.org.doodleos.connect"
    private let label = UILabel()

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 0.96, green: 0.95, blue: 0.90, alpha: 1)
        label.text = "Getting it ready…"
        label.numberOfLines = 0; label.textAlignment = .center
        label.font = .preferredFont(forTextStyle: .headline); label.textColor = UIColor(red: 0.25, green: 0.23, blue: 0.11, alpha: 1)
        label.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(label)
        NSLayoutConstraint.activate([label.centerXAnchor.constraint(equalTo: view.centerXAnchor), label.centerYAnchor.constraint(equalTo: view.centerYAnchor),
                                     label.leadingAnchor.constraint(greaterThanOrEqualTo: view.leadingAnchor, constant: 24)])
        Task { await collect() }
    }

    private func collect() async {
        guard let box = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: Self.group)?.appendingPathComponent("outbox", isDirectory: true) else { return finish("This can’t be shared from here.") }
        let items = (extensionContext?.inputItems as? [NSExtensionItem]) ?? []
        var n = 0
        for item in items {
            let title = item.attributedContentText?.string
            for p in item.attachments ?? [] {
                let id = UUID().uuidString, dir = box.appendingPathComponent(id, isDirectory: true)
                do {
                    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
                    var note: [String: Any] = [:]
                    if p.hasItemConformingToTypeIdentifier(UTType.url.identifier), let u = try await p.loadItem(forTypeIdentifier: UTType.url.identifier) as? URL, !u.isFileURL {
                        note = ["url": u.absoluteString, "title": title ?? ""]
                    } else if p.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier) || p.hasItemConformingToTypeIdentifier(UTType.data.identifier) {
                        let type = p.registeredTypeIdentifiers.first { UTType($0)?.conforms(to: .data) == true } ?? UTType.data.identifier
                        let f: URL = try await withCheckedThrowingContinuation { c in
                            _ = p.loadFileRepresentation(forTypeIdentifier: type) { url, err in
                                guard let url else { return c.resume(throwing: err ?? CocoaError(.fileReadUnknown)) }
                                let to = dir.appendingPathComponent(p.suggestedName.map { $0 + (url.pathExtension.isEmpty || $0.hasSuffix("." + url.pathExtension) ? "" : "." + url.pathExtension) } ?? url.lastPathComponent)
                                do { try FileManager.default.copyItem(at: url, to: to); c.resume(returning: to) } catch { c.resume(throwing: error) }
                            }
                        }
                        note = ["file": f.lastPathComponent]
                    } else if p.hasItemConformingToTypeIdentifier(UTType.plainText.identifier), let t = try await p.loadItem(forTypeIdentifier: UTType.plainText.identifier) as? String {
                        note = t.range(of: #"^https?://\S+$"#, options: .regularExpression) != nil ? ["url": t, "title": title ?? ""] : ["text": t]
                    }
                    if note.isEmpty { try? FileManager.default.removeItem(at: dir); continue }
                    try JSONSerialization.data(withJSONObject: note).write(to: dir.appendingPathComponent("item.json"))
                    n += 1
                } catch { try? FileManager.default.removeItem(at: dir) }
            }
        }
        if n == 0 { return finish("There’s nothing here that the computer can take.") }
        await MainActor.run { label.text = "On its way to the computer.\nIt goes as soon as Doodle Connect is open." }
        await MainActor.run { _ = openApp(URL(string: "doodleconnect://send")!) }
        try? await Task.sleep(nanoseconds: 1_200_000_000)
        await MainActor.run { extensionContext?.completeRequest(returningItems: nil) }
    }

    /// Opens Doodle Connect so it sends right away. If iOS doesn't allow that here, it goes the next time the app is open.
    private func openApp(_ u: URL) -> Bool {
        let sel = NSSelectorFromString("openURL:options:completionHandler:")
        typealias Open = @convention(c) (AnyObject, Selector, NSURL, NSDictionary, AnyObject?) -> Void
        var r: UIResponder? = self
        while let x = r {
            if let k = NSClassFromString("UIApplication"), x.isKind(of: k), x.responds(to: sel), let m = x.method(for: sel) {
                unsafeBitCast(m, to: Open.self)(x, sel, u as NSURL, NSDictionary(), nil)
                return true
            }
            r = x.next
        }
        return false
    }

    private func finish(_ text: String) {
        DispatchQueue.main.async { [self] in
            label.text = text
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.8) { self.extensionContext?.completeRequest(returningItems: nil) }
        }
    }
}
