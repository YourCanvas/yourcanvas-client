# phone/: the phone app

The client bundled in a Capacitor 8 app for iOS and Android (`ai.yourcanvas.app`), on the app's own origin, talking to
the front door itself. `bundle.ts` builds the client into `www/`; the `Door` plugin (`ios/App/App/Door.swift`,
`android/…/DoorPlugin.java`) pins the front door and, on iOS, keeps the device key; `try-supervisor.ts` is a test
supervisor (port 17443, never 7443); `install.sh` installs on the simulator and the emulator. Each file's header comment
says the rest.

## The front door's ways

Away from home, you can [set up your own VPN](https://github.com/YourCanvas/yourcanvas/blob/main/docs/install.md#use-your-own-vpn)
or let **Connect** handle the connection for you. Connect is available by invitation and coming soon as a paid option.

`Door.use({ address, host, certificate, addresses?, connect? })` replaces all of the app's pins at once and resolves
once the new set is in force. `address` is the home as the app knows it. Without `addresses` it is also the one direct
way, as older callers expect. With `addresses` only the listed origins are direct ways, and `[]` means none. Every
direct way takes `certificate`, the SHA-256 of the home's certificate, or when it is `null` the system's check of the
name, which takes names only, no IP addresses. Connect keeps its own keys and never shares a host and port with a direct
way. A call with anything malformed (an origin with a path, query, credentials or plain http, a certificate or key that
is not 64 hex characters, no `certificate` at all) is refused and leaves the pins as they were. `DoorTrust.swift` and
`DoorTrust.java` hold these rules.

Pins follow host and port, not the network, so Wi-Fi, mobile data and a VPN reach the same pinned home.
`Door.addListener("network", …)` tells the page when the phone's networks change, a VPN going on or off included, which
the web view's own `online` event misses. A connection the web view already opened stays usable after its way is
removed, still with the certificate it was checked with, until it closes. The page stops sending on a removed way
itself. Android forgets which certificates it let through whenever the pins change.

The rules' tests, in `phone/`:

```sh
swiftc -o <a folder of your own>/door-trust ios/App/App/DoorTrust.swift ios/DoorTrustTests/main.swift && <a folder of your own>/door-trust
(cd android && JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home" ./gradlew :app:testDebugUnitTest)
```

## Trying it on this Mac

```sh
cd phone && pnpm install --ignore-workspace
node try-supervisor.ts --run <a folder of your own> --supervisor <a supervisor checkout>   # leave running
PHONE_BUILT=<a folder of your own> zsh install.sh   # booted iOS simulator and running Android emulator
curl -s 127.0.0.1:17444/link   # a pairing link to paste in the app; never into a log
```

`curl -s '127.0.0.1:17444/action?after=5'` makes an action wait for approval five seconds later, to see its notice with
the app put away. A sign-in shows a stand-in page whose one field shows a block per character typed or pasted into it;
the test supervisor's output logs what reached it as `[display] "…"`.

The Android emulator needs WebView 137 or later for Ed25519 (the Android 36 image's 133 has none; the Android 37 image
has 145).

With `--ca` the test supervisor's front door has a certificate of its own from a test authority, for `localhost`, and
its links say `trust=ca` (which names no address). Trust the authority, `<run>/ca.pem`, with `xcrun simctl keychain
booted add-root-cert <run>/ca.pem` on the simulator; on the emulator as an added authority (a debug build trusts those),
as root: copy it to `/data/misc/user/0/cacerts-added/<openssl x509 -subject_hash_old>.0`, and `adb reverse tcp:17443
tcp:17443` so the emulator's `localhost` is this Mac's.

With `--connect` a stand-in for Connect listens at `https://bcdfghjkmnpq.connect.localhost:17446` (loopback; `*.localhost`
is this Mac on the simulator, and `adb reverse tcp:17446 tcp:17446` makes it so on the emulator), with a certificate the
test authority signed for that name, passing every request and upgrade to the front door. Trust `<run>/ca.pem` on the
simulator as above (Android needs no authority for Connect). `curl -s 127.0.0.1:17444/connect-link` gives a pairing link
from Connect; `curl -s '127.0.0.1:17444/connect-swap?to=other'` gives the stand-in a certificate for the same name from
the same authority with another key, which the app must refuse; `?to=right` gives the right one back.

With `--connect` the front door listens on loopback only and the home network reaches it through a gate at the
address: `curl -s '127.0.0.1:17444/home?to=off'` shuts it (as a phone away from home finds it), `?to=on` opens it
again, and `curl -s 127.0.0.1:17444/ways` counts the connections through the gate and the requests through Connect
since it was last asked. `/link` then names Connect too. The stand-in home's state says no Connect, so at the app's next
start it forgets Connect's way: try the ways within one start.
