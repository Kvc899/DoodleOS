import CryptoKit
import Foundation
import Security

/// Something to show to a person.
struct Trouble: LocalizedError { let text: String; init(_ t: String) { text = t }; var errorDescription: String? { text } }

/// Who this iPhone is: a key that never leaves it, and a certificate that it signed itself. iOS can't make one, so it's written here by hand.
enum Identity {
    private static let label = "Doodle Phone Connect link", tag = Data("org.doodleos.connect.link".utf8)

    static func get() throws -> (id: String, identity: SecIdentity, der: Data) {
        let d = UserDefaults.standard
        if let id = d.string(forKey: "id"), let i = find(), let c = certificate(i) { return (id, i, SecCertificateCopyData(c) as Data) }
        for k in [kSecClassKey, kSecClassCertificate] { SecItemDelete([kSecClass: k, k == kSecClassKey ? kSecAttrApplicationTag : kSecAttrLabel: k == kSecClassKey ? tag as Any : label as Any] as CFDictionary) }
        let id = UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased()
        var e: Unmanaged<CFError>?
        guard let key = SecKeyCreateRandomKey([kSecAttrKeyType: kSecAttrKeyTypeECSECPrimeRandom, kSecAttrKeySizeInBits: 256,
                                               kSecPrivateKeyAttrs: [kSecAttrIsPermanent: true, kSecAttrApplicationTag: tag, kSecAttrLabel: label, kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly] as [CFString: Any]] as CFDictionary, &e),
              let pub = SecKeyCopyPublicKey(key), let point = SecKeyCopyExternalRepresentation(pub, &e) as Data? else { throw e?.takeRetainedValue() ?? Trouble("The iPhone couldn’t make a key.") }
        let body = unsigned(id, point)
        guard let sig = SecKeyCreateSignature(key, .ecdsaSignatureMessageX962SHA256, body as CFData, &e) as Data? else { throw e!.takeRetainedValue() }
        let der = DER.seq(body, DER.seq(DER.oid([0x2A, 0x86, 0x48, 0xCE, 0x3D, 0x04, 0x03, 0x02])), DER.bits(sig))
        guard let cert = SecCertificateCreateWithData(nil, der as CFData) else { throw Trouble("The iPhone couldn’t make a certificate.") }
        let s = SecItemAdd([kSecClass: kSecClassCertificate, kSecValueRef: cert, kSecAttrLabel: label, kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly] as CFDictionary, nil)
        guard s == errSecSuccess || s == errSecDuplicateItem, let i = find() else { throw Trouble("The iPhone couldn’t keep its key (\(s)).") }
        d.set(id, forKey: "id")
        d.removeObject(forKey: "computers")
        return (id, i, der)
    }
    private static func find() -> SecIdentity? {
        var r: CFTypeRef?
        guard SecItemCopyMatching([kSecClass: kSecClassIdentity, kSecAttrApplicationTag: tag, kSecReturnRef: true] as CFDictionary, &r) == errSecSuccess, let r else { return nil }
        return (r as! SecIdentity)
    }
    private static func certificate(_ i: SecIdentity) -> SecCertificate? { var c: SecCertificate?; SecIdentityCopyCertificate(i, &c); return c }

    private static func unsigned(_ id: String, _ point: Data) -> Data {
        let name = DER.seq(DER.tag(0x31, DER.seq(DER.oid([0x55, 0x04, 0x03]), DER.tag(0x0C, Data(id.utf8)))))
        let alg = DER.seq(DER.oid([0x2A, 0x86, 0x48, 0xCE, 0x3D, 0x04, 0x03, 0x02])), day = 86400.0
        return DER.seq(DER.tag(0xA0, DER.tag(0x02, Data([2]))), DER.tag(0x02, Data([10])), alg, name, DER.seq(DER.time(Date() - 365 * day), DER.time(Date() + 7300 * day)), name, key(point))
    }
    /// A P-256 point the way certificates and the pairing letters want it.
    static func key(_ point: Data) -> Data { DER.seq(DER.seq(DER.oid([0x2A, 0x86, 0x48, 0xCE, 0x3D, 0x02, 0x01]), DER.oid([0x2A, 0x86, 0x48, 0xCE, 0x3D, 0x03, 0x01, 0x07])), DER.bits(point)) }

    static func publicKey(_ der: Data) throws -> Data {
        guard let c = SecCertificateCreateWithData(nil, der as CFData), let k = SecCertificateCopyKey(c), let p = SecKeyCopyExternalRepresentation(k, nil) as Data?, p.count == 65 else { throw Trouble("The computer’s key is of another kind.") }
        return key(p)
    }
    static func commonName(_ der: Data) -> String? { var n: CFString?; guard let c = SecCertificateCreateWithData(nil, der as CFData) else { return nil }; SecCertificateCopyCommonName(c, &n); return n as String? }

    /// What both show while pairing. The same on both sides only if nobody sits in between.
    static func letters(_ a: Data, _ b: Data, _ stamp: Int) -> String {
        let first = b.lexicographicallyPrecedes(a)
        return SHA256.hash(data: (first ? a + b : b + a) + Data(String(stamp).utf8)).map { String(format: "%02X", $0) }.joined().prefix(8).description
    }
}

private enum DER {
    static func tag(_ t: UInt8, _ d: Data) -> Data {
        var l = Data()
        if d.count < 128 { l = Data([UInt8(d.count)]) } else { var n = d.count, b = [UInt8](); while n > 0 { b.insert(UInt8(n & 255), at: 0); n >>= 8 }; l = Data([0x80 | UInt8(b.count)] + b) }
        return Data([t]) + l + d
    }
    static func seq(_ d: Data...) -> Data { tag(0x30, d.reduce(Data(), +)) }
    static func oid(_ b: [UInt8]) -> Data { tag(0x06, Data(b)) }
    static func bits(_ d: Data) -> Data { tag(0x03, Data([0]) + d) }
    static func time(_ d: Date) -> Data {
        let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.timeZone = TimeZone(identifier: "UTC")
        let short = Calendar(identifier: .gregorian).component(.year, from: d) < 2050
        f.dateFormat = short ? "yyMMddHHmmss'Z'" : "yyyyMMddHHmmss'Z'"
        return tag(short ? 0x17 : 0x18, Data(f.string(from: d).utf8))
    }
}
