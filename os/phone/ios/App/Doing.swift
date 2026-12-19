import AVFoundation
import Contacts
import Photos
import UIKit
import UserNotifications

/// What the phone does: what the computer asks for, files, photos, the clipboard and the sound that helps to find it.
final class Doing: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
    static let shared = Doing()
    private var core: Core { .shared }
    private(set) var media: J = [:]
    private var torch = false, player: AVAudioPlayer?, arrived: [String: DispatchSemaphore] = [:]
    private let photosOnce = NSLock()
    var toast: (String) -> Void = { _ in }, piece: (J) -> Void = { _ in }
    /// Shown in the Files app, under "On My iPhone".
    let folder = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].resolvingSymlinksInPath()

    override init() {
        super.init()
        DispatchQueue.main.async {
            UIDevice.current.isBatteryMonitoringEnabled = true
            for n in [UIDevice.batteryLevelDidChangeNotification, UIDevice.batteryStateDidChangeNotification] { NotificationCenter.default.addObserver(forName: n, object: nil, queue: .main) { [weak self] _ in self?.news() } }
        }
    }

    // ---- to the computer
    func news() {
        DispatchQueue.main.async { [self] in
            let d = UIDevice.current, l = Int((d.batteryLevel * 100).rounded()), plugged = d.batteryState == .charging || d.batteryState == .full
            let v = try? URL(fileURLWithPath: NSHomeDirectory()).resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey, .volumeTotalCapacityKey])
            let info: J = ["what": "info", "free": v?.volumeAvailableCapacityForImportantUsage ?? 0, "size": v?.volumeTotalCapacity ?? 0, "network": core.online, "torch": torch]
            later { [self] in
                guard let x = core.here else { return }
                if l >= 0 { try? x.send("battery", ["currentCharge": l, "isCharging": plugged, "thresholdEvent": l <= 15 && !plugged ? 1 : 0]) }
                try? x.send("event", info)
            }
        }
    }
    func linked(_ x: Link) {
        news()
        if !ProcessInfo.processInfo.arguments.contains("-noAsk") {    // "-noAsk": test runs in the Simulator, no question in the way
            UNUserNotificationCenter.current().getNotificationSettings { s in if s.authorizationStatus == .notDetermined { UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { _, _ in } } }      // "a file arrived"
        }
        later { [self] in if let d = try? x.ask("info", [:], 8) as? J { x.state = d; core.tell() }; copied(); sendPhotos(); sendOutbox() }
    }
    /// What was shared with Share › Doodle Connect (Share/ShareViewController.swift) while the app wasn't connected.
    private let outboxOnce = NSLock()
    func sendOutbox() {
        guard outboxOnce.try() else { return }
        defer { outboxOnce.unlock() }
        guard let x = core.here, let box = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: "group.org.doodleos.connect")?.appendingPathComponent("outbox", isDirectory: true),
              let dirs = try? FileManager.default.contentsOfDirectory(at: box, includingPropertiesForKeys: [.creationDateKey]) else { return }
        var sent = 0
        for d in dirs.sorted(by: { $0.lastPathComponent < $1.lastPathComponent }) {
            guard let data = try? Data(contentsOf: d.appendingPathComponent("item.json")), let note = try? JSONSerialization.jsonObject(with: data) as? J else { try? FileManager.default.removeItem(at: d); continue }
            do {
                if let u = note["url"] as? String { try x.send("share.request", ["url": u, "title": note["title"] ?? ""]) }
                else if let t = note["text"] as? String { try x.send("share.request", ["text": t]) }
                else if let f = note["file"] as? String { try send(d.appendingPathComponent(f), f, [:], to: x) }
                try? FileManager.default.removeItem(at: d)
                sent += 1
            } catch { break }                                       // the link went away: the rest goes next time
        }
        if sent > 0 { toast(sent == 1 ? "Sent to \(x.name)." : "\(sent) things sent to \(x.name).") }
    }
    func send(_ u: URL, _ name: String? = nil, _ more: J = [:], to x: Link? = nil) throws {
        guard let x = x ?? core.here else { throw Trouble("The computer isn’t connected.") }
        let open = u.startAccessingSecurityScopedResource()
        defer { if open { u.stopAccessingSecurityScopedResource() } }
        try x.offer(u, name ?? u.lastPathComponent, more)
    }

    // ---- from the computer
    func got(_ x: Link, _ kind: String, _ b: J, _ p: J) {
        switch kind {
        case "ask": later { [self] in
            var a: J = ["n": b["n"] ?? "", "ok": true]
            do { if let d = try answer(x, b["what"] as? String ?? "", b) { a["data"] = d } } catch { a["ok"] = false; a["error"] = (error as? Trouble)?.text ?? "The iPhone couldn’t do that."; NSLog("doodle: \(error)") }
            try? x.send("answer", a)
        }
        case "event":
            if b["what"] as? String == "ai" { DispatchQueue.main.async { self.piece(b) } }
            if b["what"] as? String == "arrived", let n = b["n"] as? String { core.safe { arrived[n] }?.signal() }
        case "clipboard": if core.want("clipboard"), let t = b["content"] as? String, !(b["age"] != nil && fresh) { paste(t); relay(x, t) }
        case "findmyphone.request": DispatchQueue.main.async { self.ring() }
        case "ping": say(b["message"] as? String ?? "Ping! The link works.")
        case "mpris": core.safe { if let l = b["playerList"] { media["list"] = l } else if b["player"] != nil { media["now"] = b } }; core.tell()
        case "share.request": later { self.receive(x, b, p) }
        default: break
        }
    }

    // ---- clipboard: copy on one, paste on the other. iOS only lets the app that's open look at it, so that's when it goes.
    private static let picture = 25 << 20
    private var board: UIPasteboard { .general }
    /// Something was copied here that no computer has yet. (The number goes up with every copy; only reading needs a permission.)
    private var fresh: Bool { let k = core.prefs; return k.object(forKey: "clip_seen") != nil && k.integer(forKey: "clip_seen") != board.changeCount && (board.hasStrings || board.hasImages || board.hasURLs) }
    private func seen() { core.prefs.set(board.changeCount, forKey: "clip_seen") }
    private func paste(_ t: String) { if !t.isEmpty { DispatchQueue.main.async { [self] in board.string = t; seen() } } }
    /// With two computers the phone passes it on.
    private func relay(_ from: Link, _ t: String) { for y in core.safe({ Array(core.links.values) }) where y !== from && y.paired { try? y.send("clipboard", ["content": t, "age": 0]) } }

    /// Sends what was copied here. `always`: somebody pressed the button, so it goes and says how it went.
    func copied(always: Bool = false) {
        DispatchQueue.main.async { [self] in
            guard always || core.want("clipboard"), UIApplication.shared.applicationState != .background else { return }
            if core.prefs.object(forKey: "clip_seen") == nil, !always { return seen() }       // the very first time: nothing from before
            guard always || fresh, let x = core.here else { if always { toast("The computer isn’t connected.") }; return }
            let text = board.hasStrings || board.hasURLs, some = text || board.hasImages
            guard some else { if always { toast("There’s nothing on the clipboard.") }; return }
            let t = text ? board.string ?? board.url?.absoluteString : nil, d = text ? nil : board.data(forPasteboardType: "public.png") ?? board.data(forPasteboardType: "public.jpeg") ?? board.image?.pngData()
            seen()
            guard t?.isEmpty == false || d != nil else { if always { toast("iOS didn’t allow it. Settings › Permissions › Paste from Other Apps.") }; return }
            later { [self] in
                do {
                    if let t { try x.send("clipboard", ["content": String(t.prefix(1 << 20))]); relay(x, t) }
                    else if let d, d.count <= Self.picture {
                        let f = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
                        defer { try? FileManager.default.removeItem(at: f) }
                        try d.write(to: f)
                        try x.offer(f, d.starts(with: [0x89, 0x50]) ? "Clipboard.png" : "Clipboard.jpg", ["to": "clipboard"])
                    } else { throw Trouble("That picture is too big.") }
                    say("It’s on the computer’s clipboard.")
                } catch { if always { say(error.localizedDescription) } }
            }
        }
    }
    private func picture(_ x: Link, _ b: J, _ p: J) {
        guard core.want("clipboard"), !(b["age"] != nil && fresh), let n = p["payloadSize"] as? Int, n <= Self.picture else { return }
        let f = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: f) }
        do {
            try x.fetch(p, to: f)
            let d = try Data(contentsOf: f), k = d.starts(with: [0x89, 0x50]) ? "public.png" : d.starts(with: [0xFF, 0xD8]) ? "public.jpeg" : "org.webmproject.webp"
            DispatchQueue.main.async { [self] in board.setData(d, forPasteboardType: k); seen() }
        } catch { NSLog("doodle: \(error)") }
    }
    private func say(_ t: String) {
        DispatchQueue.main.async { [self] in
            if UIApplication.shared.applicationState == .active { return toast(t) }
            let c = UNMutableNotificationContent(); c.title = "Doodle Phone Connect"; c.body = t
            UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: UUID().uuidString, content: c, trigger: nil))
        }
    }

    private func receive(_ x: Link, _ b: J, _ p: J) {
        if b["to"] as? String == "clipboard" { return picture(x, b, p) }
        if let t = b["text"] as? String { paste(t); return say("Text from \(x.name). It’s on the clipboard.") }
        if let t = b["url"] as? String {
            guard let u = URL(string: t), ["http", "https"].contains(u.scheme?.lowercased()) else { return }
            return alert("A page from \(x.name)", t, "Open") { UIApplication.shared.open(u) }
        }
        let part = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: part) }
        do {
            var n = String((b["filename"] as? String ?? "").map { $0 < " " || $0 == "/" || $0 == "\\" ? "_" : $0 }.drop { $0 == "." }.prefix(120))
            if n.isEmpty { n = "File" }
            try x.fetch(p, to: part)
            let e = (n as NSString).pathExtension, s = (n as NSString).deletingPathExtension
            var to = folder.appendingPathComponent(n), i = 2
            while FileManager.default.fileExists(atPath: to.path) { to = folder.appendingPathComponent(e.isEmpty ? "\(s) \(i)" : "\(s) \(i).\(e)"); i += 1 }
            try FileManager.default.moveItem(at: part, to: to)
            say("\(to.lastPathComponent) arrived. It’s in the Files app, in Doodle Phone Connect.")
        } catch { NSLog("doodle: \(error)"); say("A file didn’t arrive. Try again on the computer.") }
    }

    private func answer(_ x: Link, _ what: String, _ b: J) throws -> Any? {
        switch what {
        case "contacts": return try contacts(b["q"] as? String ?? "")
        case "photos": return try photos((b["before"] as? NSNumber)?.doubleValue ?? 0)
        case "files.list": return try list(b["path"] as? String ?? "")
        case "files.get":
            if let i = b["photo"] as? String, !i.isEmpty {
                guard core.want("pictures"), seesPhotos, let a = PHAsset.fetchAssets(withLocalIdentifiers: [i], options: nil).firstObject else { throw Trouble("That photo isn’t there any more.") }
                later { [self] in do { let (f, n) = try export(a); defer { try? FileManager.default.removeItem(at: f) }; try send(f, n, to: x) } catch { NSLog("doodle: \(error)") } }
            } else {
                let f = try inside(b["path"] as? String ?? "")
                guard (try? f.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile) == true else { throw Trouble("That file isn’t there any more.") }
                later { [self] in do { try send(f, to: x) } catch { NSLog("doodle: \(error)") } }
            }
            return nil
        case "call.dial":
            guard let t = b["to"] as? String, let u = URL(string: "tel:" + t.filter { "+0123456789*#".contains($0) }.replacingOccurrences(of: "#", with: "%23")) else { throw Trouble("That isn’t a phone number.") }
            let can: Bool = try open { UIApplication.shared.canOpenURL(u) }
            guard can else { throw Trouble("This device can’t make calls.") }
            DispatchQueue.main.async { UIApplication.shared.open(u) }
            return nil
        case "photo.take":
            let can: Bool = try open { [self] in
                guard UIImagePickerController.isSourceTypeAvailable(.camera), let w = Self.top else { return false }
                let c = UIImagePickerController(); c.sourceType = .camera; c.delegate = self
                w.present(c, animated: true)
                return true
            }
            if !can { throw Trouble("This device has no camera.") }
            return nil
        case "torch":
            guard let d = AVCaptureDevice.default(for: .video), d.hasTorch else { throw Trouble("This device has no torch.") }
            try d.lockForConfiguration()
            d.torchMode = b["on"] as? Bool == true ? .on : .off
            d.unlockForConfiguration()
            torch = b["on"] as? Bool == true
            news()
            return nil
        default: throw Trouble("An iPhone doesn’t let apps do that.")
        }
    }
    /// Only while somebody has the app open in front of them.
    private func open<T>(_ f: @escaping () -> T) throws -> T {
        try DispatchQueue.main.sync { guard UIApplication.shared.applicationState == .active else { throw Trouble("Open Doodle Phone Connect on the iPhone first.") }; return f() }
    }
    static var top: UIViewController? {
        var v = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow?.rootViewController }.first
        while let n = v?.presentedViewController { v = n }
        return v
    }
    private func alert(_ t: String, _ m: String, _ yes: String, _ f: @escaping () -> Void) {
        DispatchQueue.main.async {
            let a = UIAlertController(title: t, message: m, preferredStyle: .alert)
            a.addAction(.init(title: "Cancel", style: .cancel)); a.addAction(.init(title: yes, style: .default) { _ in f() })
            Self.top?.present(a, animated: true)
        }
    }
    func imagePickerController(_ c: UIImagePickerController, didFinishPickingMediaWithInfo i: [UIImagePickerController.InfoKey: Any]) {
        c.dismiss(animated: true)
        guard let p = i[.originalImage] as? UIImage else { return }
        later { [self] in
            let f = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString), t = DateFormatter()
            t.locale = Locale(identifier: "en_US_POSIX"); t.dateFormat = "yyyy-MM-dd 'at' HH.mm.ss"
            defer { try? FileManager.default.removeItem(at: f) }
            do { try p.jpegData(compressionQuality: 0.92)?.write(to: f); try send(f, "Photo \(t.string(from: Date())).jpg"); say("The photo is on the computer.") } catch { say("The photo didn’t arrive. Try again.") }
        }
    }

    // ---- contacts
    private func contacts(_ q: String) throws -> [J] {
        guard core.want("contacts"), CNContactStore.authorizationStatus(for: .contacts).rawValue >= CNAuthorizationStatus.authorized.rawValue else { throw Trouble("Turn on “Contacts” in Doodle Phone Connect on the iPhone.") }
        guard !q.isEmpty else { return [] }
        let name = CNContactFormatter.descriptorForRequiredKeys(for: .fullName)
        let l = try CNContactStore().unifiedContacts(matching: CNContact.predicateForContacts(matchingName: q), keysToFetch: [name, CNContactPhoneNumbersKey as CNKeyDescriptor])
        return Array(l.flatMap { c in c.phoneNumbers.map { ["name": CNContactFormatter.string(from: c, style: .fullName) ?? "", "number": $0.value.stringValue] as J } }.prefix(30))
    }

    // ---- photos
    var seesPhotos: Bool { [.authorized, .limited].contains(PHPhotoLibrary.authorizationStatus(for: .readWrite)) }
    private func photos(_ before: Double) throws -> [J] {
        guard core.want("pictures"), seesPhotos else { throw Trouble("Turn on “Photos” in Doodle Phone Connect on the iPhone.") }
        let o = PHFetchOptions(), r = PHImageRequestOptions()
        o.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: false)]; o.fetchLimit = 40
        if before > 0 { o.predicate = NSPredicate(format: "creationDate < %@", Date(timeIntervalSince1970: before + 1) as NSDate) }
        r.isSynchronous = true; r.deliveryMode = .highQualityFormat; r.resizeMode = .fast; r.isNetworkAccessAllowed = false
        var l: [J] = []
        PHAsset.fetchAssets(with: o).enumerateObjects { a, _, _ in
            guard a.mediaType == .image || a.mediaType == .video else { return }
            var t = ""
            autoreleasepool { PHImageManager.default().requestImage(for: a, targetSize: CGSize(width: 220, height: 220), contentMode: .aspectFill, options: r) { i, _ in t = i?.jpegData(compressionQuality: 0.7)?.base64EncodedString() ?? "" } }
            l.append(["id": a.localIdentifier, "name": Self.title(a), "at": Int(a.creationDate?.timeIntervalSince1970 ?? 0), "size": 0, "video": a.mediaType == .video, "thumb": t])
        }
        return l
    }
    private static func original(_ a: PHAsset) -> PHAssetResource? { let l = PHAssetResource.assetResources(for: a); return l.first { [.photo, .video].contains($0.type) } ?? l.first }
    /// iPhones save HEIC, which many programs can't open. The computer gets JPEG.
    private static func title(_ a: PHAsset) -> String { let n = original(a)?.originalFilename ?? "Photo.jpg"; return ["heic", "heif"].contains((n as NSString).pathExtension.lowercased()) ? (n as NSString).deletingPathExtension + ".jpg" : n }
    private func export(_ a: PHAsset) throws -> (URL, String) {
        guard let r = Self.original(a) else { throw Trouble("That photo can’t be read.") }
        let f = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString), n = Self.title(a), s = DispatchSemaphore(value: 0), o = PHAssetResourceRequestOptions()
        var bad: Error?
        o.isNetworkAccessAllowed = true                                        // it may only be in iCloud
        PHAssetResourceManager.default().writeData(for: r, toFile: f, options: o) { bad = $0; s.signal() }
        s.wait()
        if let bad { throw bad }
        if n != r.originalFilename {
            guard let c = CIImage(contentsOf: f, options: [.applyOrientationProperty: true]), let p = c.colorSpace ?? CGColorSpace(name: CGColorSpace.sRGB) else { throw Trouble("That photo can’t be read.") }
            try CIContext().writeJPEGRepresentation(of: c, to: f, colorSpace: p, options: [kCGImageDestinationLossyCompressionQuality as CIImageRepresentationOption: 0.92])
        }
        return (f, n)
    }
    /// New photos go to the computer by themselves, over Wi-Fi.
    func sendPhotos() {
        guard core.want("photos"), seesPhotos, core.online != "Mobile data", photosOnce.try() else { return }
        defer { photosOnce.unlock() }
        guard let x = core.here else { return }
        let o = PHFetchOptions()
        o.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: true)]
        o.predicate = NSPredicate(format: "creationDate > %@ AND mediaType = %d", Date(timeIntervalSince1970: core.prefs.double(forKey: "photos_since")) as NSDate, PHAssetMediaType.image.rawValue)
        let l = PHAsset.fetchAssets(with: o)
        for i in 0..<l.count {
            guard !x.dead, let at = l[i].creationDate else { return }
            do {
                let (f, n) = try export(l[i]), id = UUID().uuidString, s = DispatchSemaphore(value: 0)
                defer { try? FileManager.default.removeItem(at: f); core.safe { arrived[id] = nil } }
                let size = try f.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
                let w = (try x.ask("photos.have", ["photos": [["n": id, "name": n, "size": size]]]) as? J)?["want"] as? [String]
                if w?.contains(id) == true {
                    core.safe { arrived[id] = s }
                    try x.offer(f, n, ["to": "photos", "n": id])
                    if s.wait(timeout: .now() + 60) == .timedOut { return }       // it goes on from here the next time
                }
                core.prefs.set(at.timeIntervalSince1970, forKey: "photos_since")
            } catch { NSLog("doodle: photos: \(error)"); return }
        }
    }

    // ---- this app's folder
    private func inside(_ p: String) throws -> URL {
        guard core.want("files") else { throw Trouble("Turn on “Files” in Doodle Phone Connect on the iPhone.") }
        let f = p.isEmpty ? folder : folder.appendingPathComponent(p).standardizedFileURL.resolvingSymlinksInPath()
        guard f.path == folder.path || f.path.hasPrefix(folder.path + "/") else { throw Trouble("That folder isn’t shared.") }
        return f
    }
    private func list(_ p: String) throws -> J {
        let d = try inside(p), k: Set<URLResourceKey> = [.isDirectoryKey, .fileSizeKey, .contentModificationDateKey], cut = folder.path.count + 1
        func short(_ u: URL) -> String { u.path.count < cut ? "" : String(u.path.dropFirst(cut)) }
        guard let l = try? FileManager.default.contentsOfDirectory(at: d, includingPropertiesForKeys: Array(k), options: .skipsHiddenFiles) else { throw Trouble("That folder can’t be opened.") }
        let items = l.prefix(2000).map { u -> J in
            let v = try? u.resourceValues(forKeys: k), dir = v?.isDirectory == true, here = (short(d) as NSString).appendingPathComponent(u.lastPathComponent)
            return ["name": u.lastPathComponent, "path": here, "folder": dir, "size": dir ? 0 : v?.fileSize ?? 0, "at": Int(v?.contentModificationDate?.timeIntervalSince1970 ?? 0)]
        }.sorted { a, b in (a["folder"] as! Bool) != (b["folder"] as! Bool) ? a["folder"] as! Bool : (a["name"] as! String).localizedCaseInsensitiveCompare(b["name"] as! String) == .orderedAscending }
        var o: J = ["path": short(d), "items": items]
        if d.path != folder.path { o["up"] = short(d.deletingLastPathComponent()) }
        return o
    }

    // ---- "where's my phone?": louder than the silent switch
    private func ring() {
        if player != nil { return quiet() }
        try? AVAudioSession.sharedInstance().setCategory(.playback)
        try? AVAudioSession.sharedInstance().setActive(true)
        player = try? AVAudioPlayer(data: Self.beeps)
        player?.numberOfLoops = -1; player?.volume = 1; player?.play()
        let a = UIAlertController(title: "Here I am!", message: nil, preferredStyle: .alert)
        a.addAction(.init(title: "Stop", style: .default) { _ in self.quiet() })
        Self.top?.present(a, animated: true)
        DispatchQueue.main.asyncAfter(deadline: .now() + 30) { [weak a] in self.quiet(); a?.dismiss(animated: true) }
    }
    private func quiet() { player?.stop(); player = nil; try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation) }
    private static let beeps: Data = {
        let rate = 22050, n = rate
        var s = Data()
        for i in 0..<n { let t = Double(i) / Double(rate), on = t < 0.5 && Int(t * 10) % 2 == 0; withUnsafeBytes(of: Int16(on ? 30000 * sin(2 * .pi * 1900 * t) : 0).littleEndian) { s.append(contentsOf: $0) } }
        func u32(_ v: Int) -> Data { withUnsafeBytes(of: UInt32(v).littleEndian) { Data($0) } }
        func u16(_ v: Int) -> Data { withUnsafeBytes(of: UInt16(v).littleEndian) { Data($0) } }
        let parts: [Data] = [Data("RIFF".utf8), u32(36 + s.count), Data("WAVEfmt ".utf8), u32(16), u16(1), u16(1), u32(rate), u32(rate * 2), u16(2), u16(16), Data("data".utf8), u32(s.count), s]
        return parts.reduce(Data(), +)
    }()
}
