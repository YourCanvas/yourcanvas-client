import Foundation

func pinKey(host: String, port: Int) -> String {
    var name = host.lowercased()
    if name.hasPrefix("["), name.hasSuffix("]") { name = String(name.dropFirst().dropLast()) }
    return "\(name):\(port)"
}

enum Pin: Equatable {
    case certificate(String)
    case name
    case connect(Set<String>)
}

struct DoorTrustError: Error, Equatable {
    let message: String
}

private struct Origin {
    let key: String
    let ipLiteral: Bool
}

private func httpsOrigin(_ value: Any?) -> Origin? {
    guard let text = value as? String, let parts = URLComponents(string: text), parts.scheme?.lowercased() == "https",
          let host = parts.host, !host.isEmpty, parts.user == nil, parts.password == nil, parts.percentEncodedPath.isEmpty,
          parts.query == nil, parts.fragment == nil else { return nil }
    let port = parts.port ?? 443
    guard (1...65535).contains(port) else { return nil }
    let ipLiteral = host.hasPrefix("[") || host.allSatisfy { $0.isASCII && ($0.isNumber || $0 == ".") }
    return Origin(key: pinKey(host: host, port: port), ipLiteral: ipLiteral)
}

private func hex64(_ value: Any?) -> String? {
    guard let text = (value as? String)?.lowercased(), text.count == 64, text.allSatisfy({ $0.isHexDigit && $0.isASCII }) else { return nil }
    return text
}

/// The whole set of pins one `Door.use` call asks for, or why it is refused. `NSNull` stands for a JSON null.
func doorTrust(_ options: [String: Any]) -> Result<[String: Pin], DoorTrustError> {
    guard let address = httpsOrigin(options["address"]) else { return .failure(DoorTrustError(message: "A front door needs its address.")) }
    let certificate: String?
    switch options["certificate"] {
    case is NSNull: certificate = nil
    case let value?:
        guard let pinned = hex64(value) else { return .failure(DoorTrustError(message: "The front door's certificate is not whole.")) }
        certificate = pinned
    case nil: return .failure(DoorTrustError(message: "The front door's certificate is not whole."))
    }

    var pins: [String: Pin] = [:]
    var connectAt: String?
    switch options["connect"] {
    case nil, is NSNull: break
    case let value?:
        guard let connect = value as? [String: Any], let at = httpsOrigin(connect["address"]), let given = connect["keys"] as? [Any], !given.isEmpty else {
            return .failure(DoorTrustError(message: "Connect needs its address and its keys."))
        }
        let keys = given.compactMap(hex64)
        guard keys.count == given.count else { return .failure(DoorTrustError(message: "Connect needs its address and its keys.")) }
        pins[at.key] = .connect(Set(keys))
        connectAt = at.key
    }

    let direct: [Origin]
    switch options["addresses"] {
    case nil: direct = address.key == connectAt ? [] : [address]
    case let value?:
        guard let given = value as? [Any] else { return .failure(DoorTrustError(message: "The front door's addresses are not whole.")) }
        let origins = given.compactMap(httpsOrigin)
        guard origins.count == given.count else { return .failure(DoorTrustError(message: "The front door's addresses are not whole.")) }
        guard !origins.contains(where: { $0.key == connectAt }) else { return .failure(DoorTrustError(message: "A front door's address cannot be Connect's.")) }
        direct = origins
    }
    for origin in direct {
        if let certificate {
            pins[origin.key] = .certificate(certificate)
        } else {
            guard !origin.ipLiteral else { return .failure(DoorTrustError(message: "A front door trusted by name needs names, not numbers.")) }
            pins[origin.key] = .name
        }
    }
    return .success(pins)
}
