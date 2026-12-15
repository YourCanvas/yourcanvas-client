import Capacitor
import CryptoKit
import Foundation
import Network
import Security
import WebKit

func leafFingerprint(_ trust: SecTrust) -> String? {
    guard let chain = SecTrustCopyCertificateChain(trust) as? [SecCertificate], let leaf = chain.first else { return nil }
    return SHA256.hash(data: SecCertificateCopyData(leaf) as Data).map { String(format: "%02x", $0) }.joined()
}

/// The DER header of a P-256 public key's SubjectPublicKeyInfo: iOS gives the bare key (the uncompressed point, 65
/// bytes), and `connectKey` is the SHA-256 of the whole SubjectPublicKeyInfo.
let p256Header = Data([0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01, 0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d,
                       0x03, 0x01, 0x07, 0x03, 0x42, 0x00])

func publicKeyHash(_ trust: SecTrust) -> String? {
    guard let chain = SecTrustCopyCertificateChain(trust) as? [SecCertificate], let leaf = chain.first, let key = SecCertificateCopyKey(leaf),
          let attributes = SecKeyCopyAttributes(key) as? [String: Any],
          attributes[kSecAttrKeyType as String] as? String == kSecAttrKeyTypeECSECPrimeRandom as String,
          attributes[kSecAttrKeySizeInBits as String] as? Int == 256,
          let raw = SecKeyCopyExternalRepresentation(key, nil) as Data?, raw.count == 65 else { return nil }
    return SHA256.hash(data: p256Header + raw).map { String(format: "%02x", $0) }.joined()
}

@objc(DoorPlugin)
public class DoorPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "DoorPlugin"
    public let jsName = "Door"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "use", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "keyLoad", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "keyCreate", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "keySign", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "keyKeep", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "keyForget", returnType: CAPPluginReturnPromise),
    ]
    private var pins: [String: Pin] = [:]
    private let trustQueue = DispatchQueue(label: "ai.yourcanvas.app.connect-trust")

    @objc func use(_ call: CAPPluginCall) {
        switch doorTrust(call.jsObjectRepresentation) {
        case .failure(let error):
            call.reject(error.message)
        case .success(let pins):
            DispatchQueue.main.async {
                self.pins = pins
                call.resolve(["base": call.getString("address") ?? ""])
            }
        }
    }

    // WKWebView cannot keep a CryptoKey in IndexedDB (DataCloneError), so on iOS the device key is native, its private
    // half in the Keychain on this device only, never handed to the page.

    private let keychainService = "ai.yourcanvas.app.device-key"
    private var made: Curve25519.Signing.PrivateKey?
    private var kept: Curve25519.Signing.PrivateKey?

    private func base64url(_ data: Data) -> String {
        data.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }

    private func readKeychain() -> [String: Any]? {
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: keychainService,
                                    kSecAttrAccount as String: "this", kSecReturnData as String: true]
        var item: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess, let data = item as? Data else { return nil }
        return try? JSONSerialization.jsonObject(with: data) as? [String: Any]
    }

    @objc func keyLoad(_ call: CAPPluginCall) {
        guard let saved = readKeychain(), let raw = (saved["key"] as? String).flatMap({ Data(base64Encoded: $0) }),
              let key = try? Curve25519.Signing.PrivateKey(rawRepresentation: raw), let device = saved["device"] as? [String: Any] else {
            return call.resolve([:])
        }
        kept = key
        call.resolve(["publicKey": base64url(key.publicKey.rawRepresentation), "device": device])
    }

    @objc func keyCreate(_ call: CAPPluginCall) {
        let key = Curve25519.Signing.PrivateKey()
        made = key
        call.resolve(["publicKey": base64url(key.publicKey.rawRepresentation)])
    }

    @objc func keySign(_ call: CAPPluginCall) {
        guard let bytes = call.getString("bytes").flatMap({ Data(base64Encoded: $0) }), let key = kept ?? made,
              let signature = try? key.signature(for: bytes) else { return call.reject("There is no device key to sign with.") }
        call.resolve(["signature": base64url(signature)])
    }

    @objc func keyKeep(_ call: CAPPluginCall) {
        guard let key = made, let device = call.getObject("device"),
              let data = try? JSONSerialization.data(withJSONObject: ["key": key.rawRepresentation.base64EncodedString(), "device": device]) else {
            return call.reject("There is no new device key to keep.")
        }
        let match: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: keychainService, kSecAttrAccount as String: "this"]
        SecItemDelete(match as CFDictionary)
        var add = match
        add[kSecValueData as String] = data
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let status = SecItemAdd(add as CFDictionary, nil)
        guard status == errSecSuccess else { return call.reject("The Keychain did not keep the device key (\(status)).") }
        kept = key
        made = nil
        call.resolve()
    }

    @objc func keyForget(_ call: CAPPluginCall) {
        SecItemDelete([kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: keychainService, kSecAttrAccount as String: "this"] as CFDictionary)
        kept = nil
        made = nil
        call.resolve()
    }

    @objc override public func handleWKWebViewURLAuthenticationChallenge(_ challenge: URLAuthenticationChallenge, completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) -> Bool {
        let space = challenge.protectionSpace
        guard space.authenticationMethod == NSURLAuthenticationMethodServerTrust, let trust = space.serverTrust else { return false }
        let answer = { (passes: Bool) in
            if passes { completionHandler(.useCredential, URLCredential(trust: trust)) } else { completionHandler(.cancelAuthenticationChallenge, nil) }
        }
        let key = pinKey(host: space.host, port: space.port)
        switch pins[key] {
        case nil:
            answer(false)
        case .name:
            completionHandler(.performDefaultHandling, nil)
        case .certificate(let pinned):
            answer(leafFingerprint(trust) == pinned)
        case .connect(let keys):
            // Off the main thread as it may fetch, called on the queue it answers on.
            SecTrustSetPolicies(trust, SecPolicyCreateSSL(true, space.host as CFString))
            trustQueue.async {
                SecTrustEvaluateAsyncWithError(trust, self.trustQueue) { trust, trusted, _ in
                    let hash = publicKeyHash(trust)
                    DispatchQueue.main.async {
                        guard case .connect(let now) = self.pins[key] else { return answer(false) }
                        answer(trusted && hash.map(now.contains) == true)
                    }
                }
            }
        }
        return true
    }

    // Two monitors: a VPN that routes only some addresses leaves the default path as it was.

    private let paths = [NWPathMonitor(), NWPathMonitor(requiredInterfaceType: .other)]
    private let pathQueue = DispatchQueue(label: "ai.yourcanvas.app.network")
    private var networkSeen: String?
    private var networkSettle: DispatchWorkItem?

    private func networkSoon() {
        networkSettle?.cancel()
        let settle = DispatchWorkItem { [weak self] in self?.networkChanged() }
        networkSettle = settle
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3, execute: settle)
    }

    private func networkChanged() {
        let now = paths.map { monitor in
            let path = monitor.currentPath
            return "\(path.status)|\(path.availableInterfaces.map { "\($0.name)/\($0.type)" })|\(path.gateways)"
        }.joined(separator: "#")
        defer { networkSeen = now }
        guard let seen = networkSeen, seen != now else { return }
        notifyListeners("network", data: [:])
    }

    // Capacitor's scene proxy posts an app link on a start the link caused once the plugins are registered.

    override public func load() {
        NotificationCenter.default.addObserver(self, selector: #selector(openedAt(_:)), name: .capacitorOpenURL, object: nil)
        for monitor in paths {
            monitor.pathUpdateHandler = { [weak self] _ in DispatchQueue.main.async { self?.networkSoon() } }
            monitor.start(queue: pathQueue)
        }
    }

    @objc func openedAt(_ note: Notification) {
        guard let object = note.object as? [String: Any], let url = object["url"] as? URL,
              url.scheme == "yourcanvas", (url.host == "oauth" && url.path == "/return") || url.host == "gallery" else { return }
        notifyListeners("appLink", data: ["url": url.absoluteString], retainUntilConsumed: true)
    }
}

class AppViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(DoorPlugin())
    }
}
