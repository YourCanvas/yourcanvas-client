import Foundation

let certificate = String(repeating: "ab", count: 32)
let connectKey = String(repeating: "cd", count: 32)
var failures = 0

func expect(_ name: String, _ options: [String: Any], _ wanted: Result<[String: Pin], DoorTrustError>) {
    let got = doorTrust(options)
    if got != wanted {
        failures += 1
        print("not ok - \(name): got \(got)")
    } else {
        print("ok - \(name)")
    }
}

func refused(_ message: String) -> Result<[String: Pin], DoorTrustError> { .failure(DoorTrustError(message: message)) }

let home = "https://192.168.1.20:7443"
let vpn = "https://100.101.102.103:7443"
let connect: [String: Any] = ["address": "https://bcdfghjkmnpq.connect.localhost:17446", "keys": [connectKey.uppercased()]]

expect("an older caller pins its one address", ["address": home, "host": "192.168.1.20:7443", "certificate": certificate],
       .success(["192.168.1.20:7443": .certificate(certificate)]))
expect("addresses replace the direct routes and the logical address", ["address": home, "certificate": certificate.uppercased(), "addresses": [vpn, "https://Home.LAN:7443"]],
       .success(["100.101.102.103:7443": .certificate(certificate), "home.lan:7443": .certificate(certificate)]))
expect("an empty list withdraws every direct route", ["address": home, "certificate": certificate, "addresses": [Any]()], .success([:]))
expect("Connect is pinned by its own keys beside the direct routes", ["address": home, "certificate": certificate, "addresses": [home], "connect": connect],
       .success(["192.168.1.20:7443": .certificate(certificate), "bcdfghjkmnpq.connect.localhost:17446": .connect([connectKey])]))
expect("a home reached only through Connect keeps no direct pin", ["address": "https://bcdfghjkmnpq.connect.localhost:17446", "certificate": certificate, "connect": connect],
       .success(["bcdfghjkmnpq.connect.localhost:17446": .connect([connectKey])]))
expect("a null Connect is none", ["address": home, "certificate": certificate, "connect": NSNull()], .success(["192.168.1.20:7443": .certificate(certificate)]))
expect("the same origin twice is one pin", ["address": home, "certificate": certificate, "addresses": ["https://home.lan", "https://HOME.lan:443"]],
       .success(["home.lan:443": .certificate(certificate)]))
expect("an IPv6 address is pinned without brackets", ["address": home, "certificate": certificate, "addresses": ["https://[FD00::1]:7443"]],
       .success(["fd00::1:7443": .certificate(certificate)]))
expect("a name with an underscore is an origin", ["address": home, "certificate": certificate, "addresses": ["https://my_home.lan:7443"]],
       .success(["my_home.lan:7443": .certificate(certificate)]))
expect("trust by name keeps each name to the system's name check", ["address": "https://home.example.net:7443", "certificate": NSNull(), "addresses": ["https://home.example.net:7443", "https://home.tail0.ts.net:7443"]],
       .success(["home.example.net:7443": .name, "home.tail0.ts.net:7443": .name]))

expect("trust by name refuses an IPv4 address", ["address": "https://home.example.net:7443", "certificate": NSNull(), "addresses": [vpn]],
       refused("A front door trusted by name needs names, not numbers."))
expect("trust by name refuses an IPv6 address", ["address": "https://home.example.net:7443", "certificate": NSNull(), "addresses": ["https://[fd00::1]:7443"]],
       refused("A front door trusted by name needs names, not numbers."))
expect("a missing certificate is refused", ["address": home], refused("The front door's certificate is not whole."))
expect("a short certificate is refused", ["address": home, "certificate": String(certificate.dropLast())], refused("The front door's certificate is not whole."))
expect("a plain-http address is refused", ["address": "http://192.168.1.20:7443", "certificate": certificate], refused("A front door needs its address."))
for (name, bad) in [("a path", "https://a:7443/x"), ("a slash", "https://a:7443/"), ("a query", "https://a:7443?x=1"), ("a fragment", "https://a:7443#x"),
                    ("credentials", "https://u:p@a:7443"), ("port zero", "https://a:0"), ("a port too high", "https://a:70000"), ("no host", "https:///x"), ("plain http", "http://a:7443"), ("a negative port", "https://a:-5")] {
    expect("an address with \(name) is refused", ["address": home, "certificate": certificate, "addresses": [vpn, bad]], refused("The front door's addresses are not whole."))
}
expect("addresses that are no list are refused", ["address": home, "certificate": certificate, "addresses": vpn], refused("The front door's addresses are not whole."))
expect("a null list of addresses is refused", ["address": home, "certificate": certificate, "addresses": NSNull()], refused("The front door's addresses are not whole."))
expect("an address that is no text is refused", ["address": home, "certificate": certificate, "addresses": [7443]], refused("The front door's addresses are not whole."))
expect("a direct address on Connect's host and port is refused", ["address": home, "certificate": certificate, "addresses": ["https://bcdfghjkmnpq.connect.localhost:17446"], "connect": connect],
       refused("A front door's address cannot be Connect's."))
expect("Connect without keys is refused", ["address": home, "certificate": certificate, "connect": ["address": "https://c.localhost", "keys": [Any]()]],
       refused("Connect needs its address and its keys."))
expect("Connect with one bad key is refused", ["address": home, "certificate": certificate, "connect": ["address": "https://c.localhost", "keys": [connectKey, "zz"]]],
       refused("Connect needs its address and its keys."))
expect("Connect that is no object is refused", ["address": home, "certificate": certificate, "connect": "https://c.localhost"], refused("Connect needs its address and its keys."))

if pinKey(host: "[FD00::1]", port: 7443) != pinKey(host: "fd00::1", port: 7443) { failures += 1; print("not ok - a bracketed host is the same pin") }

if failures > 0 {
    print("\(failures) failed")
    exit(1)
}
