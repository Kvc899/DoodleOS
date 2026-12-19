import Foundation
import Network

/// One connection, read and written from a background thread, one step at a time.
final class Wire {
    let c: NWConnection
    private let q = DispatchQueue(label: "wire")
    private var buffer = Data()
    private(set) var closed = false

    init(_ c: NWConnection) { self.c = c }

    func open(_ secs: Double = 8) throws {
        let s = DispatchSemaphore(value: 0)
        var bad: Error?, done = false
        c.stateUpdateHandler = { [weak self] st in
            switch st {
            case .ready: if !done { done = true; s.signal() }
            case .failed(let e): self?.closed = true; if !done { bad = e; done = true; s.signal() }
            case .cancelled: self?.closed = true; if !done { bad = Trouble("closed"); done = true; s.signal() }
            default: break                                                     // waiting: the permission question may be on the screen
            }
        }
        c.start(queue: q)
        if s.wait(timeout: .now() + secs) == .timedOut { close(); throw Trouble("The computer didn’t answer.") }
        if let bad { close(); throw bad }
    }
    /// Nil at the end.
    func read(_ most: Int = 65536, _ secs: Double? = nil) throws -> Data? {
        if !buffer.isEmpty { let d = buffer.prefix(most); buffer.removeFirst(d.count); return Data(d) }
        let s = DispatchSemaphore(value: 0)
        var got: Data?, bad: Error?
        c.receive(minimumIncompleteLength: 1, maximumLength: most) { d, _, _, e in got = d; bad = e; s.signal() }
        if let secs { if s.wait(timeout: .now() + secs) == .timedOut { close(); s.wait(); throw Trouble("It took too long.") } } else { s.wait() }
        if let got, !got.isEmpty { return got }
        if let bad, !closed { throw bad }
        return nil
    }
    func line(_ most: Int = 4 << 20, _ secs: Double? = nil) throws -> Data? {
        var d = Data()
        while true {
            guard let b = try read(65536, secs) else { return nil }
            if let i = b.firstIndex(of: 10) { d += b[b.startIndex..<i]; buffer = Data(b[(i + 1)...]) + buffer; return d }
            d += b
            if d.count > most { throw Trouble("too long") }
        }
    }
    func write(_ d: Data, end: Bool = false) throws {
        let s = DispatchSemaphore(value: 0)
        var bad: Error?
        c.send(content: d, contentContext: end ? .finalMessage : .defaultMessage, isComplete: true, completion: .contentProcessed { bad = $0; s.signal() })
        if s.wait(timeout: .now() + 30) == .timedOut { close(); throw Trouble("The computer doesn’t answer.") }
        if let bad { throw bad }
    }
    func close() { closed = true; c.cancel() }

    // ---- what's locked
    private static func tls(_ me: SecIdentity, server: Bool, only: Data?, _ saw: @escaping (Data) -> Void) -> NWProtocolTLS.Options {
        let o = NWProtocolTLS.Options(), s = o.securityProtocolOptions
        sec_protocol_options_set_min_tls_protocol_version(s, .TLSv12)
        sec_protocol_options_set_local_identity(s, sec_identity_create(me)!)
        if server { sec_protocol_options_set_peer_authentication_required(s, true) }
        // There are no authorities: the certificate itself is compared with the one that was paired.
        sec_protocol_options_set_verify_block(s, { _, t, done in
            let chain = SecTrustCopyCertificateChain(sec_trust_copy_ref(t).takeRetainedValue()) as? [SecCertificate]
            guard let d = chain?.first.map({ SecCertificateCopyData($0) as Data }), only == nil || only == d else { return done(false) }
            saw(d)
            done(true)
        }, DispatchQueue(label: "verify"))
        return o
    }
    static func v4(_ p: NWParameters) -> NWParameters { (p.defaultProtocolStack.internetProtocol as? NWProtocolIP.Options)?.version = .v4; return p }
    static func plain() -> NWParameters { let t = NWProtocolTCP.Options(); t.noDelay = true; t.enableKeepalive = true; t.keepaliveIdle = 15; t.keepaliveInterval = 5; t.keepaliveCount = 3; return v4(NWParameters(tls: nil, tcp: t)) }

    /// Calls a computer that's known, to fetch something.
    static func call(_ host: String, _ port: Int, _ me: SecIdentity, only: Data) throws -> Wire {
        let w = Wire(NWConnection(host: .init(host), port: .init(rawValue: UInt16(port))!, using: v4(NWParameters(tls: tls(me, server: false, only: only) { _ in }))))
        try w.open(10)
        return w
    }

    /// Opens a port, says which one, and takes the first caller from `host` with the right certificate.
    static func wait(for host: String, _ me: SecIdentity, only: Data, _ say: (Int) throws -> Void) throws -> Wire {
        let l = try NWListener(using: v4(NWParameters(tls: tls(me, server: true, only: only) { _ in })))
        defer { l.cancel() }
        let (port, came) = try listen(l) { e in if case .hostPort(let h, _) = e { return "\(h)".split(separator: "%")[0] == host }; return false }
        try say(port)
        guard let c = came(20) else { throw Trouble("The computer didn’t come for it.") }
        let w = Wire(c)
        try w.open(15)
        return w
    }
    private static func listen(_ l: NWListener, _ right: @escaping (NWEndpoint) -> Bool) throws -> (Int, (Double) -> NWConnection?) {
        let up = DispatchSemaphore(value: 0), got = DispatchSemaphore(value: 0)
        var one: NWConnection?, bad: Error?
        l.newConnectionHandler = { c in if one == nil, right(c.endpoint) { one = c; got.signal() } else { c.cancel() } }
        l.stateUpdateHandler = { s in if case .ready = s { up.signal() }; if case .failed(let e) = s { bad = e; up.signal() } }
        l.start(queue: DispatchQueue(label: "listen"))
        if up.wait(timeout: .now() + 5) == .timedOut { throw Trouble("The iPhone couldn’t open a port.") }
        if let bad { throw bad }
        return (Int(l.port!.rawValue), { got.wait(timeout: .now() + $0) == .timedOut ? nil : one })
    }

    /// On the main link the phone calls, says who it is, and then is the *server* of the lock. iOS can't change sides in one connection,
    /// so the lock is made by a listener inside this phone, and what it says is passed on.
    func lock(_ me: SecIdentity) throws -> (Wire, Data) {
        var theirs: Data?
        let p = Self.v4(NWParameters(tls: Self.tls(me, server: true, only: nil) { theirs = $0 }))
        p.requiredLocalEndpoint = .hostPort(host: .ipv4(.loopback), port: .any)
        let l = try NWListener(using: p)
        defer { l.cancel() }
        var mine: NWEndpoint.Port?
        let ready = DispatchSemaphore(value: 0)
        let (port, came) = try Self.listen(l) { e in                           // only our own end, no other app on this phone
            _ = ready.wait(timeout: .now() + 3)
            if case .hostPort(_, let q) = e { return q == mine }
            return false
        }
        let inner = Wire(NWConnection(host: .ipv4(.loopback), port: .init(rawValue: UInt16(port))!, using: Self.plain()))
        try inner.open(5)
        if case .hostPort(_, let q)? = inner.c.currentPath?.localEndpoint { mine = q }
        ready.signal()
        guard let c = came(5) else { inner.close(); throw Trouble("The lock couldn’t be made.") }
        pass(from: self, to: inner)
        pass(from: inner, to: self)
        let w = Wire(c)
        try w.open(12)
        guard let theirs else { w.close(); throw Trouble("no certificate") }
        return (w, theirs)
    }
    private func pass(from a: Wire, to b: Wire) {
        if !a.buffer.isEmpty { b.c.send(content: a.buffer, completion: .idempotent); a.buffer = Data() }
        a.c.receive(minimumIncompleteLength: 1, maximumLength: 65536) { d, _, end, e in
            guard let d, !d.isEmpty, e == nil else { a.close(); b.c.send(content: nil, contentContext: .finalMessage, isComplete: true, completion: .contentProcessed { _ in b.close() }); return }
            b.c.send(content: d, completion: .contentProcessed { x in if x != nil || end { a.close(); b.close() } else { self.pass(from: a, to: b) } })
        }
    }
}
