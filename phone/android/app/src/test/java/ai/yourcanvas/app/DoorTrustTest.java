package ai.yourcanvas.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import org.junit.Test;

public class DoorTrustTest {
    static final String CERTIFICATE = "ab".repeat(32);
    static final String CONNECT_KEY = "cd".repeat(32);
    static final String HOME = "https://192.168.1.20:7443";
    static final String VPN = "https://100.101.102.103:7443";
    static final String CONNECT_AT = "https://bcdfghjkmnpq.connect.localhost:17446";

    static Map<String, Object> door(Object... pairs) {
        Map<String, Object> options = new HashMap<>();
        for (int i = 0; i < pairs.length; i += 2) options.put((String) pairs[i], pairs[i + 1]);
        return options;
    }

    static Map<String, Object> connect(Object address, Object keys) {
        return door("address", address, "keys", keys);
    }

    static void refused(String message, Map<String, Object> options) {
        try {
            DoorTrust.of(options);
            fail("accepted " + options);
        } catch (IllegalArgumentException e) {
            assertEquals(message, e.getMessage());
        }
    }

    @Test
    public void anOlderCallerPinsItsOneAddress() {
        DoorTrust trust = DoorTrust.of(door("address", HOME, "host", "192.168.1.20:7443", "certificate", CERTIFICATE));
        assertEquals(Collections.singletonMap("192.168.1.20:7443", CERTIFICATE), trust.pins);
        assertTrue(trust.byName.isEmpty());
        assertNull(trust.connectAt);
    }

    @Test
    public void addressesReplaceTheDirectRoutesAndTheLogicalAddress() {
        DoorTrust trust = DoorTrust.of(door("address", HOME, "certificate", CERTIFICATE.toUpperCase(), "addresses", Arrays.asList(VPN, "https://Home.LAN:7443")));
        Map<String, String> wanted = new HashMap<>();
        wanted.put("100.101.102.103:7443", CERTIFICATE);
        wanted.put("home.lan:7443", CERTIFICATE);
        assertEquals(wanted, trust.pins);
    }

    @Test
    public void anEmptyListWithdrawsEveryDirectRoute() {
        DoorTrust trust = DoorTrust.of(door("address", HOME, "certificate", CERTIFICATE, "addresses", Collections.emptyList()));
        assertTrue(trust.pins.isEmpty());
        assertTrue(trust.byName.isEmpty());
    }

    @Test
    public void connectIsPinnedByItsOwnKeysBesideTheDirectRoutes() {
        DoorTrust trust = DoorTrust.of(door("address", HOME, "certificate", CERTIFICATE, "addresses", List.of(HOME),
            "connect", connect(CONNECT_AT, List.of(CONNECT_KEY.toUpperCase()))));
        assertEquals(Collections.singletonMap("192.168.1.20:7443", CERTIFICATE), trust.pins);
        assertEquals("bcdfghjkmnpq.connect.localhost:17446", trust.connectAt);
        assertEquals(Collections.singleton(CONNECT_KEY), trust.connectKeys);
    }

    @Test
    public void aHomeReachedOnlyThroughConnectKeepsNoDirectPin() {
        DoorTrust trust = DoorTrust.of(door("address", CONNECT_AT, "certificate", CERTIFICATE, "connect", connect(CONNECT_AT, List.of(CONNECT_KEY))));
        assertTrue(trust.pins.isEmpty());
        assertEquals("bcdfghjkmnpq.connect.localhost:17446", trust.connectAt);
    }

    @Test
    public void aNullConnectIsNone() {
        DoorTrust trust = DoorTrust.of(door("address", HOME, "certificate", CERTIFICATE, "connect", DoorTrust.NULL));
        assertNull(trust.connectAt);
        assertTrue(trust.connectKeys.isEmpty());
    }

    @Test
    public void theSameOriginTwiceIsOnePin() {
        DoorTrust trust = DoorTrust.of(door("address", HOME, "certificate", CERTIFICATE, "addresses", List.of("https://home.lan", "https://HOME.lan:443")));
        assertEquals(Collections.singletonMap("home.lan:443", CERTIFICATE), trust.pins);
    }

    @Test
    public void anIpv6AddressIsPinnedWithoutBrackets() {
        DoorTrust trust = DoorTrust.of(door("address", HOME, "certificate", CERTIFICATE, "addresses", List.of("https://[FD00::1]:7443")));
        assertEquals(Collections.singletonMap("fd00::1:7443", CERTIFICATE), trust.pins);
        assertEquals(DoorTrust.pinKey("[fd00::1]", 7443), DoorTrust.pinKey("FD00::1", 7443));
    }

    @Test
    public void aNameWithAnUnderscoreIsAnOrigin() {
        DoorTrust trust = DoorTrust.of(door("address", HOME, "certificate", CERTIFICATE, "addresses", List.of("https://my_home.lan:7443")));
        assertEquals(Collections.singletonMap("my_home.lan:7443", CERTIFICATE), trust.pins);
    }

    @Test
    public void trustByNameKeepsEachNameToTheSystemsNameCheck() {
        DoorTrust trust = DoorTrust.of(door("address", "https://home.example.net:7443", "certificate", DoorTrust.NULL,
            "addresses", List.of("https://home.example.net:7443", "https://home.tail0.ts.net:7443")));
        assertTrue(trust.pins.isEmpty());
        assertEquals(new HashSet<>(List.of("home.example.net:7443", "home.tail0.ts.net:7443")), trust.byName);
    }

    @Test
    public void trustByNameRefusesNumbers() {
        refused("A front door trusted by name needs names, not numbers.", door("address", "https://home.example.net:7443", "certificate", DoorTrust.NULL, "addresses", List.of(VPN)));
        refused("A front door trusted by name needs names, not numbers.", door("address", "https://home.example.net:7443", "certificate", DoorTrust.NULL, "addresses", List.of("https://[fd00::1]:7443")));
    }

    @Test
    public void aMissingOrBrokenCertificateIsRefused() {
        refused("The front door's certificate is not whole.", door("address", HOME));
        refused("The front door's certificate is not whole.", door("address", HOME, "certificate", CERTIFICATE.substring(1)));
    }

    @Test
    public void aPlainHttpAddressIsRefused() {
        refused("A front door needs its address.", door("address", "http://192.168.1.20:7443", "certificate", CERTIFICATE));
    }

    @Test
    public void anAddressThatIsNoOriginIsRefused() {
        for (String bad : List.of("https://a:7443/x", "https://a:7443/", "https://a:7443?x=1", "https://a:7443#x", "https://u:p@a:7443", "https://a:0", "https://a:70000",
            "https:///x", "http://a:7443", "https://a:-5")) {
            refused("The front door's addresses are not whole.", door("address", HOME, "certificate", CERTIFICATE, "addresses", List.of(VPN, bad)));
        }
    }

    @Test
    public void addressesThatAreNoListOfTextAreRefused() {
        refused("The front door's addresses are not whole.", door("address", HOME, "certificate", CERTIFICATE, "addresses", VPN));
        refused("The front door's addresses are not whole.", door("address", HOME, "certificate", CERTIFICATE, "addresses", DoorTrust.NULL));
        refused("The front door's addresses are not whole.", door("address", HOME, "certificate", CERTIFICATE, "addresses", List.of(7443)));
    }

    @Test
    public void aDirectAddressOnConnectsHostAndPortIsRefused() {
        refused("A front door's address cannot be Connect's.", door("address", HOME, "certificate", CERTIFICATE, "addresses", List.of(CONNECT_AT),
            "connect", connect(CONNECT_AT, List.of(CONNECT_KEY))));
    }

    @Test
    public void connectWithoutWholeKeysIsRefused() {
        refused("Connect needs its address and its keys.", door("address", HOME, "certificate", CERTIFICATE, "connect", connect("https://c.localhost", List.of())));
        refused("Connect needs its address and its keys.", door("address", HOME, "certificate", CERTIFICATE, "connect", connect("https://c.localhost", List.of(CONNECT_KEY, "zz"))));
        refused("Connect needs its address and its keys.", door("address", HOME, "certificate", CERTIFICATE, "connect", "https://c.localhost"));
    }

    @Test
    public void theSameRequestIsTheSameTrust() {
        Map<String, Object> options = door("address", HOME, "certificate", CERTIFICATE, "addresses", List.of(HOME, VPN), "connect", connect(CONNECT_AT, List.of(CONNECT_KEY)));
        assertEquals(DoorTrust.of(options), DoorTrust.of(options));
        assertTrue(!DoorTrust.of(options).equals(DoorTrust.of(door("address", HOME, "certificate", CERTIFICATE, "addresses", List.of(HOME)))));
    }
}
