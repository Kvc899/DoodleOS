import Foundation
import Network
import UIKit

typealias J = [String: Any]
func json(_ o: Any) -> Data { (try? JSONSerialization.data(withJSONObject: o)) ?? Data("{}".utf8) }
func parse(_ d: Data) throws -> J { guard let o = try JSONSerialization.jsonObject(with: d) as? J else { throw Trouble("not an object") }; return o }
func later(_ f: @escaping () -> Void) { Thread.detachNewThread(f) }            // these wait for the network: never on the main thread

/// The link: finding computers, pairing, and one locked connection to each. The other side is services/doodled/phone.py.
final class Core {
    static let shared = Core()
    static let port = 1816, kind = "doodle."
    /// What an iPhone can do when the computer asks. Reading messages or notifications, and the screen, aren't things Apple lets an app do.
    static let asks = ["contacts", "call.dial", "photos", "files.list", "files.get", "photo.take", "torch"]
    private static let hears = ["ask", "answer", "event", "clipboard", "clipboard.image", "share.request", "findmyphone.request", "ping", "mpris"]
    private static let says = ["ask", "answer", "event", "battery", "clipboard", "share.request", "findmyphone.request", "mousepad.request", "mpris.request"]

    let prefs = UserDefaults.standard
    private let guarded = NSRecursiveLock()
    private(set) var links: [String: Link] = [:]
    private var asking: [String: J] = [:], tried: [String: Date] = [:], until = Date.distantPast
    private var browser: NWBrowser?, beat: Timer?
    var error = "", online = "Offline"
    private(set) var me: (id: String, identity: SecIdentity, der: Data)?
    private let path = NWPathMonitor()

    init() {
        prefs.register(defaults: ["on": true, "do_contacts": true, "do_clipboard": true, "do_pictures": true, "do_files": true, "do_photos": false])
        path.pathUpdateHandler = { [weak self] p in
            self?.online = p.status != .satisfied ? "Offline" : p.usesInterfaceType(.wifi) ? "Wi-Fi" : p.usesInterfaceType(.wiredEthernet) ? "Cable" : "Mobile data"
            self?.retry()
        }
        path.start(queue: DispatchQueue(label: "path"))
    }
    func safe<T>(_ f: () throws -> T) rethrows -> T { guarded.lock(); defer { guarded.unlock() }; return try f() }
    func want(_ k: String) -> Bool { prefs.bool(forKey: "do_" + k) }
    var on: Bool { prefs.bool(forKey: "on") }
    var name: String { let n = (prefs.string(forKey: "name") ?? UIDevice.current.name).filter { !"\"',;:.!?()[]<>’".contains($0) }.trimmingCharacters(in: .whitespaces); return n.isEmpty ? "iPhone" : String(n.prefix(32)) }

    // ---- computers we know
    var known: [String: J] { safe { prefs.dictionary(forKey: "computers") as? [String: J] ?? [:] } }
    func remember(_ id: String, _ v: J?) { safe { var k = known; k[id] = v; prefs.set(k, forKey: "computers") } }
    var here: Link? { safe { if let x = links[prefs.string(forKey: "last") ?? ""], x.paired { return x }; return links.values.first { $0.paired } } }
    var searching: Bool { Date() < until }

    static func packet(_ kind: String, _ body: J, _ more: J = [:]) -> Data {
        json(more.merging(["id": Int(Date().timeIntervalSince1970 * 1000), "type": Core.kind + kind, "body": body]) { $1 }) + Data([10])
    }
    var hello: Data {
        let pad = UIDevice.current.userInterfaceIdiom == .pad
        return Core.packet("identity", ["deviceId": me!.id, "deviceName": name, "protocolVersion": 1, "deviceType": pad ? "tablet" : "phone", "tcpPort": Core.port, "os": "ios", "asks": Core.asks, "incomingCapabilities": Core.hears, "outgoingCapabilities": Core.says])
    }

    // ---- on and off. iOS stops apps that aren't open, so the link follows the window.
    func start() {
        guard on else { return }
        do { if me == nil { me = try Identity.get() } } catch { self.error = "The link couldn’t start: \(error.localizedDescription)"; return tell() }
        DispatchQueue.main.async { [self] in
            if browser == nil {
                let b = NWBrowser(for: .bonjourWithTXTRecord(type: "_doodle-phone._tcp", domain: nil), using: .tcp)
                b.browseResultsChangedHandler = { [weak self] _, _ in self?.retry() }
                b.stateUpdateHandler = { [weak self] s in if case .failed = s { DispatchQueue.main.async { self?.browser?.cancel(); self?.browser = nil } } }
                b.start(queue: DispatchQueue(label: "browse"))
                browser = b
            }
            if beat == nil { beat = Timer.scheduledTimer(withTimeInterval: 8, repeats: true) { [weak self] _ in self?.retry() } }
        }
        retry()
    }
    func stop() {
        DispatchQueue.main.async { [self] in browser?.cancel(); browser = nil; beat?.invalidate(); beat = nil }
        for x in safe({ Array(links.values) }) { x.close() }
    }
    func search(_ yes: Bool) {
        until = yes ? Date() + 600 : .distantPast
        if yes { retry() } else { for x in safe({ Array(links.values) }) where !x.paired { x.close() } }
        tell()
    }
    /// Every computer that says it's there, and the last address of those we know.
    func retry() {
        guard on, me != nil else { return }
        let k = known
        for r in browser?.browseResults ?? [] {
            guard case .bonjour(let t) = r.metadata, let id = t["id"], safe({ links[id] == nil }), k[id] != nil || searching else { continue }
            connect(r.endpoint, id, "\(r.endpoint)")
        }
        for (id, v) in k where safe({ links[id] == nil }) {
            if let ip = v["ip"] as? String, let p = v["port"] as? Int, let q = NWEndpoint.Port(rawValue: UInt16(clamping: p)) { connect(.hostPort(host: .init(ip), port: q), id, ip) }
        }
    }
    /// From the QR code's page or typed in.
    func connectTo(_ host: String, _ port: Int) throws {
        let p = host.split(separator: ".", omittingEmptySubsequences: false).compactMap { UInt8($0) }
        guard p.count == 4, host.split(separator: ".").count == 4, (1024...65535).contains(port), p[0] == 10 || p[0] == 127 || p[0] == 172 && (16...31).contains(p[1]) || p[0] == 192 && p[1] == 168 || p[0] == 169 && p[1] == 254 else { throw Trouble("That isn’t an address in your network.") }
        search(true)
        connect(.hostPort(host: .init(host), port: .init(rawValue: UInt16(port))!), nil, host)
    }
    private func connect(_ e: NWEndpoint, _ id: String?, _ key: String) {
        let go: Bool = safe { if let t = tried[key], Date().timeIntervalSince(t) < 4 { return false }; tried[key] = Date(); return true }
        guard go else { return }
        later { do { try Link(self, e, id).run() } catch { NSLog("doodle: connect \(key): \(error)") } }
    }

    // ---- for Link
    func joined(_ x: Link) { safe { let old = links[x.id]; links[x.id] = x; old?.close() }; if x.paired { welcome(x) }; tell() }
    func gone(_ x: Link) { let mine: Bool = safe { guard links[x.id] === x else { return false }; links[x.id] = nil; asking[x.id] = nil; return true }; if mine { tell() } }
    private func welcome(_ x: Link) {
        safe { var v = known[x.id] ?? [:]; v["ip"] = x.ip; v["port"] = x.port; v["name"] = x.name; remember(x.id, v); prefs.set(x.id, forKey: "last") }
        Doing.shared.linked(x)
    }
    func ask(_ id: String) -> J? { safe { asking[id] } }

    // ---- pairing: the same eight letters on both
    func pair(_ x: Link) throws {
        if let a = ask(x.id), a["them"] as? Bool == true { return try answer(x, true) }
        let t = Int(Date().timeIntervalSince1970), k = try Identity.letters(Identity.publicKey(me!.der), Identity.publicKey(x.der), t)
        safe { asking[x.id] = ["key": k, "stamp": t, "them": false] }
        try x.send("pair", ["pair": true, "timestamp": t])
        late(x.id, t)
    }
    func answer(_ x: Link, _ yes: Bool) throws {
        guard let a = ask(x.id) else { return }
        safe { asking[x.id] = nil }
        try x.send("pair", ["pair": yes])
        if yes, a["them"] as? Bool == true { trust(x) }
        tell()
    }
    private func late(_ id: String, _ t: Int) {
        tell()
        DispatchQueue.global().asyncAfter(deadline: .now() + 30) { [self] in
            if ask(id)?["stamp"] as? Int == t { safe { asking[id] = nil }; error = "The computer didn’t answer in time. Try again."; tell() }
        }
    }
    private func trust(_ x: Link) {
        safe { remember(x.id, ["name": x.name, "cert": x.der.base64EncodedString(), "ip": x.ip, "port": x.port]); asking[x.id] = nil }
        until = .distantPast; error = ""
        welcome(x); tell()
    }
    func pairing(_ x: Link, _ b: J) throws {
        let a = ask(x.id)
        guard b["pair"] as? Bool == true else { safe { asking[x.id] = nil }; if x.paired { remember(x.id, nil) }; return tell() }
        if let a, a["them"] as? Bool == false { return trust(x) }
        let t = (b["timestamp"] as? NSNumber)?.intValue ?? 0
        if abs(t - Int(Date().timeIntervalSince1970)) > 1800 { error = "The clocks of the iPhone and the computer don’t match. Set both to automatic time."; try x.send("pair", ["pair": false]); return tell() }
        if x.paired { remember(x.id, nil) }                                   // it forgot us: start over, with a new question
        let k = try Identity.letters(Identity.publicKey(me!.der), Identity.publicKey(x.der), t)
        safe { asking[x.id] = ["key": k, "stamp": t, "them": true] }
        late(x.id, t)
    }
    func forget(_ id: String) { if let x = safe({ links[id] }) { try? x.send("pair", ["pair": false]); remember(id, nil); x.close() } else { remember(id, nil) } }

    var changed: () -> Void = {}
    func tell() { DispatchQueue.main.async { self.changed() } }
}

/// One computer that's connected.
final class Link {
    let core: Core, wire: Wire, der: Data, ip: String, port: Int, info: J, id: String
    var state: J = [:]                                                        // what the computer said about itself
    private let writing = NSLock()
    private var waiting: [String: (J) -> Void] = [:]
    private(set) var dead = false

    init(_ c: Core, _ e: NWEndpoint, _ who: String?) throws {
        core = c
        let raw = Wire(NWConnection(to: e, using: Wire.plain()))
        try raw.open(who == nil ? 20 : 6)                                      // the first time, iOS asks about the local network
        guard case .hostPort(let h, let p)? = raw.c.currentPath?.remoteEndpoint else { raw.close(); throw Trouble("no address") }
        ip = String("\(h)".split(separator: "%")[0]); port = Int(p.rawValue)
        do {
            try raw.write(c.hello)
            (wire, der) = try raw.lock(c.me!.identity)
            try wire.write(c.hello)                                            // again, now that nobody can change it on the way
            guard let l = try wire.line(1 << 16, 12) else { throw Trouble("it hung up") }
            let o = try parse(l)
            guard o["type"] as? String == Core.kind + "identity", let b = o["body"] as? J, let i = b["deviceId"] as? String, i.range(of: "^[A-Za-z0-9_-]{32,38}$", options: .regularExpression) != nil, b["protocolVersion"] as? Int ?? 0 >= 1 else { throw Trouble("not an identity") }
            info = b; id = i
            let k = c.known[i]
            guard Identity.commonName(der) == i, who == nil || who == i, k == nil ? c.searching : k!["cert"] as? String == der.base64EncodedString() else { throw Trouble("another certificate") }
        } catch { raw.close(); throw error }
    }
    var paired: Bool { core.known[id] != nil }
    var name: String { String((info["deviceName"] as? String ?? "Computer").filter { $0 >= " " && $0 != "<" && $0 != ">" }.prefix(40)) }

    func run() {
        core.joined(self)
        defer { close(); core.gone(self) }
        while !dead, let l = try? wire.line() {
            do {
                let p = try parse(l), b = p["body"] as? J ?? [:]
                guard let t = p["type"] as? String, t.hasPrefix(Core.kind) else { continue }
                let k = String(t.dropFirst(Core.kind.count))
                if k == "pair" { try core.pairing(self, b); continue }
                guard paired else { continue }
                if k == "answer" { let f = core.safe { waiting.removeValue(forKey: b["n"] as? String ?? "") }; f?(b); continue }
                Doing.shared.got(self, k, b, p)
            } catch { NSLog("doodle: skipped a message: \(error)") }
        }
    }
    func send(_ kind: String, _ body: J, _ more: J = [:]) throws {
        writing.lock(); defer { writing.unlock() }
        guard !dead else { throw Trouble("The computer went away.") }
        try wire.write(Core.packet(kind, body, more))
    }
    func ask(_ what: String, _ body: J = [:], _ secs: Double = 30) throws -> Any? {
        let n = body["n"] as? String ?? String(UUID().uuidString.prefix(12)), s = DispatchSemaphore(value: 0)
        var a: J?
        core.safe { waiting[n] = { a = $0; s.signal() } }
        defer { core.safe { _ = waiting.removeValue(forKey: n) } }
        try send("ask", body.merging(["n": n, "what": what]) { $1 })
        let end = Date() + secs
        while s.wait(timeout: .now() + 0.5) == .timedOut { if dead { throw Trouble("The computer went away.") }; if Date() > end { throw Trouble("The computer didn’t answer.") } }
        guard a?["ok"] as? Bool == true else { throw Trouble(a?["error"] as? String ?? "That didn’t work.") }
        return a?["data"]
    }
    /// The computer fetches the file from a port that's only open for it.
    func offer(_ f: URL, _ name: String, _ more: J = [:]) throws {
        let h = try FileHandle(forReadingFrom: f), size = try f.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
        defer { try? h.close() }
        guard size > 0 else { throw Trouble("The file is empty.") }
        let w = try Wire.wait(for: ip, core.me!.identity, only: der) { try send("share.request", more.merging(["filename": name]) { a, _ in a }, ["payloadSize": size, "payloadTransferInfo": ["port": $0]]) }
        defer { w.close() }
        while let d = try h.read(upToCount: 262144), !d.isEmpty { try w.write(d) }
        try? w.write(Data(), end: true)
        while let _ = try? w.read(4096, 15) { }                               // until the computer has read it all and hangs up
    }
    func fetch(_ p: J, to f: URL) throws {
        guard let port = (p["payloadTransferInfo"] as? J)?["port"] as? Int, (1024...65535).contains(port), let size = p["payloadSize"] as? Int, size > 0 else { throw Trouble("bad port") }
        let w = try Wire.call(ip, port, core.me!.identity, only: der)
        defer { w.close() }
        FileManager.default.createFile(atPath: f.path, contents: nil)
        let h = try FileHandle(forWritingTo: f)
        defer { try? h.close() }
        var n = 0
        while n < size, let d = try w.read(min(262144, size - n), 30) { try h.write(contentsOf: d); n += d.count }
        if n != size { throw Trouble("It stopped halfway.") }
    }
    func close() { dead = true; wire.close() }
}
