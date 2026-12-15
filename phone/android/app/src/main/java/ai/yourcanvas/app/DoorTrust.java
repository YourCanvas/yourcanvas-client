package ai.yourcanvas.app;

import java.net.URI;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

/** The whole set of pins one {@code Door.use} call asks for. Options are plain: String, List, Map and {@link #NULL}. */
final class DoorTrust {
    static final Object NULL = new Object();
    static final DoorTrust NONE = new DoorTrust(Collections.emptyMap(), Collections.emptySet(), null, Collections.emptySet());

    final Map<String, String> pins;
    final Set<String> byName;
    final String connectAt;
    final Set<String> connectKeys;

    private DoorTrust(Map<String, String> pins, Set<String> byName, String connectAt, Set<String> connectKeys) {
        this.pins = Collections.unmodifiableMap(pins);
        this.byName = Collections.unmodifiableSet(byName);
        this.connectAt = connectAt;
        this.connectKeys = Collections.unmodifiableSet(connectKeys);
    }

    static String pinKey(String host, int port) {
        String name = host == null ? "" : host.toLowerCase(Locale.ROOT);
        if (name.startsWith("[") && name.endsWith("]")) name = name.substring(1, name.length() - 1);
        return name + ":" + (port == -1 ? 443 : port);
    }

    private static final class Origin {
        final String key;
        final boolean ipLiteral;

        Origin(String key, boolean ipLiteral) {
            this.key = key;
            this.ipLiteral = ipLiteral;
        }
    }

    private static Origin httpsOrigin(Object value) {
        if (!(value instanceof String)) return null;
        URI uri;
        try {
            uri = new URI((String) value);
        } catch (Exception e) {
            return null;
        }
        String host = uri.getHost();
        int port = uri.getPort();
        String authority = uri.getRawAuthority();
        if (host == null && authority != null && !authority.contains("@") && !authority.startsWith("[")) {
            int colon = authority.lastIndexOf(':');
            host = colon == -1 ? authority : authority.substring(0, colon);
            try {
                port = colon == -1 ? -1 : Integer.parseInt(authority.substring(colon + 1));
            } catch (NumberFormatException e) {
                return null;
            }
        }
        if (!"https".equalsIgnoreCase(uri.getScheme()) || host == null || host.isEmpty() || uri.getRawUserInfo() != null
            || !(uri.getRawPath() == null || uri.getRawPath().isEmpty()) || uri.getRawQuery() != null || uri.getRawFragment() != null
            || (port != -1 && (port < 1 || port > 65535))) return null;
        return new Origin(pinKey(host, port), host.startsWith("[") || host.matches("[0-9.]+"));
    }

    private static String hex64(Object value) {
        if (!(value instanceof String)) return null;
        String text = ((String) value).toLowerCase(Locale.ROOT);
        return text.matches("[0-9a-f]{64}") ? text : null;
    }

    static DoorTrust of(Map<String, Object> options) {
        Origin address = httpsOrigin(options.get("address"));
        if (address == null) throw new IllegalArgumentException("A front door needs its address.");
        Object given = options.get("certificate");
        String certificate = given == NULL ? null : hex64(given);
        if (given != NULL && certificate == null) throw new IllegalArgumentException("The front door's certificate is not whole.");

        String connectAt = null;
        Set<String> connectKeys = new HashSet<>();
        Object connect = options.get("connect");
        if (connect != null && connect != NULL) {
            Origin at = connect instanceof Map ? httpsOrigin(((Map<?, ?>) connect).get("address")) : null;
            Object keys = connect instanceof Map ? ((Map<?, ?>) connect).get("keys") : null;
            if (at == null || !(keys instanceof List) || ((List<?>) keys).isEmpty()) throw new IllegalArgumentException("Connect needs its address and its keys.");
            for (Object key : (List<?>) keys) {
                String hex = hex64(key);
                if (hex == null) throw new IllegalArgumentException("Connect needs its address and its keys.");
                connectKeys.add(hex);
            }
            connectAt = at.key;
        }

        List<Origin> direct = new ArrayList<>();
        Object addresses = options.get("addresses");
        if (addresses == null) {
            if (!address.key.equals(connectAt)) direct.add(address);
        } else {
            if (!(addresses instanceof List)) throw new IllegalArgumentException("The front door's addresses are not whole.");
            for (Object each : (List<?>) addresses) {
                Origin origin = httpsOrigin(each);
                if (origin == null) throw new IllegalArgumentException("The front door's addresses are not whole.");
                if (origin.key.equals(connectAt)) throw new IllegalArgumentException("A front door's address cannot be Connect's.");
                direct.add(origin);
            }
        }

        Map<String, String> pins = new HashMap<>();
        Set<String> byName = new HashSet<>();
        for (Origin origin : direct) {
            if (certificate != null) pins.put(origin.key, certificate);
            else if (origin.ipLiteral) throw new IllegalArgumentException("A front door trusted by name needs names, not numbers.");
            else byName.add(origin.key);
        }
        return new DoorTrust(pins, byName, connectAt, connectKeys);
    }

    @Override
    public boolean equals(Object other) {
        if (!(other instanceof DoorTrust)) return false;
        DoorTrust that = (DoorTrust) other;
        return pins.equals(that.pins) && byName.equals(that.byName) && Objects.equals(connectAt, that.connectAt) && connectKeys.equals(that.connectKeys);
    }

    @Override
    public int hashCode() {
        return Objects.hash(pins, byName, connectAt, connectKeys);
    }
}
