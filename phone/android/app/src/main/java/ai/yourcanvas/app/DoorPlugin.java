// The app trusts no authority (network_security_config.xml), so every certificate the webview meets is an error that
// comes here.
package ai.yourcanvas.app;

import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.net.ConnectivityManager;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Handler;
import android.os.Looper;
import android.webkit.SslErrorHandler;
import android.webkit.WebView;
import com.getcapacitor.BridgeWebViewClient;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONArray;
import org.json.JSONObject;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.cert.X509Certificate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.TrustManager;
import javax.net.ssl.TrustManagerFactory;
import javax.net.ssl.X509TrustManager;

@CapacitorPlugin(name = "Door")
public class DoorPlugin extends Plugin {
    private volatile DoorTrust trust = DoorTrust.NONE;
    private ConnectivityManager.NetworkCallback network;

    static String fingerprint(X509Certificate certificate) {
        try {
            StringBuilder hex = new StringBuilder();
            for (byte b : MessageDigest.getInstance("SHA-256").digest(certificate.getEncoded())) hex.append(String.format(Locale.ROOT, "%02x", b));
            return hex.toString();
        } catch (Exception e) {
            return "";
        }
    }

    static String publicKeyHash(X509Certificate certificate) {
        try {
            StringBuilder hex = new StringBuilder();
            for (byte b : MessageDigest.getInstance("SHA-256").digest(certificate.getPublicKey().getEncoded())) hex.append(String.format(Locale.ROOT, "%02x", b));
            return hex.toString();
        } catch (Exception e) {
            return "";
        }
    }

    static boolean connectPasses(X509Certificate certificate, Set<String> keys) {
        try {
            certificate.checkValidity();
        } catch (Exception e) {
            return false;
        }
        return keys.contains(publicKeyHash(certificate));
    }

    private void appLink(Intent intent) {
        Uri data = intent == null ? null : intent.getData();
        if (data == null || !"yourcanvas".equals(data.getScheme())) return;
        if (!("oauth".equals(data.getHost()) && "/return".equals(data.getPath())) && !"gallery".equals(data.getHost())) return;
        JSObject link = new JSObject();
        link.put("url", data.toString());
        notifyListeners("appLink", link, true);
        // Taken once: an activity made again keeps its intent, which would finish the same sign-in twice or open the
        // same widget again.
        intent.setData(null);
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        appLink(intent);
    }

    @Override
    public void load() {
        appLink(getActivity().getIntent());
        getBridge().setWebViewClient(new BridgeWebViewClient(getBridge()) {
            @Override
            public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                Uri url = Uri.parse(error.getUrl());
                String key = DoorTrust.pinKey(url.getHost(), url.getPort());
                DoorTrust now = trust;
                String pinned = now.pins.get(key);
                Set<String> keys = key.equals(now.connectAt) ? now.connectKeys : null;
                boolean debuggable = (getContext().getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
                X509Certificate certificate = error.getCertificate() == null ? null : error.getCertificate().getX509Certificate();
                if (certificate == null) handler.cancel();
                else if (keys != null) {
                    if (connectPasses(certificate, keys)) handler.proceed();
                    else handler.cancel();
                } else if (pinned != null) {
                    if (pinned.equals(fingerprint(certificate))) handler.proceed();
                    else handler.cancel();
                } else if (now.byName.contains(key)) {
                    // Off the main thread: the check opens a connection of its own.
                    new Thread(() -> {
                        boolean trusted = trustedByName(url.getHost(), url.getPort() == -1 ? 443 : url.getPort(), certificate, debuggable);
                        view.post(() -> {
                            if (trusted && trust.byName.contains(key)) handler.proceed();
                            else handler.cancel();
                        });
                    }).start();
                } else handler.cancel();
            }
        });
        watchNetwork();
    }

    @Override
    protected void handleOnDestroy() {
        if (network != null) getContext().getSystemService(ConnectivityManager.class).unregisterNetworkCallback(network);
        network = null;
    }

    private void watchNetwork() {
        Handler main = new Handler(Looper.getMainLooper());
        network = new ConnectivityManager.NetworkCallback() {
            private Network current;
            private String transports = "", addresses = "", seen;
            private final Runnable settle = () -> {
                String signature = current + "|" + transports + "|" + addresses;
                if (seen != null && !seen.equals(signature)) notifyListeners("network", new JSObject());
                seen = signature;
            };

            private void at(Network now) {
                if (now.equals(current)) return;
                current = now;
                transports = "";
                addresses = "";
            }

            private void later() {
                main.removeCallbacks(settle);
                main.postDelayed(settle, 300);
            }

            @Override
            public void onCapabilitiesChanged(Network now, NetworkCapabilities capabilities) {
                at(now);
                StringBuilder has = new StringBuilder();
                for (int transport = 0; transport <= 10; transport++) if (capabilities.hasTransport(transport)) has.append(transport).append(',');
                transports = has.toString();
                later();
            }

            @Override
            public void onLinkPropertiesChanged(Network now, LinkProperties properties) {
                at(now);
                addresses = properties.getInterfaceName() + properties.getLinkAddresses()
                        + "|" + properties.getRoutes() + "|" + properties.getDnsServers() + "|" + properties.getDomains();
                later();
            }

            @Override
            public void onLost(Network lost) {
                if (!lost.equals(current)) return;
                current = null;
                transports = "";
                addresses = "";
                later();
            }
        };
        getContext().getSystemService(ConnectivityManager.class).registerDefaultNetworkCallback(network, main);
    }

    static X509TrustManager systemTrust(boolean added) throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidCAStore");
        store.load(null);
        KeyStore anchors = KeyStore.getInstance(KeyStore.getDefaultType());
        anchors.load(null);
        for (String alias : Collections.list(store.aliases())) {
            if (alias.startsWith("system:") || (added && alias.startsWith("user:"))) anchors.setCertificateEntry(alias, store.getCertificate(alias));
        }
        TrustManagerFactory factory = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
        factory.init(anchors);
        for (TrustManager manager : factory.getTrustManagers()) if (manager instanceof X509TrustManager) return (X509TrustManager) manager;
        throw new IllegalStateException("The system gave no trust manager.");
    }

    static boolean trustedByName(String host, int port, X509Certificate shown, boolean added) {
        try {
            SSLContext context = SSLContext.getInstance("TLS");
            context.init(null, new TrustManager[] { systemTrust(added) }, null);
            Socket raw = new Socket();
            raw.connect(new InetSocketAddress(host, port), 10_000);
            try (SSLSocket socket = (SSLSocket) context.getSocketFactory().createSocket(raw, host, port, true)) {
                socket.setSoTimeout(10_000);
                socket.startHandshake();
                if (!HttpsURLConnection.getDefaultHostnameVerifier().verify(host, socket.getSession())) return false;
                return Arrays.equals(socket.getSession().getPeerCertificates()[0].getEncoded(), shown.getEncoded());
            }
        } catch (Exception e) {
            return false;
        }
    }

    @SuppressWarnings("unchecked")
    static Object plain(Object value) {
        if (value == null || value == JSONObject.NULL) return DoorTrust.NULL;
        if (value instanceof JSONObject) {
            Map<String, Object> map = new HashMap<>();
            for (Iterator<String> keys = ((JSONObject) value).keys(); keys.hasNext();) {
                String key = keys.next();
                map.put(key, plain(((JSONObject) value).opt(key)));
            }
            return map;
        }
        if (value instanceof JSONArray) {
            List<Object> list = new ArrayList<>();
            for (int i = 0; i < ((JSONArray) value).length(); i++) list.add(plain(((JSONArray) value).opt(i)));
            return list;
        }
        return value;
    }

    @PluginMethod
    @SuppressWarnings("unchecked")
    public void use(PluginCall call) {
        DoorTrust next;
        try {
            next = DoorTrust.of((Map<String, Object>) plain(call.getData()));
        } catch (IllegalArgumentException e) {
            call.reject(e.getMessage());
            return;
        }
        getActivity().runOnUiThread(() -> {
            boolean changed = !next.equals(trust);
            trust = next;
            if (changed) getBridge().getWebView().clearSslPreferences();
            JSObject answer = new JSObject();
            answer.put("base", call.getString("address"));
            call.resolve(answer);
        });
    }
}
