import AVFoundation
import Contacts
import Photos
import SwiftUI
import UniformTypeIdentifiers
import WebKit

/// The window: the same pages as on Android (../android/assets). They never load anything from the internet, and talk to the phone through Bridge.
struct Screen: UIViewRepresentable {
    func makeCoordinator() -> Bridge { Bridge() }
    func makeUIView(context: Context) -> UIView {
        let v = UIView(), w = context.coordinator.web!
        v.backgroundColor = UIColor(named: "Ground")
        v.addSubview(w); w.translatesAutoresizingMaskIntoConstraints = false
        let s = v.safeAreaLayoutGuide
        NSLayoutConstraint.activate([w.topAnchor.constraint(equalTo: s.topAnchor), w.leadingAnchor.constraint(equalTo: s.leadingAnchor), w.trailingAnchor.constraint(equalTo: s.trailingAnchor),
                                     w.bottomAnchor.constraint(equalTo: v.keyboardLayoutGuide.topAnchor)])     // the page ends where the keyboard begins
        return v
    }
    func updateUIView(_ v: UIView, context: Context) { }
}

final class Bridge: NSObject, WKScriptMessageHandler, WKUIDelegate, WKNavigationDelegate, UIDocumentPickerDelegate {
    private var core: Core { .shared }
    private(set) var web: WKWebView!
    private let inOrder = DispatchQueue(label: "keys")                          // letters have to arrive in the order they were typed

    override init() {
        super.init()
        let c = WKWebViewConfiguration()
        c.userContentController.add(self, name: "phone")
        let s = String(data: try! JSONSerialization.data(withJSONObject: String(data: json(state()), encoding: .utf8)!, options: .fragmentsAllowed), encoding: .utf8)!
        c.userContentController.addUserScript(WKUserScript(source: """
        window._s = \(s);
        window.Phone = { state: () => window._s, act: (w, j) => webkit.messageHandlers.phone.postMessage({ w, j }), ask: (n, w, j) => webkit.messageHandlers.phone.postMessage({ n, w, j }) };
        """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        web = WKWebView(frame: .zero, configuration: c)
        web.isOpaque = false; web.backgroundColor = .clear; web.scrollView.backgroundColor = .clear; web.scrollView.isScrollEnabled = false
        web.uiDelegate = self; web.navigationDelegate = self
        #if DEBUG
        web.isInspectable = true
        // Test builds only: a script dropped in Documents/drive.js is run on the page once (for tests and screen recordings
        // in the Simulator, which has no way to tap from outside). Not in Release builds.
        Timer.scheduledTimer(withTimeInterval: 0.3, repeats: true) { [weak self] _ in
            let f = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("drive.js")
            guard let self, self.web.window != nil, let code = try? String(contentsOf: f, encoding: .utf8) else { return }
            try? FileManager.default.removeItem(at: f)
            self.web.evaluateJavaScript(code) { r, e in
                let out = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("drive.out")
                try? "\(r ?? "") \(e.map { "\($0)" } ?? "")".write(to: out, atomically: true, encoding: .utf8)
            }
        }
        #endif
        let d = Bundle.main.url(forResource: "assets", withExtension: nil)!
        web.loadFileURL(d.appendingPathComponent("index.html"), allowingReadAccessTo: d)
        core.changed = { [weak self] in guard let self else { return }; js("window._s = s; window.changed && changed()", String(data: json(state()), encoding: .utf8)!) }
        Doing.shared.toast = { [weak self] in self?.js("window.toast && toast(s)", $0) }
        Doing.shared.piece = { [weak self] b in self?.js("window.ai && ai(s)", String(data: json(["n": b["n"] ?? "", "t": b["t"] ?? ""]), encoding: .utf8)!) }
    }
    private func js(_ code: String, _ s: String) { DispatchQueue.main.async { self.web.callAsyncJavaScript(code, arguments: ["s": s], in: nil, in: .page) } }

    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler d: @escaping (WKNavigationActionPolicy) -> Void) { d(a.request.url?.isFileURL == true ? .allow : .cancel) }
    func webView(_ w: WKWebView, runJavaScriptConfirmPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler d: @escaping (Bool) -> Void) {
        let a = UIAlertController(title: m, message: nil, preferredStyle: .alert)
        a.addAction(.init(title: "Cancel", style: .cancel) { _ in d(false) }); a.addAction(.init(title: "OK", style: .default) { _ in d(true) })
        if let t = Doing.top { t.present(a, animated: true) } else { d(false) }
    }

    private func has(_ k: String) -> Bool {
        switch k {
        case "contacts": return CNContactStore.authorizationStatus(for: .contacts).rawValue >= CNAuthorizationStatus.authorized.rawValue
        case "photos", "pictures": return Doing.shared.seesPhotos
        default: return true
        }
    }
    private func allow(_ k: String) {
        let done: () -> Void = { self.core.tell(); later { Doing.shared.sendPhotos() } }
        let settings = { DispatchQueue.main.async { UIApplication.shared.open(URL(string: UIApplication.openSettingsURLString)!) } }
        switch k {
        case "contacts": if CNContactStore.authorizationStatus(for: .contacts) == .notDetermined { CNContactStore().requestAccess(for: .contacts) { _, _ in done() } } else { settings() }
        case "photos", "pictures": if PHPhotoLibrary.authorizationStatus(for: .readWrite) == .notDetermined { PHPhotoLibrary.requestAuthorization(for: .readWrite) { _ in done() } } else { settings() }
        default: settings()
        }
    }
    private func state() -> J {
        var o: J = ["me": core.name, "ios": true, "on": core.on, "searching": core.searching, "error": core.error, "network": core.online, "media": core.safe { Doing.shared.media }]
        let links = core.safe { core.links }
        if let x = core.here { o["link"] = ["id": x.id, "name": x.name, "ip": x.ip, "state": x.state] as J }
        o["known"] = core.known.map { ["id": $0, "name": $1["name"] ?? "", "here": links[$0] != nil] as J }.sorted { "\($0["name"]!)" < "\($1["name"]!)" }
        o["found"] = links.values.filter { !$0.paired }.map { x -> J in var f: J = ["id": x.id, "name": x.name]; f["ask"] = core.ask(x.id); return f }
        var can: J = ["quiet": true, "battery": true], does: J = [:]
        for k in ["contacts", "clipboard", "pictures", "photos", "files"] { can[k] = has(k); does[k] = core.want(k) }
        o["can"] = can; o["does"] = does
        return o
    }

    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        guard let o = m.body as? J, let w = o["w"] as? String, let b = (o["j"] as? String).flatMap({ try? parse(Data($0.utf8)) }) else { return }
        if let n = o["n"] as? String {
            return later { [self] in
                var r: J = ["n": n]
                do { guard let x = core.here else { throw Trouble("The computer isn’t connected.") }; r["data"] = try x.ask(w, b.merging(["n": n]) { $1 }, w == "ai" ? 600 : 30); r["ok"] = true } catch { r["ok"] = false; r["error"] = error.localizedDescription }
                js("answered(s)", String(data: json(r), encoding: .utf8)!)
            }
        }
        if w == "send" { return inOrder.async { [self] in try? core.here?.send(b["kind"] as? String ?? "", b["body"] as? J ?? [:]) } }
        if w == "files" { return pick() }
        if w == "clipboard" { return Doing.shared.copied(always: true) }
        later { [self] in
            do { core.error = ""; try act(w, b) } catch { core.error = error.localizedDescription }
            core.tell()
        }
    }
    private func act(_ w: String, _ b: J) throws {
        let id = b["id"] as? String ?? "", x = core.safe { core.links[id] }, on = b["on"] as? Bool == true
        switch w {
        case "search": core.start(); core.search(on)
        case "again": core.start(); core.search(false); core.retry()
        case "address": core.start(); try core.connectTo((b["host"] as? String ?? "").trimmingCharacters(in: .whitespaces), Core.port)
        case "pair": if let x { try core.pair(x) }
        case "answer": if let x { try core.answer(x, b["yes"] as? Bool == true) }
        case "forget": core.forget(id)
        case "open": if let u = URL(string: b["url"] as? String ?? ""), ["http", "https"].contains(u.scheme) { DispatchQueue.main.async { UIApplication.shared.open(u) } }
        case "use": core.prefs.set(id, forKey: "last")
        case "on": core.prefs.set(on, forKey: "on"); if on { core.start() } else { core.stop() }
        case "switch":
            guard let k = b["key"] as? String else { return }
            if k == "photos", on, core.prefs.object(forKey: "photos_since") == nil { core.prefs.set(Date().timeIntervalSince1970, forKey: "photos_since") }      // from now on, not years of photos
            core.prefs.set(on, forKey: "do_" + k)
            if on, !has(k) { allow(k) } else if k == "photos" { later { Doing.shared.sendPhotos() } }
        case "allow": allow(b["key"] as? String ?? "")
        default: break
        }
    }

    private func pick() {
        let p = UIDocumentPickerViewController(forOpeningContentTypes: [.item], asCopy: true)
        p.allowsMultipleSelection = true; p.delegate = self
        Doing.top?.present(p, animated: true)
    }
    func documentPicker(_ c: UIDocumentPickerViewController, didPickDocumentsAt l: [URL]) {
        later { [self] in
            do { for u in l { try Doing.shared.send(u, nil, ["numberOfFiles": l.count]) }; js("toast(s)", l.count == 1 ? "It’s on the computer." : "\(l.count) files are on the computer.") } catch { js("toast(s)", "It didn’t arrive. Try again.") }
        }
    }
}
